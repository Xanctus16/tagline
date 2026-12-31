// Event page: one event, its passes, checkout, waitlist, voting link and sharing.
const SUPABASE_URL = 'https://ylbqwgigsvdrglgjcpyu.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InlsYnF3Z2lnc3ZkcmdsZ2pjcHl1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTI2NDQ1OTUsImV4cCI6MjEwODIyMDU5NX0.VjhL9UjElDZTdyjM3tX7qnk-8U_Qgrehq6yxkeVLELw';

const supabaseClient = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
const state = { event: null, tiers: [], rows: [], selectedKey: null, soldCounts: new Map(), earlyBirds: new Map(), appliedPromo: null, busy: false };
const $ = (id) => document.getElementById(id);

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
}
function money(n) { return Number(n) === 0 ? 'Free' : '₦' + Number(n).toLocaleString('en-NG'); }
function isDateOnlyString(d) { return /^\d{4}-\d{2}-\d{2}$/.test(String(d ?? '').trim()); }
function parseDateSafe(d) {
  if (!d) return null;
  const str = String(d).trim();
  if (isDateOnlyString(str)) return new Date(`${str}T12:00:00`);
  const dt = new Date(str);
  return Number.isNaN(dt.getTime()) ? null : dt;
}
function getEventTitle(e) { return e?.title || e?.name || 'Untitled Event'; }
function getEventDescription(e) { return e?.description ?? e?.desc ?? 'Discover this event.'; }
function getEventCampus(e) { return e?.campus_name || e?.campus || 'Campus TBA'; }
function getEventOrganizer(e) { return e?.organizer_name || e?.organizer || 'Campus Host'; }
function getEventCategory(e) { return e?.category || 'Uncategorized'; }
function getEventDateValue(e) { return e?.starts_at || e?.date || ''; }
function getEventPrice(e) { const p = Number(e?.ticket_price_ngn ?? e?.price ?? 0); return Number.isFinite(p) && p >= 0 ? p : 0; }
function getEventReferenceEndMs(str) {
  if (!str) return null;
  const s = String(str).trim();
  if (isDateOnlyString(s)) {
    const [y, m, day] = s.split('-').map(Number);
    return new Date(y, m - 1, day, 23, 59, 59, 999).getTime();
  }
  const dt = new Date(s);
  return Number.isNaN(dt.getTime()) ? null : dt.getTime();
}
function isPastEvent(str) {
  const end = getEventReferenceEndMs(str);
  return end !== null && Date.now() > end;
}
function niceDate(d) {
  const dt = parseDateSafe(d);
  return dt ? dt.toLocaleDateString('en-NG', { day: 'numeric', month: 'short', year: 'numeric' }) : 'Date TBA';
}
function eventPageUrl(id) { return new URL('event.html?id=' + encodeURIComponent(id), window.location.href).href; }
function toast(badge, title, icon) {
  if (window.showToast) window.showToast(badge, title, icon);
  else showMsg(title);
}
function showMsg(text) {
  const el = $('eventMsg');
  el.textContent = text || '';
  el.hidden = !text;
}

// Tiers as the server stores them. No tier list means one Regular Pass at the event's base price.
function getNormalizedTiers(e) {
  const fallback = getEventPrice(e);
  const raw = Array.isArray(e?.tiers) && e.tiers.length ? e.tiers : null;
  if (!raw) return [{ name: 'Regular Pass', price: fallback, limit: null, table_size: null }];
  return raw.map((t, idx) => {
    const p = Number(t?.price);
    const lim = t?.limit == null ? null : Number(t.limit);
    const size = Number(t?.table_size);
    return {
      name: String(t?.name ?? '').trim() || `Tier ${idx + 1}`,
      price: Number.isFinite(p) && p >= 0 ? p : fallback,
      limit: Number.isFinite(lim) && lim >= 0 ? lim : null,
      table_size: Number.isInteger(size) && size >= 2 ? size : null,
    };
  });
}

