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

function money(n) {
  return Number(n) === 0 ? 'Free' : '₦' + Number(n).toLocaleString('en-NG');
}

const pendingToast = JSON.parse(sessionStorage.getItem('cv_flash_toast') || 'null');
if (pendingToast) {
  showToast(pendingToast.tag, pendingToast.msg, pendingToast.icon);
  sessionStorage.removeItem('cv_flash_toast');
}

function isPastEvent(eventDateStr) {
  if (!eventDateStr) return false;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const eventDate = new Date(eventDateStr + 'T23:59:59');
  return eventDate < today;
}

function setProfilePayout(bankName) {
  const el = document.getElementById('profPayout');
  if (el) el.textContent = bankName ? 'Verified' : 'Not set up';
}

// Ratings per event, from event_rating_summary. Individual ratings are never read here.
var dashboardRatings = {};

async function fetchRatingSummaries(eventIds) {
  dashboardRatings = {};
  if (!eventIds.length) return dashboardRatings;
  try {
    const { data, error } = await supabaseClient.rpc('event_rating_summary', { p_event_ids: eventIds });
    if (error) throw error;
    (data || []).forEach(r => {
      dashboardRatings[String(r.event_id)] = { average: Number(r.average) || 0, count: Number(r.rating_count) || 0 };
    });
  } catch (e) {
    dashboardRatings = {};
  }
  return dashboardRatings;
}

function ratingLine(eventId) {
  const r = dashboardRatings[String(eventId)];
  if (!r || !r.count) return '<div class="event-rating"><span>No ratings yet</span></div>';
  return `<div class="event-rating" title="Average of ${esc(r.count)} attendee ratings"><b>★ ${esc(r.average.toFixed(1))}</b><span>${esc(r.count)} ${r.count === 1 ? 'rating' : 'ratings'}</span></div>`;
}

// Organizer rating: the average of all their event ratings, weighted by how many each event has.
function setProfileRating() {
  const el = document.getElementById('profRating');
  if (!el) return;
  const rows = Object.values(dashboardRatings).filter(r => r.count > 0);
  const total = rows.reduce((n, r) => n + r.count, 0);
  if (!total) { el.textContent = 'No ratings yet'; return; }
  const weighted = rows.reduce((n, r) => n + r.average * r.count, 0) / total;
  el.textContent = `${weighted.toFixed(1)} ★`;
}

function updateProfileDetails() {
  const active = document.getElementById('profActive');
  if (active) active.textContent = String(dashboardEvents.filter(e => !isPastEvent(e.date)).length);
  const nextEl = document.getElementById('profNextEvent');
  if (!nextEl) return;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const upcoming = dashboardEvents
    .filter(e => e.date && new Date(e.date) >= today)
    .sort((a, b) => new Date(a.date) - new Date(b.date));
  if (!upcoming.length) { nextEl.textContent = 'None scheduled'; return; }
  const next = upcoming[0];
  const when = new Date(next.date).toLocaleDateString('en-NG', { day: 'numeric', month: 'short' });
  nextEl.textContent = `${next.name || next.title || 'Untitled event'} · ${when}`;
}

async function loadOrganizerProfileCard() {
  let user = null;
  try {
    user = JSON.parse(localStorage.getItem('cv_user') || 'null');
  } catch (e) {
    user = null;
  }

  const isOrganizer = user && (user.role === 'organizer' || user.is_organizer === true);
  if (!user || !isOrganizer) {
    sessionStorage.setItem('cv_flash_toast', JSON.stringify({
      tag: 'ACCESS RESTRICTED',
      msg: 'Organizer account required to access dashboard.',
      icon: '🔐'
    }));
    window.location.href = 'login.html';
    return;
  }

  // Populate Profile Card Details
  const nickname = user.nickname || user.name || 'Organizer Host';
  const initial = nickname.charAt(0).toUpperCase();

  let dynamicEmail = user.email || '';
  if (!dynamicEmail || dynamicEmail.includes('@campusvibe.local') || dynamicEmail.includes('@tagline.local')) {
    const { data: authData } = await supabaseClient.auth.getUser();
    if (authData?.user?.email) {
      dynamicEmail = authData.user.email;
      user.email = dynamicEmail;
      localStorage.setItem('cv_user', JSON.stringify(user));
    }
  }

  if (!dynamicEmail || dynamicEmail.includes('@campusvibe.local') || dynamicEmail.includes('@tagline.local')) {
    dynamicEmail = user.phone ? `Phone: ${user.phone}` : `${nickname.toLowerCase()}@tagline.com`;
  }

  document.getElementById('profAvatar').textContent = initial;
  document.getElementById('profNickname').textContent = nickname;
  document.getElementById('profEmail').textContent = dynamicEmail;
  document.getElementById('profCampusText').textContent = user.campus || 'SDU, Ozoro';
}

