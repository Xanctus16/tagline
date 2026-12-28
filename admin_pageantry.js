/* ==========================================================================
   Tag Line — Pageantry overview (admin only)
   Real access control is in Supabase (RLS: admins can read all awards,
   contestants, votes and events). This page is a convenience on top of that.
   ========================================================================== */
const SUPABASE_URL = 'https://ylbqwgigsvdrglgjcpyu.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InlsYnF3Z2lnc3ZkcmdsZ2pjcHl1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTI2NDQ1OTUsImV4cCI6MjEwODIyMDU5NX0.VjhL9UjElDZTdyjM3tX7qnk-8U_Qgrehq6yxkeVLELw';
const supabaseClient = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { storage: window.sessionStorage } });

const PAGEANTRY_CATEGORIES = ['Pageantry & Award Night', 'Pageantry & Festival'];

const state = { events: [], awards: [], contestants: [], votes: [], filter: '', loaded: false };

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
}

function naira(n) {
  return '₦' + (Number(n) || 0).toLocaleString('en-NG');
}

function setStatus(text, isError = false) {
  const el = document.getElementById('apStatus');
  el.textContent = text;
  el.classList.toggle('err', isError);
  el.hidden = !text;
}

// A pageant moves to the payout ledger 5 days after its event date.
const ARCHIVE_AFTER_MS = 5 * 24 * 60 * 60 * 1000;
function isEnded(e) {
  const t = Date.parse(e.date);
  return !isNaN(t) && Date.now() >= t + ARCHIVE_AFTER_MS;
}

function totalsFor(filterFn) {
  // votes: every vote row counts towards the vote total; only paid rows count as income
  let votes = 0, income = 0;
  for (const v of state.votes) {
    if (!filterFn(v)) continue;
    votes += Number(v.votes_count) || 0;
    if (v.status === 'paid') income += Number(v.amount_ngn) || 0;
  }
  return { votes, income };
}

async function load() {
  const { data: { user } } = await supabaseClient.auth.getUser();
  if (!user) { window.location.href = 'login.html'; return; }

  const { data: profile } = await supabaseClient
    .from('profiles').select('id, is_admin').eq('id', user.id).maybeSingle();
  if (profile?.is_admin !== true) {
    setStatus('This page is for Tag Line admins only.', true);
    return;
  }

  if (!state.loaded) setStatus('Loading…');
  const [ev, aw, ct, vt] = await Promise.all([
    supabaseClient.from('events')
      .select('id, name, organizer, campus_name, date, status, category, voting_enabled, cancelled_at')
      .in('category', PAGEANTRY_CATEGORIES).eq('voting_enabled', true)
      .order('date', { ascending: false, nullsFirst: false }),
    supabaseClient.from('awards').select('id, event_id, name, campus, price_ngn'),
    supabaseClient.from('contestants').select('id, event_id, award_id, name'),
    supabaseClient.from('votes').select('contestant_id, award_id, event_id, votes_count, amount_ngn, status'),
  ]);
  const err = ev.error || aw.error || ct.error || vt.error;
  if (err) { setStatus('Could not load pageantry data: ' + err.message, true); return; }

  state.events = ev.data || [];
  state.awards = aw.data || [];
  state.contestants = ct.data || [];
  state.votes = vt.data || [];

  state.loaded = true;
  setStatus('');
  document.getElementById('apContent').hidden = false;
  buildFilter();
  render();
  stampUpdated();
}

function stampUpdated() {
  const t = new Date().toLocaleTimeString('en-NG', { hour: '2-digit', minute: '2-digit' });
  document.getElementById('apUpdated').textContent = 'Last updated ' + t;
}

// Refresh by hand or every 30 seconds. Failed refreshes keep the last good numbers on screen.
async function refreshNow() {
  const btn = document.getElementById('apRefresh');
  const busy = TLMotion.busy(btn, 'Refreshing…');
  try {
    await load();
    busy.success('✓ Updated');
  } catch (err) {
    busy.fail();
    setStatus('Refresh failed: ' + (err?.message || err), true);
  }
}

function buildFilter() {
  const sel = document.getElementById('apFilter');
  const current = state.events.filter(e => !isEnded(e));
  const ended = state.events.filter(isEnded);
  const opt = e => `<option value="${esc(e.id)}">${esc(e.name)}</option>`;
  sel.innerHTML = '<option value="">All events</option>'
    + (current.length ? `<optgroup label="Current &amp; upcoming">${current.map(opt).join('')}</optgroup>` : '')
    + (ended.length ? `<optgroup label="Payout ledger (5+ days past)">${ended.map(opt).join('')}</optgroup>` : '');
  sel.value = state.filter;
}