async function loadSoldCounts() {
  state.soldCounts = new Map();
  try {
    const { data, error } = await supabaseClient.rpc('tier_sold_counts');
    if (!error && Array.isArray(data)) data.forEach(r => state.soldCounts.set(`${r.ev_id}|${r.tier}`, Number(r.sold_count) || 0));
  } catch (_err) { /* sold-out labels are optional; the server still stops sales */ }
}
async function loadEarlyBirds() {
  state.earlyBirds = new Map();
  try {
    const { data, error } = await supabaseClient.rpc('early_bird_status');
    if (!error && Array.isArray(data)) data.forEach(r => state.earlyBirds.set(String(r.ev_id), r));
  } catch (_err) { /* no early bird rows */ }
}
function isTierSoldOut(t) {
  if (!t || t.limit == null) return false;
  return (state.soldCounts.get(`${state.event.id}|${t.name}`) || 0) >= t.limit;
}
function earlyFor(t) {
  const eb = state.earlyBirds.get(String(state.event.id));
  return eb && !t.table_size && eb.tier === t.name && Number(eb.price) < t.price ? eb : null;
}
function earlyNote(eb) {
  const parts = [];
  if (eb.max_passes) parts.push(`${Math.max(0, eb.max_passes - eb.used)} of ${eb.max_passes} left`);
  if (eb.ends_at) parts.push(`ends ${new Date(eb.ends_at).toLocaleDateString('en-NG', { day: 'numeric', month: 'short', timeZone: 'Africa/Lagos' })}`);
  return parts.join(' · ');
}

// Early bird comes before its regular pass. When it sells out it stays visible but cannot be picked.
function buildRows() {
  const rows = [];
  state.tiers.forEach((t, idx) => {
    const eb = earlyFor(t);
    if (eb && eb.open) {
      rows.push({ key: `eb${idx}`, kind: 'early', name: 'Early Bird', note: earlyNote(eb), price: Number(eb.price), strike: t.price, soldOut: false, tier: t });
    } else if (eb && eb.max_passes != null && Number(eb.used) >= eb.max_passes) {
      rows.push({ key: `eb${idx}`, kind: 'early', name: 'Early Bird', note: 'Sold out', price: Number(eb.price), strike: t.price, soldOut: true, unpickable: true, tier: t });
    }
    const soldOut = isTierSoldOut(t);
    rows.push({
      key: `t${idx}`,
      kind: t.table_size ? 'table' : 'regular',
      name: t.name,
      note: t.table_size ? `Table of ${t.table_size} · ${money(Math.floor(t.price / t.table_size))} each` : (soldOut ? 'Sold out' : 'Available'),
      price: t.price,
      strike: null,
      soldOut,
      tier: t,
    });
  });
  return rows;
}

function renderPasses() {
  const list = $('passList');
  list.innerHTML = state.rows.map(r => {
    const selected = r.key === state.selectedKey;
    const cls = ['ev-pass', selected ? 'is-selected' : '', r.unpickable ? 'is-disabled' : ''].filter(Boolean).join(' ');
    const selBadge = selected ? '<span class="ev-badge">SELECTED</span>' : '';
    let title;
    if (r.kind === 'early') title = `<b>Early Bird</b>${r.unpickable ? ' <span class="ev-badge ev-badge-line">Sold out</span>' : selBadge}`;
    else title = `<b>${esc(r.name)}</b>${r.soldOut && !r.unpickable ? ' <span class="ev-badge ev-badge-line">Sold out</span>' : selBadge}`;
    const sub = `<div class="ev-pass-sub">${esc(r.note)}</div>`;
    let right;
    if (r.soldOut && !r.unpickable) right = `<button type="button" class="ev-waitlist" data-waitlist="${esc(r.key)}">Join waitlist</button>`;
    else if (r.unpickable) right = `<div class="ev-pass-price"><s>${money(r.strike)}</s>${money(r.price)}</div>`;
    else right = `<div class="ev-pass-price">${r.strike ? `<s>${money(r.strike)}</s>` : ''}${money(r.price)}</div>`;
    return `<div class="${cls}" data-key="${esc(r.key)}" role="button" tabindex="0" aria-pressed="${selected}">
      <div class="ev-pass-main">${title}${sub}</div>
      ${right}
    </div>`;
  }).join('');
}