// Tickets for the organizer's events, kept for the attendee export.
let dashboardTickets = [];

// Per-event numbers for the grid and the sales CSV. Filled by loadDashboard.
var dashboardEvents = [];
var dashboardSummaries = {};

// Counts a valid or used pass as sold; refunded passes are not sold any more.
// Capacity is known only when every tier has a numeric limit.
function summariseEvent(e, tickets) {
  const active = tickets.filter(t => t.status === 'valid' || t.status === 'used');
  const checkedIn = tickets.filter(t => t.status === 'used').length;
  const refunds = tickets.filter(t => t.status === 'refunded').length;
  const revenue = active.reduce((sum, t) => sum + (Number(t.price) || 0), 0);
  let capacity = null;
  if (Array.isArray(e.tiers) && e.tiers.length) {
    const limits = e.tiers.map(t => Number(t?.limit));
    if (limits.every(n => Number.isFinite(n) && n > 0)) capacity = limits.reduce((a, b) => a + b, 0);
  }
  return { sold: active.length, checkedIn, refunds, revenue, capacity };
}

async function loadDashboard() {
  let user = null;
  try {
    user = JSON.parse(localStorage.getItem('cv_user') || 'null');
  } catch (e) {}

  const isOrganizer = user && (user.role === 'organizer' || user.is_organizer === true);
  if (!user || !isOrganizer) return;

  const grid = document.getElementById('myEventsGrid');
  grid.innerHTML = window.TLMotion ? TLMotion.skeletonCards(3) : '<div class="empty">Loading your managed events...</div>';

  // Only events this account owns. Matching on the organizer name let other accounts see
  // events that share a name, so ownership is checked by user ID instead.
  const { data: authData } = await supabaseClient.auth.getUser();
  const uid = authData?.user?.id || null;
  if (!uid) {
    grid.innerHTML = `<div class="empty">Please sign in again to see your events.</div>`;
    return;
  }

  // Only the fields this page reads, so the download is smaller.
  const { data: ownEvents, error } = await supabaseClient
    .from('events')
    .select('id, name, title, organizer, organizer_name, venue, campus, campus_name, category, date, starts_at, price, ticket_price_ngn, tiers, status, cancel_requested_at, voting_enabled')
    .or(`submitted_by.eq.${uid},organizer_id.eq.${uid}`)
    .order('created_at', { ascending: false });

  if (error) {
    grid.innerHTML = `<div class="empty">Error fetching events: ${esc(error.message)}</div>`;
    return;
  }

  const myEvents = ownEvents || [];

  grid.innerHTML = '';

  if (!myEvents.length) {
    grid.innerHTML = `<div class="empty">You have not created any events yet.<br><br><a href="organizer.html"><button type="button">＋ Host Your First Event</button></a></div>`;
    document.getElementById('statEvents').textContent = '0';
    document.getElementById('statTickets').textContent = '0';
    document.getElementById('statRevenue').textContent = '₦0';
    renderEarnings([], []);
    return;
  }

  const eventIds = myEvents.map(e => String(e.id));
  const { data: allTickets } = await supabaseClient
    .from('tickets')
    .select('id, event_id, price, status, tier_name, user_name, created_at, verified_at')
    .in('event_id', eventIds);

  const myTickets = (allTickets || []).filter(t => eventIds.includes(String(t.event_id)));
  dashboardTickets = myTickets;
  await fetchRatingSummaries(eventIds);

  const earnings = renderEarnings(myEvents, myTickets);
  renderPayoutSummary(earnings);
  renderReportsList(myEvents, myTickets);

  document.getElementById('statEvents').textContent = myEvents.length;
  setStat('statTickets', myTickets.length);
  setStat('statRevenue', earnings.gross, n => naira(Math.round(n)));
  dashboardEvents = myEvents;
  updateProfileDetails();
  setProfileRating();
  dashboardSummaries = {};
  myEvents.forEach(e => {
    dashboardSummaries[String(e.id)] = summariseEvent(e, myTickets.filter(t => String(t.event_id) === String(e.id)));
  });
  const allSums = Object.values(dashboardSummaries);
  const checkedTotal = allSums.reduce((n, s) => n + s.checkedIn, 0);
  setStat('statCheckedIn', checkedTotal);
  const attendancePct = myTickets.length ? (checkedTotal / myTickets.length) * 100 : 0;
  document.getElementById('statCheckedInBar').style.width = attendancePct + '%';
  document.getElementById('statCheckedInNote').textContent = `${attendancePct.toFixed(1)}% attendance`;
  document.getElementById('statCheckedIn').nextElementSibling.textContent = `/ ${myTickets.length}`;
  // Stat card details, all from data loaded above
  const DAY_MS = 86400000;
  const nowMs = Date.now();
  const ageOf = t => nowMs - new Date(t.created_at).getTime();
  const thisWeek = myTickets.filter(t => ageOf(t) >= 0 && ageOf(t) < 7 * DAY_MS).length;
  const lastWeek = myTickets.filter(t => ageOf(t) >= 7 * DAY_MS && ageOf(t) < 14 * DAY_MS).length;
  const growthEl = document.getElementById('statTicketsNote');
  if (lastWeek) {
    const pct = Math.round(((thisWeek - lastWeek) / lastWeek) * 100);
    growthEl.textContent = `${pct >= 0 ? '↑' : '↓'} ${Math.abs(pct)}% this week`;
    growthEl.className = 'stat-note ' + (pct >= 0 ? 'up' : 'down');
  } else {
    growthEl.textContent = thisWeek ? `${thisWeek} new this week` : 'No new passes this week';
    growthEl.className = 'stat-note';
  }
  const spark = Array(14).fill(0);
  myTickets.forEach(t => {
    const d = Math.floor(ageOf(t) / DAY_MS);
    if (d >= 0 && d < 14) spark[13 - d] += 1;
  });
  const sparkMax = Math.max(1, ...spark);
  const sparkPts = spark.map((v, i) => `${(i * 120 / 13).toFixed(1)},${(34 - (v / sparkMax) * 30).toFixed(1)}`);
  document.getElementById('statSparkLine').setAttribute('d', 'M' + sparkPts.join(' L'));

  const activeCount = myEvents.filter(e => !isPastEvent(e.date)).length;
  document.getElementById('statEventsNote').textContent = `${activeCount} active, ${myEvents.length - activeCount} completed`;
  document.getElementById('statRevenuePill').textContent = `${naira(Math.round(earnings.net))} payout ready`;

  myEvents.forEach(e => {
    const ticketCount = myTickets.filter(t => String(t.event_id) === String(e.id)).length;
    const sum = dashboardSummaries[String(e.id)] || summariseEvent(e, []);
    const isPast = isPastEvent(e.date);
    const isCancelled = e.status === 'cancelled';
    let cancelControl = '';
    if (e.cancel_requested_at && !isCancelled) {
      cancelControl = '<span class="meta">Cancellation waiting for admin approval</span>';
    } else if (e.status === 'approved' && !isPast) {
      cancelControl = `<button type="button" class="secondary tl-hold" data-request-cancel="${esc(e.id)}" title="Ask an admin to cancel this event">Cancel</button>`;
    }
    if (cancelControl === '' && e.status === 'pending' && !isPast && !isCancelled) {
      cancelControl = `<button type="button" class="secondary tl-hold" data-withdraw-event="${esc(e.id)}" title="Withdraw this pending listing">Cancel</button>`;
    }
    const card = document.createElement('div');
    card.className = 'card event-card';

    card.innerHTML = `
      <h3>${esc(e.name)}</h3>
      <div class="event-facts">
        <div><span>Venue</span><b>${esc(e.venue)}</b></div>
        <div><span>Campus</span><b>${esc(e.campus)}</b></div>
        <div><span>Date</span><b>${esc(e.date)}</b></div>
        <div><span>Price</span><b>${money(e.price)}</b></div>
      </div>
      <div class="event-stats">
        <div><span>Booked</span><b>${esc(ticketCount)}</b></div>
        <div><span>Checked in</span><b>${esc(sum.checkedIn)}</b></div>
        <div><span>Revenue</span><b>${esc(naira(sum.revenue))}</b></div>
      </div>
      ${sum.capacity ? `<div class="sold-bar" title="${esc(sum.sold)} of ${esc(sum.capacity)} sold"><i style="width:${Math.min(100, Math.round((sum.sold / sum.capacity) * 100))}%"></i></div>` : ''}
      ${ratingLine(e.id)}
      <div class="tag ${isCancelled || isPast ? 'past-tag' : 'active-tag'}">${isCancelled ? 'CANCELLED' : e.cancel_requested_at ? 'CANCELLATION PENDING' : isPast ? 'PAST EVENT' : 'LIVE EVENT'}</div>
      <div class="card-actions">
        ${canManageContestants(e) ? `<a href="contestants.html?event=${esc(e.id)}"><button type="button" class="secondary" title="Manage awards and contestants">Contestants</button></a>` : ''}
        ${isPast
          ? `<a href="event_report.html?id=${encodeURIComponent(e.id)}"><button type="button" class="secondary" title="View this event's report">Report</button></a>`
          : (isCancelled ? '' : '<a href="verify.html"><button type="button" class="event-scan" title="Scan pass codes">Scan</button></a>')}
        <button type="button" class="secondary" title="Export attendees" data-export-event="${esc(e.id)}" data-event-name="${esc(e.name)}">⬇ Export</button>
        ${cancelControl}
      </div>
    `;
    grid.appendChild(card);
  });

  showContestantPrompt(myEvents);
}

