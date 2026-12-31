const SUPABASE_URL = 'https://ylbqwgigsvdrglgjcpyu.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InlsYnF3Z2lnc3ZkcmdsZ2pjcHl1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTI2NDQ1OTUsImV4cCI6MjEwODIyMDU5NX0.VjhL9UjElDZTdyjM3tX7qnk-8U_Qgrehq6yxkeVLELw';
const supabaseClient = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, m => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[m]));
}

function escAttr(s) {
  return String(s ?? '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

// Table bookings: seats this person still has to pay for, and tables they lead with each member's status.
async function loadTableSection(user) {
  const box = document.getElementById('tableSection');
  if (!box) return;
  const [seatRes, ledRes] = await Promise.all([
    supabaseClient.rpc('my_unpaid_table_seats'),
    supabaseClient.from('ticket_tables').select('id, tier_name, seats, status, expires_at').eq('leader_id', user.id).eq('status', 'open'),
  ]);
  const seats = seatRes.error ? [] : (seatRes.data || []);
  const led = ledRes.error ? [] : (ledRes.data || []);

  let members = [];
  if (led.length) {
    const { data } = await supabaseClient
      .from('ticket_table_members')
      .select('table_id, seat_no, display_name, paid_at')
      .in('table_id', led.map(t => t.id))
      .order('seat_no');
    members = data || [];
  }

  if (!seats.length && !led.length) {
    box.innerHTML = '';
    return;
  }

  const seatCards = seats.map(s => `
    <div class="card table-card">
      <h3>${esc(s.event_name)}</h3>
      <p class="table-line">${esc(s.tier_name)} · Seat ${esc(s.seat_no)} of ${esc(s.seats)}</p>
      <p class="table-line">Your share: <strong>₦${(Number(s.share_kobo) / 100).toLocaleString('en-NG')}</strong> · Hold ends ${esc(new Date(s.expires_at).toLocaleString('en-NG', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }))}</p>
      <button type="button" class="download-btn" onclick="payTableSeat('${esc(escAttr(s.event_id))}', '${esc(escAttr(s.tier_name))}', '${esc(escAttr(s.table_id))}', this)">Pay your share</button>
    </div>`).join('');

  const ledCards = led.map(t => {
    const rows = members.filter(m => m.table_id === t.id).map(m => `
      <li>Seat ${esc(m.seat_no)} · ${esc(m.display_name || 'Attendee')} · ${m.paid_at ? '<strong>Paid</strong>' : 'Waiting for payment'}</li>`).join('');
    return `
    <div class="card table-card">
      <h3>${esc(t.tier_name)} · ${esc(t.seats)} seats</h3>
      <p class="table-line">Seats are held until ${esc(new Date(t.expires_at).toLocaleString('en-NG', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }))}</p>
      <ul class="table-members">${rows}</ul>
    </div>`;
  }).join('');

  box.innerHTML = `
    ${seatCards ? `<h2 class="table-heading">Pay your table share</h2>${seatCards}` : ''}
    ${ledCards ? `<h2 class="table-heading">Tables you booked</h2>${ledCards}` : ''}
  `;
}

async function payTableSeat(eventId, tierName, tableId, btn) {
  const busy = btn ? TLMotion.busy(btn, 'Starting payment…') : null;
  try {
    const { data: sessionData } = await supabaseClient.auth.getSession();
    const accessToken = sessionData?.session?.access_token || SUPABASE_ANON_KEY;
    const resp = await fetch(`${SUPABASE_URL}/functions/v1/paystack-initialize`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'apikey': SUPABASE_ANON_KEY, 'Authorization': `Bearer ${accessToken}` },
      body: JSON.stringify({ event_id: eventId, tier_name: tierName, table_id: tableId }),
    });
    const payData = await resp.json().catch(() => ({}));
    if (!resp.ok || !payData.authorization_url) throw new Error(payData.error || 'Could not start payment.');
    window.location.href = payData.authorization_url;
  } catch (err) {
    if (busy) busy.fail();
    showToast('PAYMENT ERROR', err.message || 'Could not start payment.', '⚠️');
  }
}

