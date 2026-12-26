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

// Mobile Sidebar Drawer Toggle
const menuToggle = document.getElementById('menuToggle');
const sidebarEl = document.getElementById('sidebar');
const drawerBackdrop = document.getElementById('drawerBackdrop');

function setDrawerOpen(open) {
  if (!sidebarEl || !drawerBackdrop || !menuToggle) return;
  sidebarEl.classList.toggle('active', open);
  drawerBackdrop.classList.toggle('active', open);
  menuToggle.textContent = open ? '✕' : '☰';
}

if (menuToggle) {
  menuToggle.addEventListener('click', () => {
    const isOpen = sidebarEl?.classList.contains('active');
    setDrawerOpen(!isOpen);
  });
}

if (drawerBackdrop) {
  drawerBackdrop.addEventListener('click', () => setDrawerOpen(false));
}

function goToCategory(categoryName) {
  setDrawerOpen(false);
  window.location.href = `index.html?category=${encodeURIComponent(categoryName)}`;
}

function renderNavbar() {
  let user = null;
  try {
    user = JSON.parse(localStorage.getItem('cv_user') || 'null');
  } catch (e) {
    user = null;
  }

  const nav = document.getElementById('navLinks');
  if (!nav) return;

  const isOrganizer = Boolean(user && (user.role === 'organizer' || user.is_organizer === true));
  const categoryShortcuts = `
    <div class="nav-group">
      <div class="nav-label">Vibes &amp; Categories</div>
      <button type="button" class="side-link" onclick="goToCategory('Music & Nightlife')">🎵 Music &amp; Nightlife</button>
      <button type="button" class="side-link" onclick="goToCategory('Comedy')">🎤 Comedy</button>
      <button type="button" class="side-link" onclick="goToCategory('Game Fest/Tournament')">🎮 Gaming</button>
      <button type="button" class="side-link" onclick="goToCategory('Campus Carnival')">🎪 Campus Carnival</button>
    </div>
  `;

  if (!user) {
    nav.innerHTML = `
      <div class="nav-group">
        <div class="nav-label">Explore</div>
        <a href="index.html"><svg class="tl-nav-mark" viewBox="14 11 68 68" width="16" height="16" aria-hidden="true"><rect x="18" y="15" width="60" height="60" rx="14" fill="none" stroke="#ff7b36" stroke-width="5"/><path d="M32 34 H58 M45 34 V58" stroke="#f4f6ff" stroke-width="5" stroke-linecap="round"/><path d="M56 44 V58 H66" fill="none" stroke="#ff7b36" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/></svg> Discover</a>
      </div>
      ${categoryShortcuts}
      <div class="nav-group">
        <div class="nav-label">Account</div>
        <a href="login.html" class="logout-btn">🔐 Login / Sign Up</a>
      </div>
    `;
    return;
  }

  const hostSection = isOrganizer ? `
    <div class="nav-group">
      <div class="nav-label">Host Tools</div>
      <a href="organizer_dashboard.html">📊 My Dashboard</a>
      <a href="organizer.html">+ Create Event</a>
      <a href="verify.html">🔍 Scan Tickets</a>
    </div>
  ` : '';

  nav.innerHTML = `
    <div class="nav-group">
      <div class="nav-label">Explore</div>
      <a href="index.html"><svg class="tl-nav-mark" viewBox="14 11 68 68" width="16" height="16" aria-hidden="true"><rect x="18" y="15" width="60" height="60" rx="14" fill="none" stroke="#ff7b36" stroke-width="5"/><path d="M32 34 H58 M45 34 V58" stroke="#f4f6ff" stroke-width="5" stroke-linecap="round"/><path d="M56 44 V58 H66" fill="none" stroke="#ff7b36" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/></svg> Discover</a>
      <a href="ticket.html" class="active">🎟️ My Tickets</a>
      <a href="organizers.html">⭐ Organizers</a>
    </div>
    ${categoryShortcuts}
    ${hostSection}
    <div class="nav-group">
      <div class="nav-label">Account</div>
      <a href="#" onclick="logout()" class="logout-btn">Logout (${esc(user.nickname)})</a>
    </div>
  `;
}

async function logout() {
  localStorage.removeItem('cv_user');
  // Clear this device's session first, so a page reload or navigation can't leave it signed in.
  try { await supabaseClient.auth.signOut({ scope: 'local' }); } catch (_e) {}
  supabaseClient.auth.signOut().catch(() => {});
  sessionStorage.setItem('cv_flash_toast', JSON.stringify({
    tag: 'AUTHENTICATION',
    msg: 'Logged out successfully.',
    icon: '🔒'
  }));
  window.location.href = 'login.html';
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
      <div class="tp-head"><svg class="tp-logo" viewBox="0 0 280 90" width="110" height="36" role="img" aria-label="Tag Line"><rect x="18" y="15" width="60" height="60" rx="14" fill="none" stroke="#ff7b36" stroke-width="5"/><path d="M32 34 H58 M45 34 V58" stroke="#f4f6ff" stroke-width="5" stroke-linecap="round"/><path d="M56 44 V58 H66" fill="none" stroke="#ff7b36" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/><text x="98" y="55" fill="#f4f6ff" font-family="Plus Jakarta Sans, Arial, sans-serif" font-size="30" font-weight="800" letter-spacing="-0.9">Tag Line</text></svg></div>
      <div class="tp-center">
        <span class="tp-status">${statusLabel}</span>
        <div class="tp-id">PASS ID ${esc(t.id)}</div>
        <h3>${esc(eventName)}</h3>
        ${t.table_id ? `<p class="tp-table">${esc(t.tier_name || 'Table')} · Seat ${esc(t.seat_no ?? '')}${t.table_seats ? ` of ${esc(t.table_seats)}` : ''}</p>` : ''}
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
      <div class="tp-actions">
        ${ended ? '' : `<button type="button" class="download-btn" onclick="downloadTicketImage('${esc(escAttr(t.id))}')">Download pass image</button>`}
        ${ended ? '' : `<button type="button" class="download-btn" onclick="resendPassEmail('${esc(escAttr(t.id))}', this)">Email me this pass</button>`}
        ${t.status === 'valid' && Number(t.price) > 0 ? `<button type="button" class="download-btn" onclick="requestRefund('${esc(escAttr(t.id))}', this)">Request refund (97%)</button>` : ''}
        ${t.status === 'valid' ? (outgoing[t.id]
          ? `<button type="button" class="download-btn" onclick="cancelTransfer('${esc(escAttr(outgoing[t.id].id))}', this)">Cancel transfer (waiting for friend)</button>`
          : `<button type="button" class="download-btn" onclick="openTransferSheet('${esc(escAttr(t.id))}')">Transfer pass to a friend</button>`) : ''}
      </div>
    `;
    grid.appendChild(card);
    if (window.TagLineQR) TagLineQR.mount(card);
  });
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

window.goToCategory = goToCategory;
window.logout = logout;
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

renderNavbar();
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

// Show the Admin menu section to admins.
TagLineAdminNav.attach(supabaseClient);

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