// One-time pop-up after creating a pageantry event with e-voting on.
// It is shown once: the saved note is cleared as soon as it appears.
function showContestantPrompt(events) {
  let prompt = null;
  try { prompt = JSON.parse(localStorage.getItem('tl_contestant_prompt') || 'null'); } catch (e) {}
  if (!prompt) return;

  const ev = events.find(e => prompt.id
    ? String(e.id) === String(prompt.id)
    : e.name === prompt.name && canManageContestants(e));
  if (!ev || !canManageContestants(ev)) return;

  localStorage.removeItem('tl_contestant_prompt');

  if (!document.getElementById('contestantPromptStyle')) {
    const style = document.createElement('style');
    style.id = 'contestantPromptStyle';
    style.textContent = `
      .cp-scrim{position:fixed;inset:0;background:rgba(0,0,0,.6);display:grid;place-items:center;padding:16px;z-index:9999}
      .cp-modal{background:var(--panel,#151b30);border:1px solid var(--line,#2a3354);border-radius:16px;padding:20px;max-width:380px;width:100%;color:var(--text,#f4f6ff)}
      .cp-tag{display:inline-block;font-size:11px;font-weight:700;letter-spacing:.06em;color:var(--on-accent,#14213D);background:var(--accent,#FF7B36);border-radius:6px;padding:3px 7px}
      .cp-modal h2{margin:10px 0 6px;font-size:20px}
      .cp-modal p{margin:0 0 14px;color:var(--muted,#9aa4c7);font-size:14px;line-height:1.5}
      .cp-row{display:flex;gap:10px;flex-wrap:wrap}
      .cp-row a{flex:1;min-width:140px;text-align:center;text-decoration:none;padding:12px;border-radius:12px;font-weight:700;font-size:15px;background:var(--accent,#FF7B36);color:var(--on-accent,#14213D)}
      .cp-row button{flex:1;min-width:140px;padding:12px;border-radius:12px;font-weight:700;font-size:15px;background:var(--panel2,#1c2440);color:var(--text,#f4f6ff);border:1px solid var(--line,#2a3354)}
    `;
    document.head.appendChild(style);
  }

  const scrim = document.createElement('div');
  scrim.className = 'cp-scrim';
  scrim.innerHTML = `
    <div class="cp-modal" role="dialog" aria-modal="true" aria-labelledby="cpTitle">
      <span class="cp-tag">EVENT CREATED</span>
      <h2 id="cpTitle">Add your contestants</h2>
      <p>“${esc(ev.name)}” is set up. Add the contestants now so e-voting can start. You can also do this later from the event card.</p>
      <div class="cp-row">
        <a href="contestants.html?event=${esc(ev.id)}">Add contestants</a>
        <button type="button" data-cp-later>Later</button>
      </div>
    </div>`;
  scrim.addEventListener('click', e => {
    if (e.target === scrim || e.target.closest('[data-cp-later]')) scrim.remove();
  });
  document.body.appendChild(scrim);
}