function render() {
  const scopeEvents = state.filter ? state.events.filter(e => e.id === state.filter) : state.events;
  const scopeIds = new Set(scopeEvents.map(e => e.id));
  // Totals include every pageant. The list shows current and upcoming pageants; ended ones go to the ledger.
  const listEvents = scopeEvents.filter(e => !isEnded(e));
  const ledgerEvents = scopeEvents.filter(isEnded);

  const totals = totalsFor(v => scopeIds.has(v.event_id));
  document.getElementById('apVotes').textContent = totals.votes.toLocaleString('en-NG');
  document.getElementById('apIncome').textContent = naira(totals.income);
  document.getElementById('apEvents').textContent = scopeEvents.length;
  document.getElementById('apAwards').textContent = state.awards.filter(a => scopeIds.has(a.event_id)).length;

  const list = document.getElementById('apEventsList');
  if (!listEvents.length) {
    list.innerHTML = scopeEvents.length
      ? '<div class="ap-denied">No current or upcoming pageants. Ended pageants are in the payout ledger.</div>'
      : '<div class="ap-denied">No pageantry events with voting yet.</div>';
  } else {
    list.innerHTML = listEvents.map(renderEvent).join('');
  }

  renderLedger(ledgerEvents);
}

function renderEvent(e) {
  const awards = state.awards.filter(a => a.event_id === e.id);
  const cancelled = e.cancelled_at ? ' · cancelled' : '';
  const awardHtml = awards.length ? awards.map(a => {
    const contestants = state.contestants.filter(c => c.award_id === a.id);
    const t = totalsFor(v => v.award_id === a.id);
    const price = a.price_ngn ? `₦${Number(a.price_ngn).toLocaleString('en-NG')} per vote` : 'Free voting';
    const rows = contestants.length ? contestants.map(c => {
      const ct = totalsFor(v => v.contestant_id === c.id);
      return `<div class="ap-row"><span>${esc(c.name)}</span><span class="ap-money">${ct.votes} votes · ${naira(ct.income)}</span></div>`;
    }).join('') : '<div class="ap-row"><span>No contestants yet</span></div>';
    return `<div class="ap-award">
      <div class="ap-award-top"><div>${esc(a.name)} <span>${esc(a.campus || '')}${a.campus ? ' · ' : ''}${price}</span></div>
      <div>${t.votes} votes · ${naira(t.income)}</div></div>
      ${rows}
    </div>`;
  }).join('') : '<div class="ap-sub">No awards yet</div>';

  return `<div class="ap-event">
    <div class="ap-event-name">${esc(e.name)}</div>
    <div class="ap-sub">${esc(e.organizer || 'Unknown organizer')} · ${esc(e.campus_name || '')} · ${esc(e.status)}${cancelled}</div>
    ${awardHtml}
  </div>`;
}

function ledgerRows(ledgerEvents) {
  // one row per ended pageant: organizer, paid income owed
  const byEvent = new Map();
  for (const e of ledgerEvents) {
    byEvent.set(e.id, { event: e.name, organizer: e.organizer || '', income: 0 });
  }
  for (const v of state.votes) {
    if (v.status !== 'paid' || !byEvent.has(v.event_id)) continue;
    byEvent.get(v.event_id).income += Number(v.amount_ngn) || 0;
  }
  return [...byEvent.values()];
}

function renderLedger(ledgerEvents) {
  const rows = ledgerRows(ledgerEvents);
  const total = rows.reduce((sum, r) => sum + r.income, 0);
  const tbody = document.getElementById('apLedger');
  tbody.innerHTML = rows.length
    ? rows.map(r => `<tr><td>${esc(r.organizer)}<br><span class="ap-sub">${esc(r.event)}</span></td><td>${naira(r.income)}</td></tr>`).join('')
      + `<tr><td><strong>Ledger total</strong></td><td>${naira(total)}</td></tr>`
    : '<tr><td>No pageants in the ledger yet</td><td></td></tr>';
}

function exportCsv() {
  const scopeEvents = state.filter ? state.events.filter(e => e.id === state.filter) : state.events;
  const rows = [['Organizer', 'Event', 'Income owed (NGN)']];
  for (const r of ledgerRows(scopeEvents.filter(isEnded))) rows.push([r.organizer, r.event, String(r.income)]);
  const csv = rows.map(cols => cols.map(c => '"' + String(c).replace(/"/g, '""') + '"').join(',')).join('\r\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'pageantry-payouts.csv';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

document.getElementById('apFilter').addEventListener('change', e => {
  state.filter = e.target.value;
  render();
});
document.getElementById('apExport').addEventListener('click', exportCsv);

document.getElementById('apRefresh').addEventListener('click', refreshNow);

load().catch(err => setStatus('Something went wrong: ' + (err?.message || err), true));
setInterval(() => { if (!document.hidden && state.loaded) load().catch(() => {}); }, 30000);