async function loadUserTickets() {
  let user = null;
  try {
    user = JSON.parse(localStorage.getItem('cv_user') || 'null');
  } catch (e) {
    user = null;
  }

  if (!user) {
    window.location.href = 'login.html';
    return;
  }

  const grid = document.getElementById('ticketGrid');
  if (!grid) return;
  grid.innerHTML = window.TLMotion ? TLMotion.skeletonCards(3) : '<div class="empty">Loading your tickets...</div>';
  loadTableSection(user).catch(() => {});

  // Query Supabase tickets strictly for current user ID
  const { data: remoteTickets, error } = await supabaseClient
    .from('tickets')
    .select('*, events(*)')
    .eq('user_id', user.id);

  // Strict filter on localStorage backup
  let localTickets = [];
  try {
    localTickets = JSON.parse(localStorage.getItem('cv_tickets') || '[]');
  } catch (e) {
    localTickets = [];
  }
  const userLocalTickets = localTickets.filter(t => String(t.user_id) === String(user.id));

  const allTickets = (!error && remoteTickets && remoteTickets.length > 0)
    ? remoteTickets
    : userLocalTickets;

  // Transfers: outgoing ones show a cancel option; incoming ones show Accept / Decline at the top.
  const outgoing = {};
  const incoming = [];
  try {
    const { data: tr } = await supabaseClient
      .from('ticket_transfers')
      .select('id, ticket_id, from_user, to_user, status')
      .eq('status', 'pending');
    (tr || []).forEach(x => {
      if (x.from_user === user.id) outgoing[x.ticket_id] = x;
      if (x.to_user === user.id) incoming.push(x);
    });
  } catch (_e) {}
  renderIncomingTransfers(incoming);

  // Table splits: the buyer's own splits (pending or accepted), and splits waiting for this person to answer.
  const splitsOut = {};
  const splitsIn = [];
  try {
    const { data: sp } = await supabaseClient
      .from('ticket_splits')
      .select('id, ticket_id, from_user, to_user, split_no, status')
      .in('status', ['pending', 'accepted']);
    (sp || []).forEach(x => {
      if (x.from_user === user.id) splitsOut[x.ticket_id] = [...(splitsOut[x.ticket_id] || []), x];
      if (x.to_user === user.id && x.status === 'pending') splitsIn.push(x);
    });
  } catch (_e) {}
  renderIncomingSplits(splitsIn);
  renderBuyerSplits(Object.values(splitsOut).flat());

  // The attendee's own ratings, so each pass shows what they already gave. RLS returns only their rows.
  const myRatings = {};
  try {
    const { data: rr } = await supabaseClient.from('event_ratings').select('event_id, stars').eq('user_id', user.id);
    (rr || []).forEach(r => { myRatings[String(r.event_id)] = Number(r.stars); });
  } catch (_e) {}

  grid.innerHTML = '';

  if (!allTickets.length) {
    grid.innerHTML = `<div class="empty">You have not booked any event passes yet.<br><br><a href="index.html"><button type="button">Explore Events</button></a></div>`;
    return;
  }

  allTickets.forEach(t => {
    const card = document.createElement('div');
    card.className = 'card';
    card.id = `ticketCard-${esc(t.id)}`;
    const eventName = t.events?.name || t.name || 'Campus Event';
    const eventCampus = t.events?.campus || t.campus || 'Main Campus';
    const eventVenue = t.events?.venue || t.venue || 'Campus Center';
    const ended = ['used', 'refunded', 'cancelled'].includes(t.status);
    const statusLabel = t.status === 'used' ? 'USED · CHECKED IN'
      : t.status === 'refunded' ? 'REFUNDED'
      : t.status === 'cancelled' ? 'EVENT CANCELLED'
      : 'VALID ENTRY PASS';
    const endedMsg = t.status === 'used' ? 'Thanks for coming. This pass was used for entry.'
      : t.status === 'refunded' ? 'This pass no longer works. Your refund arrives within 2 working days.'
      : t.status === 'cancelled' ? 'This event was cancelled. Your refund is on its way.'
      : '';
    card.className = `card ticket-pass${ended ? ' is-ended' : ''}`;

    card.innerHTML = `
      <div class="tp-head"><svg class="tp-logo" viewBox="0 0 280 90" width="110" height="36" role="img" aria-label="Tag Line"><rect x="18" y="15" width="60" height="60" rx="14" fill="none" stroke="#ff7b36" stroke-width="5"/><path d="M32 34 H58 M45 34 V58" stroke="#f4f6ff" stroke-width="5" stroke-linecap="round"/><path d="M56 44 V58 H66" fill="none" stroke="#ff7b36" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/><image href="icons/tagline-wordmark.webp" x="98" y="16" width="170" height="59" preserveAspectRatio="xMinYMid meet"/></svg></div>
      <div class="tp-center">
        <span class="tp-status">${statusLabel}</span>
        <div class="tp-id">PASS ID ${esc(t.id)}</div>
        <h3>${esc(eventName)}</h3>
        ${t.table_id ? `<p class="tp-table">${esc(t.tier_name || 'Table')} · Seat ${esc(t.seat_no ?? '')}${t.table_seats ? ` of ${esc(t.table_seats)}` : ''}${t.pass_label ? ` · ${esc(t.pass_label)}` : ''}</p>` : ''}
      </div>
      <dl class="pass-facts tp-facts">
        <div><dt>Date</dt><dd>${esc(t.events?.date || t.date || 'Date not specified')}</dd></div>
        <div><dt>Campus</dt><dd>${esc(eventCampus)}</dd></div>
        <div><dt>Venue</dt><dd>${esc(eventVenue)}</dd></div>
      </dl>
      <div class="tp-perf"></div>
      ${ended
        ? `<div class="tp-ended"><p>${endedMsg}</p><span class="tp-stamp">${esc(statusLabel.split(' · ')[0])}</span></div>`
        : `<div class="qr-wrap"><div class="qr-box" data-qr="${esc(t.id)}"></div><p class="qr-hint">Show this QR code at the entrance</p></div>`}
      ${t.status === 'used' ? ratePanel(t, myRatings) : ''}
      <div class="tp-actions">
        ${ended ? '' : `<button type="button" class="download-btn" onclick="downloadTicketImage('${esc(escAttr(t.id))}')">Download pass image</button>`}
        ${ended ? '' : `<button type="button" class="download-btn" onclick="resendPassEmail('${esc(escAttr(t.id))}', this)">Email me this pass</button>`}
        ${t.status === 'valid' && Number(t.price) > 0 ? `<button type="button" class="download-btn" onclick="requestRefund('${esc(escAttr(t.id))}', this)">Request refund (97%)</button>` : ''}
        ${t.status === 'valid' && t.table_id
          ? (splitsOut[t.id] ? '' : `<button type="button" class="download-btn" onclick="openSplitSheet('${esc(escAttr(t.id))}')">Split pass with friends</button>`)
          : (t.status === 'valid' ? (outgoing[t.id]
            ? `<button type="button" class="download-btn" onclick="cancelTransfer('${esc(escAttr(outgoing[t.id].id))}', this)">Cancel transfer (waiting for friend)</button>`
            : `<button type="button" class="download-btn" onclick="openTransferSheet('${esc(escAttr(t.id))}')">Transfer pass to a friend</button>`) : '')}
      </div>
    `;
    grid.appendChild(card);
    if (window.TagLineQR) TagLineQR.mount(card);
  });
}