// Contestants are set up only for pageantry events with e-voting turned on, and not after cancellation.
function canManageContestants(e) {
  return e.category === 'Pageantry & Award Night' && e.voting_enabled === true && e.status !== 'cancelled';
}

// A pending event has not been approved, so nothing is live. The organizer can withdraw it straight away.
async function withdrawEvent(eventId, btn) {
  const busy = TLMotion.busy(btn, 'Withdrawing…');
  const { data: authData } = await supabaseClient.auth.getUser();
  const uid = authData?.user?.id || null;
  const { error } = await supabaseClient
    .from('events')
    .update({ status: 'cancelled', cancelled_at: new Date().toISOString(), cancelled_by: uid })
    .eq('id', eventId)
    .eq('status', 'pending');
  if (error) {
    showToast('CANCEL FAILED', error.message, '⚠️');
    busy.fail();
    return;
  }
  showToast('LISTING CANCELLED', 'Your pending event was withdrawn.', '✅');
  loadDashboard();
}

// Organizer asks an admin to cancel an event. Nothing is refunded here.
async function requestCancellation(eventId, btn) {
  const answer = window.prompt('Why are you cancelling this event? An admin checks the request before the event is cancelled.');
  if (answer === null) return;
  const reason = answer.trim();
  if (reason.length < 5) {
    showToast('CANCELLATION', 'Write a short reason (at least 5 characters).', '⚠️');
    return;
  }
  const busy = TLMotion.busy(btn, 'Requesting…');
  try {
    const { data: sessionData } = await supabaseClient.auth.getSession();
    const resp = await fetch(`${SUPABASE_URL}/functions/v1/request-event-cancellation`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'apikey': SUPABASE_ANON_KEY,
        'Authorization': `Bearer ${sessionData?.session?.access_token || SUPABASE_ANON_KEY}`
      },
      body: JSON.stringify({ event_id: eventId, reason })
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) throw new Error(data.error || 'Could not send the request.');
    showToast('CANCELLATION REQUESTED', 'An admin will check it before the event is cancelled.', '✅');
    loadDashboard();
  } catch (err) {
    showToast('CANCELLATION ERROR', err.message, '⚠️');
    busy.fail();
  }
}