function pickRow(key) {
  const r = state.rows.find(x => x.key === key);
  if (!r || r.unpickable) return;
  state.selectedKey = key;
  $('tableBox').hidden = true;
  if (r.kind === 'early') state.appliedPromo = null; // promo codes do not stack with early bird
  renderPasses();
  renderPay();
}

function renderPay() {
  const btn = $('payBtn');
  const r = state.rows.find(x => x.key === state.selectedKey);
  btn.disabled = false;
  if (isPastEvent(getEventDateValue(state.event))) { btn.disabled = true; btn.textContent = 'Event has ended'; btn.dataset.action = ''; return; }
  if (!r) { btn.disabled = true; btn.textContent = 'Sold out'; btn.dataset.action = ''; return; }
  if (r.soldOut) { btn.dataset.action = 'waitlist'; btn.textContent = 'Join waitlist'; return; }
  if (r.kind === 'table') { btn.dataset.action = 'table'; btn.textContent = 'Book this table'; return; }
  btn.dataset.action = 'pay';
  const final = state.appliedPromo && r.kind === 'regular' ? state.appliedPromo.final : r.price;
  btn.textContent = final > 0 ? `Pay ${money(final)}` : 'Claim free pass';
}

async function applyPromo() {
  const input = $('promoInput');
  const out = $('promoResult');
  const code = input.value.trim();
  const r = state.rows.find(x => x.key === state.selectedKey);
  if (!code) { out.textContent = 'Enter a code first.'; return; }
  if (!r || r.kind !== 'regular') { out.textContent = 'Pick a regular pass to use a code.'; return; }
  const { data, error } = await supabaseClient.rpc('check_promo_code', { p_event_id: state.event.id, p_code: code, p_price_naira: r.price });
  if (error || !data) { out.textContent = 'Could not check the code. Try again.'; state.appliedPromo = null; renderPay(); return; }
  if (!data.valid) { out.textContent = data.reason || 'This code is not valid.'; state.appliedPromo = null; renderPay(); return; }
  state.appliedPromo = { code: data.code || code, final: Math.round(Number(data.final_price) || 0) };
  out.textContent = `Code applied: ${money(state.appliedPromo.final)} after ${money(Math.round(Number(data.discount) || 0))} off.`;
  renderPay();
}

async function onPay() {
  if (state.busy) return;
  const action = $('payBtn').dataset.action;
  const r = state.rows.find(x => x.key === state.selectedKey);
  if (!r || !action) return;
  const { data: sessionData } = await supabaseClient.auth.getSession();
  const session = sessionData?.session;
  if (!session) { window.location.href = 'login.html'; return; }
  if (action === 'table') { showTableBox(r); return; }

  state.busy = true;
  const btn = $('payBtn');
  btn.disabled = true;
  try {
    if (action === 'waitlist') {
      const { data, error } = await supabaseClient.rpc('join_waitlist', { p_event_id: state.event.id, p_tier_name: r.tier.name });
      if (error || !data || !data.ok) toast('WAITLIST', (data && data.error) || 'Could not join the waitlist. Please try again.', '⚠️');
      else toast('ON THE WAITLIST', `We will tell you in your bell if a ${r.tier.name} pass is released.`, '✅');
      state.busy = false;
      renderPay();
      return;
    }
    if (r.price > 0) {
      const resp = await fetch(`${SUPABASE_URL}/functions/v1/paystack-initialize`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({
          event_id: state.event.id,
          tier_name: r.tier.name,
          early_bird_price: r.kind === 'early' ? true : undefined,
          promo_code: state.appliedPromo && r.kind === 'regular' ? state.appliedPromo.code : undefined,
        }),
      });
      const payData = await resp.json().catch(() => ({}));
      if (!resp.ok || !payData.authorization_url) throw new Error(payData.error || 'Could not start payment.');
      window.location.href = payData.authorization_url;
      return;
    }
    const { data: claim, error: claimErr } = await supabaseClient.rpc('claim_free_pass', { p_event_id: state.event.id, p_tier_name: r.tier.name });
    if (claimErr || !claim?.ok) throw new Error(claim?.error || claimErr?.message || 'Could not issue this pass.');
    supabaseClient.functions.invoke('send-ticket-email', { body: { ticket_id: claim.ticket_id } }).catch(() => {});
    toast('PASS RESERVED', `Pass generated for ${r.tier.name}! Ref: ${claim.ticket_id}`, '🎟️');
    btn.textContent = 'Pass reserved';
  } catch (err) {
    toast('PAYMENT ERROR', err.message || 'Could not start payment.', '⚠️');
    state.busy = false;
    renderPay();
    return;
  }
  state.busy = false;
}