// Event rating for a checked-in attendee. The server only accepts it for a used pass.
// Pick a number 1-5, then submit. Once rated, show the result with a Change option.
function ratePanel(t, mine) {
  const eventId = String(t.event_id || '');
  if (!eventId) return '';
  const current = mine[eventId];
  if (current) {
    return `<div class="tp-rate tp-rate-done" data-event="${esc(escAttr(eventId))}" data-current="${current}"><p class="rate-thanks">Thanks for rating!</p><p class="rate-summary">You rated this event ${current} of 5.</p><button type="button" class="rate-change" onclick="changeRating(this)">Change rating</button></div>`;
  }
  return ratePicker(eventId, 0);
}

function ratePicker(eventId, selected) {
  const pills = [1, 2, 3, 4, 5].map(n =>
    `<button type="button" class="rate-pill${n === selected ? ' on' : ''}" aria-pressed="${n === selected}" aria-label="Rate ${n} out of 5" onclick="pickRating(this, ${n})">${n}</button>`
  ).join('');
  return `<div class="tp-rate" data-event="${esc(escAttr(eventId))}" data-picked="${selected || ''}"><p class="rate-title">How was the event?</p><p>Your rating goes to the organisers.</p><div class="rate-pills" role="group" aria-label="Rate this event from 1 to 5">${pills}</div><button type="button" class="rate-submit" onclick="submitRating(this)"${selected ? '' : ' hidden'}>Submit rating</button></div>`;
}