// Earnings: paid passes per event, with Tag Line's 3% fee taken off the gross.
// Pending payments are left out. Paystack may also charge its own fee, so "To you" is an estimate.
const TAG_LINE_FEE = 0.03;
const PAID_STATUSES = ['valid', 'used'];

// Dashboard numbers count to their new value. Falls back to a plain value if the helper is missing.
function setStat(id, value, format) {
  const el = document.getElementById(id);
  if (!el) return;
  if (window.TLMotion) { TLMotion.countTo(el, Number(value) || 0, format); return; }
  el.textContent = format ? format(value) : value;
}

function naira(n) {
  return '₦' + Math.round(Number(n) || 0).toLocaleString('en-NG');
}

function renderReportsList(events, tickets) {
  const card = document.getElementById('reportsCard');
  const list = document.getElementById('reportsList');
  if (!card || !list) return;
  const past = events
    .filter(e => isPastEvent(e.date))
    .sort((a, b) => String(b.date).localeCompare(String(a.date)));
  if (!past.length) {
    card.hidden = true;
    list.innerHTML = '';
    return;
  }
  card.hidden = false;
  list.innerHTML = past.map(e => {
    const eventTickets = tickets.filter(t => String(t.event_id) === String(e.id));
    const sold = eventTickets.filter(t => PAID_STATUSES.includes(t.status)).length;
    const checked = eventTickets.filter(t => t.status === 'used').length;
    const r = dashboardRatings[String(e.id)];
    const ratingText = r && r.count ? `★ ${r.average.toFixed(1)} (${r.count})` : 'No ratings yet';
    const name = e.name || e.title || 'Untitled event';
    return `<a class="report-row" href="event_report.html?id=${encodeURIComponent(e.id)}">
      <span class="report-row-main"><b>${esc(name)}</b><small>${esc(e.date || '')} · ${checked} of ${sold} checked in · ${esc(ratingText)}</small></span>
      <span class="report-row-go">View report →</span>
    </a>`;
  }).join('');
}