// Table booking, inline: person 1 is the signed-in buyer; each other seat is a Tag Line email or nickname.
function showTableBox(r) {
  const seats = r.tier.table_size;
  const share = Math.floor(r.price / seats);
  const leaderShare = r.price - share * (seats - 1);
  $('tableHead').textContent = `Book ${r.tier.name}`;
  $('tableNote').innerHTML = `You are person 1 and pay your share too. Each person pays <strong>${esc(money(share))}</strong>${leaderShare === share ? '' : `. You cover <strong>${esc(money(leaderShare))}</strong>, which includes the remainder`}. Seats are held for 24 hours until each person pays.`;
  $('tableNames').innerHTML = Array.from({ length: seats - 1 }, (_v, i) => `
    <label class="table-name-row"><span>Person ${i + 2}</span>
      <input type="text" name="member" required autocomplete="off" placeholder="Tag Line email or nickname"></label>`).join('');
  $('tableBox').dataset.tier = r.tier.name;
  $('tableBox').hidden = false;
  $('tableBox').scrollIntoView({ behavior: 'smooth', block: 'center' });
}

async function submitTable(evt) {
  evt.preventDefault();
  if (state.busy) return;
  const { data: sessionData } = await supabaseClient.auth.getSession();
  const user = sessionData?.session?.user;
  if (!user) { window.location.href = 'login.html'; return; }
  const myEmail = String(user.email || '').trim();
  if (!myEmail) { toast('TABLE ERROR', 'Your account has no email address.', '⚠️'); return; }
  const names = Array.from(evt.target.querySelectorAll('input[name="member"]')).map(i => i.value.trim()).filter(Boolean);
  const btn = $('tableSubmit');
  state.busy = true;
  btn.disabled = true;
  btn.textContent = 'Reserving table…';
  const { data, error } = await supabaseClient.rpc('create_ticket_table', {
    p_event: state.event.id,
    p_tier: $('tableBox').dataset.tier,
    p_identifiers: [myEmail, ...names],
  });
  if (error) {
    state.busy = false;
    btn.disabled = false;
    btn.textContent = 'Reserve table';
    toast('TABLE ERROR', error.message || 'Could not reserve this table.', '⚠️');
    return;
  }
  toast('TABLE RESERVED', `Seats are held for 24 hours. Each person pays their share ₦${Number(data?.share_naira ?? 0).toLocaleString('en-NG')} from their tickets page.`, '✅');
  setTimeout(() => { window.location.href = 'ticket.html'; }, 1800);
}