function pickRating(btn, n) {
  const wrap = btn.closest('.tp-rate');
  if (!wrap) return;
  wrap.dataset.picked = String(n);
  wrap.querySelectorAll('.rate-pill').forEach((b, i) => {
    const on = i + 1 === n;
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', String(on));
  });
  const submit = wrap.querySelector('.rate-submit');
  if (submit) submit.hidden = false;
}

function changeRating(btn) {
  const wrap = btn.closest('.tp-rate');
  if (!wrap) return;
  wrap.outerHTML = ratePicker(wrap.dataset.event, Number(wrap.dataset.current));
}

async function submitRating(btn) {
  const wrap = btn.closest('.tp-rate');
  const stars = Number(wrap?.dataset.picked);
  const eventId = wrap?.dataset.event;
  if (!stars || !eventId) return;
  wrap.querySelectorAll('button').forEach(b => { b.disabled = true; });
  try {
    const { error } = await supabaseClient.rpc('rate_event', { p_event_id: eventId, p_stars: stars });
    if (error) throw error;
    showToast('THANKS', `You rated this event ${stars} of 5.`, '⭐');
    await loadUserTickets();
  } catch (e) {
    showToast('RATING NOT SAVED', (e && e.message) || 'Please try again.', '⚠️');
    wrap.querySelectorAll('button').forEach(b => { b.disabled = false; });
  }
}