function renderPayoutSummary(totals) {
  const fmt = n => naira(Math.round(n || 0));
  const set = (id, value) => {
    const el = document.getElementById(id);
    if (el) el.textContent = value;
  };
  set('payoutGross', fmt(totals?.gross));
  set('payoutFee', fmt(totals?.fee));
  set('payoutNet', fmt(totals?.net));
  loadWithdrawable(set, fmt);
}

// Server figures: what can be withdrawn now (90% until refunds close, then 100%) and the held reserve.
async function loadWithdrawable(set, fmt) {
  try {
    const { data, error } = await supabaseClient.rpc('my_payout_summary');
    if (error || !data || !data.length) return;
    const row = data[0];
    set('payoutAvailable', fmt(row.available));
    set('payoutReserve', fmt(row.reserve));
    const note = document.getElementById('payoutNote');
    if (note) {
      note.textContent = row.cap_active
        ? 'Up to 90% of your earnings can be withdrawn until refunds close for your upcoming events. The rest is held for refunds.'
        : 'Refunds are closed for all your events, so your full balance can be withdrawn.';
    }
  } catch (err) {
    console.error('payout summary failed', err);
  }
}

function renderEarnings(events, tickets) {
  const body = document.getElementById('earningsBody');
  const foot = document.getElementById('earningsFoot');
  const zero = { passes: 0, gross: 0, fee: 0, net: 0 };
  if (!body || !foot) return zero;

  if (!events.length) {
    body.innerHTML = '<tr><td colspan="5">No events yet.</td></tr>';
    foot.innerHTML = '';
    return zero;
  }

  const rows = events.map(e => {
    const paid = tickets.filter(t => String(t.event_id) === String(e.id) && PAID_STATUSES.includes(t.status));
    const gross = paid.reduce((sum, t) => sum + (Number(t.price ?? e.price ?? 0) || 0), 0);
    const fee = Math.round(gross * TAG_LINE_FEE);
    return { name: e.name || e.title || 'Untitled event', passes: paid.length, gross, fee, net: gross - fee };
  });
  const totals = rows.reduce((t, r) => ({
    passes: t.passes + r.passes,
    gross: t.gross + r.gross,
    fee: t.fee + r.fee,
    net: t.net + r.net
  }), zero);

  body.innerHTML = rows.map(r => `
    <tr>
      <td>${esc(r.name)}</td>
      <td>${r.passes}</td>
      <td>${naira(r.gross)}</td>
      <td>${naira(r.fee)}</td>
      <td>${naira(r.net)}</td>
    </tr>`).join('');
  foot.innerHTML = `
    <tr>
      <td>Total</td>
      <td>${totals.passes}</td>
      <td>${naira(totals.gross)}</td>
      <td>${naira(totals.fee)}</td>
      <td>${naira(totals.net)}</td>
    </tr>`;
  return totals;
}