// Calendar: same rules as the Discover popup. Dates only means all day; a time means three hours.
function calendarTimes(e) {
  const raw = String(getEventDateValue(e) || '').trim();
  if (!raw) return null;
  if (isDateOnlyString(raw)) {
    const ymd = raw.replace(/-/g, '');
    const next = new Date(Date.UTC(Number(ymd.slice(0, 4)), Number(ymd.slice(4, 6)) - 1, Number(ymd.slice(6, 8)) + 1));
    return { allDay: true, start: ymd, end: next.toISOString().slice(0, 10).replace(/-/g, '') };
  }
  const start = parseDateSafe(raw);
  if (!start) return null;
  const fmt = (d) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  return { allDay: false, start: fmt(start), end: fmt(new Date(start.getTime() + 3 * 3600e3)) };
}
function calendarDetails(e) { return `${getEventDescription(e)}\n${eventPageUrl(e.id)}`; }
function googleCalendarUrl(e) {
  const t = calendarTimes(e);
  if (!t) return '';
  const params = new URLSearchParams({
    action: 'TEMPLATE', text: getEventTitle(e), dates: `${t.start}/${t.end}`,
    details: calendarDetails(e), location: [e.venue, getEventCampus(e)].filter(Boolean).join(', '),
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}
function icsEscape(v) { return String(v || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n'); }
function buildEventIcs(e) {
  const t = calendarTimes(e);
  if (!t) return null;
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Tag Line//Events//EN', 'CALSCALE:GREGORIAN', 'BEGIN:VEVENT',
    `UID:${e.id}@taglinee.netlify.app`, `DTSTAMP:${stamp}`,
    t.allDay ? `DTSTART;VALUE=DATE:${t.start}` : `DTSTART:${t.start}`,
    t.allDay ? `DTEND;VALUE=DATE:${t.end}` : `DTEND:${t.end}`,
    `SUMMARY:${icsEscape(getEventTitle(e))}`,
    `LOCATION:${icsEscape([e.venue, getEventCampus(e)].filter(Boolean).join(', '))}`,
    `DESCRIPTION:${icsEscape(calendarDetails(e))}`,
    `URL:${eventPageUrl(e.id)}`, 'END:VEVENT', 'END:VCALENDAR',
  ];
  const fold = (line) => { const parts = []; let rest = line; while (rest.length > 75) { parts.push(rest.slice(0, 75)); rest = ' ' + rest.slice(75); } parts.push(rest); return parts.join('\r\n'); };
  return lines.map(fold).join('\r\n');
}
function downloadIcs() {
  const ics = buildEventIcs(state.event);
  if (!ics) { toast('CALENDAR', 'This event does not have a date to add.', '⚠️'); return; }
  const safeName = (getEventTitle(state.event).replace(/[^A-Za-z0-9 _-]+/g, '').trim() || 'event').slice(0, 60);
  const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = `${safeName}.ics`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

function renderEvent() {
  const e = state.event;
  const title = getEventTitle(e);
  const category = getEventCategory(e);
  // Dynamic size: a long category steps down so it still fits the box.
  const size = category.length <= 14 ? 22 : category.length <= 22 ? 18 : 15;
  $('eventTitle').textContent = title;
  $('eventCategory').textContent = category;
  $('eventCategory').style.fontSize = size + 'px';
  $('infoVenue').textContent = e.venue || 'Venue TBA';
  $('infoLocation').textContent = getEventCampus(e);
  $('infoDate').textContent = niceDate(getEventDateValue(e));
  $('infoOrganizer').textContent = getEventOrganizer(e);
  document.title = `${title} · Tag Line`;

  const ended = isPastEvent(getEventDateValue(e));
  $('shareWhatsApp').href = `https://wa.me/?text=${encodeURIComponent(`${title} ${eventPageUrl(e.id)}`)}`;
  const cal = calendarTimes(e);
  $('calendarToggle').hidden = !cal;
  $('calendarGoogle').href = cal ? googleCalendarUrl(e) : '#';
  $('calendarIcs').hidden = !cal;

  const voteBar = $('voteBar');
  const canVote = !ended && category === 'Pageantry & Award Night' && e.voting_enabled === true;
  voteBar.hidden = !canVote;
  $('voteLink').href = `voting.html?event=${encodeURIComponent(e.id)}`;

  state.tiers = getNormalizedTiers(e);
  state.rows = buildRows();
  state.selectedKey = (state.rows.find(r => !r.soldOut) || state.rows.find(r => !r.unpickable) || {}).key || null;
  renderPasses();
  renderPay();
  // The promo box shows only when the organizer has an active code for this event.
  $('promoBox').hidden = true;
  if (!ended && state.rows.some(r => r.kind === 'regular' && r.price > 0)) {
    supabaseClient.rpc('event_has_promo', { p_event_id: state.event.id })
      .then(({ data, error }) => { if (!error && data === true) $('promoBox').hidden = false; })
      .catch(() => {});
  }
}

async function init() {
  // Back returns to the page the person came from when it is on this site; otherwise it goes to Discover.
  // Going back out of the site would land on another app or a blank page.
  $('backBtn').addEventListener('click', () => {
    let sameSite = false;
    try { sameSite = !!document.referrer && new URL(document.referrer).origin === window.location.origin; } catch (_e) { sameSite = false; }
    if (sameSite && history.length > 1) history.back(); else window.location.href = 'index.html';
  });

  // Notifications: this session's pop-ups (tagline-toast.js), newest first. Tapping one marks it read.
  function renderBell() {
    var list = [];
    try { list = typeof window.tlToastLog === 'function' ? window.tlToastLog() : []; } catch (_e) { list = []; }
    list = list.slice().reverse();
    $('bellDot').hidden = !list.some(function (n) { return !n.read_at; });
    var box = $('bellList');
    box.innerHTML = '';
    if (!list.length) {
      var empty = document.createElement('p');
      empty.className = 'ev-bell-empty';
      empty.textContent = 'You are all caught up.';
      box.appendChild(empty);
      return;
    }
    list.forEach(function (n) {
      var row = document.createElement('button');
      row.type = 'button';
      row.className = 'ev-bell-item' + (n.read_at ? '' : ' unread');
      var t = document.createElement('b'); t.textContent = n.title;
      var body = document.createElement('span'); body.textContent = n.body;
      var when = document.createElement('small');
      when.textContent = new Date(n.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      row.append(t, body, when);
      row.addEventListener('click', function () {
        if (window.tlToastMarkRead) window.tlToastMarkRead(n.id);
        renderBell();
      });
      box.appendChild(row);
    });
  }
  $('bellBtn').addEventListener('click', function () {
    var panel = $('bellPanel');
    panel.hidden = !panel.hidden;
    $('bellBtn').setAttribute('aria-expanded', String(!panel.hidden));
    if (!panel.hidden) renderBell();
  });
  $('bellClear').addEventListener('click', function () {
    if (window.tlToastMarkRead) window.tlToastMarkRead();
    renderBell();
  });
  window.addEventListener('tl:toast', renderBell);
  renderBell();
  $('passList').addEventListener('click', (ev) => {
    const wl = ev.target.closest('button[data-waitlist]');
    if (wl) { pickRow(wl.dataset.waitlist); onPay(); return; }
    const row = ev.target.closest('.ev-pass[data-key]');
    if (row) pickRow(row.dataset.key);
  });
  $('payBtn').addEventListener('click', onPay);
  $('tableBox').addEventListener('submit', submitTable);
  $('promoApply').addEventListener('click', applyPromo);
  $('calendarToggle').addEventListener('click', () => {
    const menu = $('calendarMenu');
    menu.hidden = !menu.hidden;
    $('calendarToggle').setAttribute('aria-expanded', String(!menu.hidden));
  });
  $('calendarIcs').addEventListener('click', downloadIcs);
  $('copyLink').addEventListener('click', async () => {
    if (!state.event) return;
    const url = eventPageUrl(state.event.id);
    try { await navigator.clipboard.writeText(url); toast('LINK COPIED', 'Share it with your group.', '🔗'); }
    catch (_err) { window.prompt('Copy this link:', url); }
  });

  const id = new URLSearchParams(window.location.search).get('id') || '';
  if (!id) { showMsg('This event link is missing its event.'); $('payBtn').disabled = true; return; }
  const { data: e, error } = await supabaseClient.from('events').select('*').eq('id', id).eq('status', 'approved').maybeSingle();
  if (error || !e) { showMsg('This event is not available.'); $('payBtn').disabled = true; return; }
  state.event = e;
  await Promise.all([loadSoldCounts(), loadEarlyBirds()]);
  renderEvent();
}
init();