function downloadTicketImage(ticketId) {
  const cardEl = document.getElementById(`ticketCard-${ticketId}`);
  if (!cardEl) return;

  showToast('PREPARING DOWNLOAD', 'Generating pass image...', '📥');

  const downloadBtn = cardEl.querySelector('.download-btn');
  if (downloadBtn) downloadBtn.style.display = 'none';

  html2canvas(cardEl, { scale: 3, backgroundColor: '#FFFBF3' }).then(canvas => {
    if (downloadBtn) downloadBtn.style.display = 'block';

    const link = document.createElement('a');
    link.download = `TagLine-Pass-${ticketId}.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();

    showToast('DOWNLOAD COMPLETE', 'Pass image saved to your device!', '✅');
  }).catch(() => {
    if (downloadBtn) downloadBtn.style.display = 'block';
    showToast('DOWNLOAD ERROR', 'Failed to generate image.', '⚠️');
  });
}

async function resendPassEmail(ticketId, btn) {
  const busy = TLMotion.busy(btn, 'Sending…');
  let sent = false;
  try {
    const { data: sessionData } = await supabaseClient.auth.getSession();
    const token = sessionData?.session?.access_token;
    if (!token) throw new Error('Please sign in first.');
    const resp = await fetch(`${SUPABASE_URL}/functions/v1/send-ticket-email`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'apikey': SUPABASE_ANON_KEY, 'Authorization': `Bearer ${token}` },
      body: JSON.stringify({ ticket_id: ticketId, resend: true })
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) throw new Error(data.error || 'Could not send the email.');
    if (data.emailed) { sent = true; showToast('EMAIL SENT', 'Your pass has been emailed to you.', '✉️'); }
    else if (data.reason === 'sent recently') showToast('ALREADY SENT', 'Please wait a few minutes before asking again.', '⚠️');
    else showToast('NOT SENT', data.reason || 'The email could not be sent.', '⚠️');
  } catch (err) {
    showToast('EMAIL ERROR', err.message, '⚠️');
  } finally {
    if (sent) busy.success('✓ Sent'); else busy.fail();
  }
}
// Buyer asks for 97% back. Allowed only up to the event's refund cutoff (the server checks that).
async function requestRefund(ticketId, btn) {
  if (!window.confirm('Request a refund of 97% of what you paid? Your pass will stop working.')) return;
  const busy = TLMotion.busy(btn, 'Requesting…');
  try {
    const { data: sessionData } = await supabaseClient.auth.getSession();
    const token = sessionData?.session?.access_token;
    if (!token) throw new Error('Please sign in first.');
    const resp = await fetch(`${SUPABASE_URL}/functions/v1/request-refund`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'apikey': SUPABASE_ANON_KEY, 'Authorization': `Bearer ${token}` },
      body: JSON.stringify({ ticket_id: ticketId })
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) throw new Error(data.error || 'Could not request the refund.');
    showToast('REFUND REQUESTED', 'Your refund reaches your account within 2 working days.', '✅');
    setTimeout(() => window.location.reload(), 1500);
  } catch (err) {
    showToast('REFUND ERROR', err.message, '⚠️');
    busy.fail();
  }
}
window.requestRefund = requestRefund;
window.resendPassEmail = resendPassEmail;
window.downloadTicketImage = downloadTicketImage;
window.openSplitSheet = openSplitSheet;
window.closeSplitSheet = closeSplitSheet;
window.cancelSplit = cancelSplit;

loadUserTickets();

// Returning from Paystack: the webhook may take a few seconds to create the ticket, so refresh until it appears.
(function waitForPaidTicket() {
  const ref = new URLSearchParams(window.location.search).get('paid');
  if (!ref) return;
  showToast('PAYMENT RECEIVED', 'Confirming your payment. Your pass will appear here shortly.', '🎟️');
  let tries = 0;
  const timer = setInterval(() => {
    tries += 1;
    loadUserTickets();
    if (tries >= 10) clearInterval(timer);
  }, 3000);
})();

// ---- Table pass splits ----
// The buyer keeps a table's passes until they split some to friends. A friend's split only becomes their
// pass after they accept it. The buyer can cancel a split at any time until the pass is checked in.
function openSplitSheet(ticketId) {
  closeSplitSheet();
  const wrap = document.createElement('div');
  wrap.id = 'splitSheet';
  wrap.className = 'transfer-sheet';
  wrap.innerHTML = `<div class="transfer-panel" role="dialog" aria-label="Split this pass">
    <div class="transfer-grab"></div>
    <h4>Split this pass with friends</h4>
    <p>Add each friend's Tag Line username or email, one per line. Each one gets a request, and their pass is only theirs once they accept. They pay nothing.</p>
    <textarea id="splitFriends" class="transfer-input" rows="3" placeholder="@ada&#10;tunde@example.com" autocomplete="off"></textarea>
    <input id="splitPassword" class="transfer-input" type="password" placeholder="Your password" autocomplete="current-password">
    <p class="transfer-warn">Enter your password to confirm. You keep at least one pass for yourself. You can cancel a split until the pass is checked in.</p>
    <button type="button" class="transfer-go" id="splitGo">Send split requests</button>
    <button type="button" class="transfer-cancel" onclick="closeSplitSheet()">Cancel</button>
  </div>`;
  document.body.appendChild(wrap);
  if (window.TLMotion) {
    wrap._release = TLMotion.trapFocus(wrap, closeSplitSheet);
  }
  document.getElementById('splitGo').addEventListener('click', async function () {
    const friends = (document.getElementById('splitFriends').value || '')
      .split(/[\n,]+/).map(x => x.trim()).filter(Boolean);
    const password = document.getElementById('splitPassword').value || '';
    if (!friends.length) return showToast('ADD FRIENDS', 'Enter at least one username or email.', '⚠️');
    if (!password) return showToast('PASSWORD NEEDED', 'Enter your password to split the pass.', '⚠️');
    const btn = this;
    btn.disabled = true;
    btn.textContent = 'Sending…';
    try {
      const { data: sessionData } = await supabaseClient.auth.getSession();
      const token = sessionData?.session?.access_token || '';
      const resp = await fetch(`${SUPABASE_URL}/functions/v1/request-table-split`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'apikey': SUPABASE_ANON_KEY, 'Authorization': `Bearer ${token}` },
        body: JSON.stringify({ ticket_id: ticketId, password, friends }),
      });
      const out = await resp.json().catch(() => ({}));
      if (!resp.ok || !out.ok) throw new Error(out.error || 'Could not send the splits.');
      closeSplitSheet();
      showToast('SPLIT SENT', 'Your friends have been asked. Their passes move once they accept.', '✅');
      loadUserTickets();
    } catch (err) {
      btn.disabled = false;
      btn.textContent = 'Send split requests';
      showToast('SPLIT FAILED', err.message || 'Please try again.', '⚠️');
    }
  });
}

function closeSplitSheet() {
  const el = document.getElementById('splitSheet');
  if (!el) return;
  if (el._release) el._release();
  el.remove();
}

async function cancelSplit(splitId, btn) {
  if (btn) btn.disabled = true;
  const { data, error } = await supabaseClient.rpc('cancel_table_split', { p_split_id: splitId });
  if (error || !data || !data.ok) {
    if (btn) btn.disabled = false;
    showToast('CANCEL FAILED', (data && data.error) || 'Could not cancel this split.', '⚠️');
    return;
  }
  showToast('SPLIT CANCELLED', 'The pass is yours again.', '✅');
  loadUserTickets();
}

async function respondSplit(splitId, action, btn) {
  if (btn) btn.disabled = true;
  const rpc = action === 'accept' ? 'accept_table_split' : 'decline_table_split';
  const { data, error } = await supabaseClient.rpc(rpc, { p_split_id: splitId });
  if (error || !data || !data.ok) {
    if (btn) btn.disabled = false;
    showToast('SPLIT FAILED', (data && data.error) || 'Please try again.', '⚠️');
    return;
  }
  showToast(action === 'accept' ? 'SPLIT ACCEPTED' : 'SPLIT DECLINED',
    action === 'accept' ? 'The pass is now in your tickets.' : 'The buyer has been told.', '✅');
  loadUserTickets();
}

// Splits waiting for this person to answer.
function renderIncomingSplits(list) {
  const old = document.getElementById('incomingSplits');
  if (old) old.remove();
  if (!list.length) return;
  const grid = document.getElementById('ticketGrid');
  if (!grid) return;
  const box = document.createElement('div');
  box.id = 'incomingSplits';
  box.className = 'transfer-banner';
  box.innerHTML = list.map(x => `<div class="transfer-banner-row">
      <p><strong>A friend split a table pass to you (split ${esc(x.split_no)}).</strong> Accept it to add it to your tickets, or decline it.</p>
      <div class="transfer-banner-actions">
        <button type="button" class="transfer-go" data-split-accept="${esc(escAttr(x.id))}">Accept split</button>
        <button type="button" class="transfer-cancel" data-split-decline="${esc(escAttr(x.id))}">Decline split</button>
      </div>
    </div>`).join('');
  box.querySelectorAll('[data-split-accept]').forEach(b => b.addEventListener('click', () => respondSplit(b.getAttribute('data-split-accept'), 'accept', b)));
  box.querySelectorAll('[data-split-decline]').forEach(b => b.addEventListener('click', () => respondSplit(b.getAttribute('data-split-decline'), 'decline', b)));
  grid.parentNode.insertBefore(box, grid);
}

// The buyer's splits that are still open (waiting or accepted). Each can be cancelled until check-in.
function renderBuyerSplits(list) {
  const old = document.getElementById('buyerSplits');
  if (old) old.remove();
  if (!list.length) return;
  const grid = document.getElementById('ticketGrid');
  if (!grid) return;
  const box = document.createElement('div');
  box.id = 'buyerSplits';
  box.className = 'transfer-banner';
  box.innerHTML = `<div class="transfer-banner-row"><p><strong>Your split passes</strong></p>${list.map(x => `
      <div class="transfer-banner-actions" style="grid-template-columns:1fr auto;align-items:center;margin-bottom:8px">
        <span style="font-size:13px">Split ${esc(x.split_no)} · ${x.status === 'accepted' ? 'accepted' : 'waiting for your friend'}</span>
        <button type="button" class="transfer-cancel" data-split-cancel="${esc(escAttr(x.id))}">Cancel split</button>
      </div>`).join('')}</div>`;
  box.querySelectorAll('[data-split-cancel]').forEach(b => b.addEventListener('click', () => cancelSplit(b.getAttribute('data-split-cancel'), b)));
  grid.parentNode.insertBefore(box, grid);
}

// ---- Pass transfer ----
function openTransferSheet(ticketId) {
  closeTransferSheet();
  const wrap = document.createElement('div');
  wrap.id = 'transferSheet';
  wrap.className = 'transfer-sheet';
  wrap.innerHTML = `<div class="transfer-panel" role="dialog" aria-label="Transfer this pass">
    <div class="transfer-grab"></div>
    <h4>Transfer this pass</h4>
    <p>Send this pass to a friend's Tag Line account. Your current pass stops working as soon as they accept.</p>
    <input id="transferTo" class="transfer-input" type="text" placeholder="Friend's email or Tag Line nickname" autocomplete="off">
    <p class="transfer-warn">They must have a Tag Line account. Transfers close 2 hours before the event starts.</p>
    <button type="button" class="transfer-go" id="transferGo">Send transfer</button>
    <button type="button" class="transfer-cancel" onclick="closeTransferSheet()">Cancel</button>
  </div>`;
  document.body.appendChild(wrap);
  if (window.TLMotion && TLMotion.trapFocus) {
    wrap._release = TLMotion.trapFocus(wrap, closeTransferSheet);
  }
  document.getElementById('transferGo').addEventListener('click', async function () {
    const to = (document.getElementById('transferTo').value || '').trim();
    if (!to) { showToast('ADD A RECIPIENT', "Enter your friend's email or nickname.", '⚠️'); return; }
    this.disabled = true;
    try {
      const { data, error } = await supabaseClient.rpc('request_ticket_transfer', { p_ticket_id: ticketId, p_recipient: to });
      if (error) throw error;
      if (!data || !data.ok) throw new Error((data && data.error) || 'Could not send the transfer.');
      closeTransferSheet();
      showToast('TRANSFER SENT', 'Your friend has been told. Your pass works until they accept.', '✅');
      loadUserTickets();
    } catch (err) {
      showToast('TRANSFER FAILED', err.message || 'Please try again.', '⚠️');
      this.disabled = false;
    }
  });
}

function closeTransferSheet() {
  const el = document.getElementById('transferSheet');
  if (!el) return;
  if (el._release) el._release();
  el.remove();
}

async function cancelTransfer(transferId, btn) {
  if (btn) btn.disabled = true;
  const { data, error } = await supabaseClient.rpc('resolve_ticket_transfer', { p_transfer_id: transferId, p_action: 'cancel' });
  if (error || !data || !data.ok) {
    showToast('COULD NOT CANCEL', (data && data.error) || 'Please try again.', '⚠️');
    if (btn) btn.disabled = false;
    return;
  }
  showToast('TRANSFER CANCELLED', 'Your pass is still yours.', '✅');
  loadUserTickets();
}

async function respondTransfer(transferId, action, btn) {
  if (btn) btn.disabled = true;
  const call = action === 'accept'
    ? supabaseClient.rpc('accept_ticket_transfer', { p_transfer_id: transferId })
    : supabaseClient.rpc('resolve_ticket_transfer', { p_transfer_id: transferId, p_action: 'decline' });
  const { data, error } = await call;
  if (error || !data || !data.ok) {
    showToast('COULD NOT UPDATE', (data && data.error) || 'Please try again.', '⚠️');
    if (btn) btn.disabled = false;
    return;
  }
  showToast(action === 'accept' ? 'PASS ADDED' : 'TRANSFER DECLINED',
    action === 'accept' ? 'The pass is now in your tickets.' : 'The sender has been told.', '✅');
  loadUserTickets();
}

function renderIncomingTransfers(list) {
  const old = document.getElementById('incomingTransfers');
  if (old) old.remove();
  if (!list.length) return;
  const grid = document.getElementById('ticketGrid');
  if (!grid) return;
  const box = document.createElement('div');
  box.id = 'incomingTransfers';
  box.className = 'transfer-banner';
  box.innerHTML = list.map(x => `<div class="transfer-banner-row">
      <p><strong>Someone wants to send you a pass.</strong> Accept it to add it to your tickets.</p>
      <div class="transfer-banner-actions">
        <button type="button" class="transfer-go" data-accept="${esc(escAttr(x.id))}">Accept pass</button>
        <button type="button" class="transfer-cancel" data-decline="${esc(escAttr(x.id))}">Decline</button>
      </div>
    </div>`).join('');
  box.querySelectorAll('[data-accept]').forEach(b => b.addEventListener('click', () => respondTransfer(b.getAttribute('data-accept'), 'accept', b)));
  box.querySelectorAll('[data-decline]').forEach(b => b.addEventListener('click', () => respondTransfer(b.getAttribute('data-decline'), 'decline', b)));
  grid.parentNode.insertBefore(box, grid);
}