function csvCell(value) {
  let s = value == null ? '' : String(value);
  // Stop spreadsheets from running a cell as a formula.
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return '"' + s.replace(/"/g, '""') + '"';
}

function exportAttendees(eventId, eventName) {
  const rows = dashboardTickets.filter(t => String(t.event_id) === String(eventId));
  if (!rows.length) {
    showToast('NO PASSES YET', 'There are no passes for this event to export.', 'ℹ️');
    return;
  }
  const header = ['Pass code', 'Pass type', 'Amount (NGN)', 'Status', 'Purchased', 'Checked in', 'Attendee name'];
  const lines = [header.map(csvCell).join(',')];
  rows.forEach(t => {
    lines.push([
      t.id,
      t.tier_name || 'Regular Pass',
      Number(t.price) || 0,
      t.status,
      t.created_at ? new Date(t.created_at).toLocaleString('en-NG') : '',
      t.verified_at ? new Date(t.verified_at).toLocaleString('en-NG') : '',
      t.user_name || '',
    ].map(csvCell).join(','));
  });
  const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const safeName = String(eventName || 'event').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'event';
  const link = document.createElement('a');
  link.href = url;
  link.download = safeName + '-attendees.csv';
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

if (window.TLMotion) TLMotion.holdToConfirm('button.tl-hold[data-withdraw-event]', function (el) { withdrawEvent(el.dataset.withdrawEvent, el); });
if (window.TLMotion) TLMotion.holdToConfirm('button.tl-hold[data-request-cancel]', function (el) { requestCancellation(el.dataset.requestCancel, el); });
document.getElementById('myEventsGrid').addEventListener('click', (event) => {
  const withdrawButton = event.target.closest('button[data-withdraw-event]');
  if (withdrawButton) {
    withdrawEvent(withdrawButton.dataset.withdrawEvent, withdrawButton);
    return;
  }
  const cancelButton = event.target.closest('button[data-request-cancel]');
  if (cancelButton) {
    requestCancellation(cancelButton.dataset.requestCancel, cancelButton);
    return;
  }
  const button = event.target.closest('button[data-export-event]');
  if (!button) return;
  exportAttendees(button.dataset.exportEvent, button.dataset.eventName);
});


// Nigerian banks with Paystack bank codes. The server verifies the account with Paystack, so a wrong code shows as an error.
const PAYOUT_BANKS = [
  ['Access Bank', '044'], ['Fidelity Bank', '070'], ['First Bank of Nigeria', '011'],
  ['Guaranty Trust Bank (GTBank)', '058'], ['Opay', '999992'], ['Kuda Bank', '50211'],
  ['Moniepoint', '50515'], ['Polaris Bank', '076'], ['Providus Bank', '101'],
  ['Stanbic IBTC Bank', '221'], ['Sterling Bank', '232'], ['UBA', '033'],
  ['Union Bank', '032'], ['Unity Bank', '215'], ['Wema Bank', '035'], ['Zenith Bank', '057']
];

async function loadPayoutSettings() {
  const bankSelect = document.getElementById('payoutBank');
  const status = document.getElementById('payoutStatus');
  const form = document.getElementById('payoutForm');
  if (!bankSelect || !status || !form) return;

  PAYOUT_BANKS.forEach(([name, code]) => {
    const opt = document.createElement('option');
    opt.value = code;
    opt.dataset.name = name;
    opt.textContent = name;
    bankSelect.appendChild(opt);
  });
  TagLinePicker.enhance(bankSelect);

  const { data: sessionData } = await supabaseClient.auth.getSession();
  const userId = sessionData?.session?.user?.id;
  if (!userId) {
    status.textContent = 'Sign in to set up your payout account.';
    form.style.display = 'none';
    return;
  }

  const { data: payout } = await supabaseClient
    .from('organizer_payouts')
    .select('bank_name, account_number, account_name')
    .eq('profile_id', userId)
    .maybeSingle();

  status.textContent = payout
    ? `Paid into ${payout.account_name} · ${payout.bank_name} ····${String(payout.account_number).slice(-4)}`
    : 'No payout account yet. Add one before your paid events can sell tickets.';
  setProfilePayout(payout?.bank_name);
  status.classList.toggle('is-active', !!payout);

  const checkBtn = document.getElementById('payoutCheckBtn');
  const checkBox = document.getElementById('payoutCheck');
  const saveBtn = document.getElementById('payoutSubmit');
  const accountInput = document.getElementById('payoutAccount');
  const accountHint = document.getElementById('payoutHint');
  const updateAccountHint = () => {
    const v = accountInput.value.trim();
    const isTen = /^\d{10}$/.test(v);
    if (!accountHint) return;
    accountHint.classList.toggle('ok', isTen);
    accountHint.classList.toggle('bad', v.length > 0 && !isTen);
    accountHint.textContent = isTen ? '✓ 10 digits' : (v.length ? `${v.replace(/\D/g, '').length} of 10 digits` : 'Enter your 10-digit account number');
  };
  accountInput.addEventListener('input', updateAccountHint);
  let checkedKey = '';

  const currentKey = () => `${bankSelect.value}|${accountInput.value.trim()}`;
  const resetCheck = () => {
    checkedKey = '';
    saveBtn.disabled = true;
    checkBox.hidden = true;
    checkBox.className = 'payout-check';
  };
  accountInput.addEventListener('input', resetCheck);

  async function callPayout(payload) {
    const { data: fresh } = await supabaseClient.auth.getSession();
    const resp = await fetch(`${SUPABASE_URL}/functions/v1/paystack-save-payout`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'apikey': SUPABASE_ANON_KEY,
        'Authorization': `Bearer ${fresh?.session?.access_token || SUPABASE_ANON_KEY}`
      },
      body: JSON.stringify(payload)
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) throw new Error(data.error || 'Could not check that account.');
    return data;
  }

  const pinInput = document.getElementById('payoutPin');
  const pinConfirmInput = document.getElementById('payoutPinConfirm');

  function payloadFromForm() {
    const selected = bankSelect.options[bankSelect.selectedIndex];
    return {
      bank_code: bankSelect.value,
      bank_name: selected?.dataset.name || selected?.textContent || '',
      account_number: accountInput.value.trim(),
      pin: pinInput.value,
      pin_confirm: pinConfirmInput.value
    };
  }

  function showCheck(ok, title, lines) {
    checkBox.className = ok ? 'payout-check' : 'payout-check err';
    checkBox.textContent = '';
    const head = document.createElement('b');
    head.textContent = title;
    checkBox.appendChild(head);
    lines.forEach((line) => {
      const small = document.createElement('small');
      small.textContent = line;
      checkBox.appendChild(small);
    });
    checkBox.hidden = false;
  }

  checkBtn.addEventListener('click', async () => {
    if (!bankSelect.value) {
      showToast('PAYOUT ERROR', 'Choose your bank first.', '⚠️');
      return;
    }
    if (!/^\d{10}$/.test(accountInput.value.trim())) {
      showToast('PAYOUT ERROR', 'Account number must be 10 digits.', '⚠️');
      return;
    }
    const checkBusy = TLMotion.busy(checkBtn, 'Checking…');
    try {
      const data = await callPayout({ ...payloadFromForm(), check_only: true });
      checkedKey = currentKey();
      showCheck(true, '✓ Account name checked', [
        `Account name at the bank: ${data.account_name}`,
        'Matches your CAC name: yes'
      ]);
      saveBtn.disabled = false;
    } catch (err) {
      checkedKey = '';
      saveBtn.disabled = true;
      showCheck(false, 'Account not checked', [err.message]);
    } finally {
      checkBusy.fail();
    }
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!bankSelect.value) {
      showToast('PAYOUT ERROR', 'Choose your bank first.', '⚠️');
      return;
    }
    if (checkedKey !== currentKey()) {
      showToast('PAYOUT ERROR', 'Check the account before saving.', '⚠️');
      return;
    }
    if (!/^\d{4}$/.test(pinInput.value)) {
      showToast('PAYOUT ERROR', 'Your PIN must be 4 digits.', '⚠️');
      return;
    }
    if (pinInput.value !== pinConfirmInput.value) {
      showToast('PAYOUT ERROR', 'The PINs do not match.', '⚠️');
      return;
    }
    const payload = payloadFromForm();
    // The label goes back to normal, and the button stays off until the account is checked again.
    const saveBusy = TLMotion.busy(saveBtn, 'Saving…', () => checkedKey === '');
    let saved = false;
    try {
      const data = await callPayout(payload);
      saved = true;
      status.textContent = `Paid into ${data.account_name} · ${payload.bank_name} ····${payload.account_number.slice(-4)}`;
      status.classList.add('is-active');
      setProfilePayout(payload.bank_name);
      accountInput.value = '';
      pinInput.value = '';
      pinConfirmInput.value = '';
      resetCheck();
      showToast('PAYOUT SAVED', `Account verified: ${data.account_name}`, '✅');
    } catch (err) {
      showToast('PAYOUT ERROR', err.message, '⚠️');
    } finally {
      if (saved) saveBusy.success('✓ Saved'); else saveBusy.fail();
      saveBtn.disabled = checkedKey === '';
    }
  });
}

loadOrganizerProfileCard();
loadDashboard();
loadPayoutSettings();

// Back from the free-event listing payment. The event is created once Paystack confirms it.
if (new URLSearchParams(location.search).get('listing') === 'paid') {
  showToast('PAYMENT RECEIVED', 'Your free event is with the admin for review. It will show in your list shortly.', '✅');
  history.replaceState(null, '', location.pathname);
}

