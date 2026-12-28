/* Vibes page: live approved events for attendees, with Radar / Crew / Splits. */
const SUPABASE_URL = 'https://ylbqwgigsvdrglgjcpyu.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InlsYnF3Z2lnc3ZkcmdsZ2pjcHl1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTI2NDQ1OTUsImV4cCI6MjEwODIyMDU5NX0.VjhL9UjElDZTdyjM3tX7qnk-8U_Qgrehq6yxkeVLELw';
const supabaseClient = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { storage: window.sessionStorage } });
const PAGE_TITLE_CAMPUS = 'All campuses';

// Same campus list as the Discover filter, so the cycle is complete even when a campus has no events yet.
const VB_CAMPUSES = [
  'SDU, Ozoro', 'SDU, Orerokpe', 'SDU, Oleh', 'DELSU, Abraka',
  'DOU, Asaba', 'FUPRE, Warri', 'UNIDEL, Agbor', 'Other / off-campus'
];

const vbState = {
  events: [],
  chip: 'tonight',
  campus: 'all',
  campuses: VB_CAMPUSES,
  panel: 'radar',
};

function vbEsc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function vbIsGuest() {
  try { return !sessionStorage.getItem('cv_user'); } catch (_e) { return false; }
}

function vbDate(e) {
  const v = String(e?.starts_at || e?.date || '').trim();
  if (!v) return null;
  // Date-only values are treated as midday so they don't slip a day across timezones.
  const d = /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(v + 'T12:00:00') : new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

function vbPrice(e) {
  const n = Number(e?.ticket_price_ngn ?? e?.price ?? 0);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

function vbCampus(e) {
  return e?.campus_name || e?.campus || 'Campus TBA';
}

function vbSameDay(a, b) {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

// Matches the chip the user picked, for events in the selected campus.
function vbFiltered() {
  const now = new Date();
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const weekEnd = new Date(startToday.getTime() + 7 * 86400000);

  return vbState.events.filter((e) => {
    if (vbState.campus !== 'all' && vbCampus(e) !== vbState.campus) return false;
    const d = vbDate(e);
    if (!d || d < startToday) return false;
    if (vbState.chip === 'tonight') return vbSameDay(d, now);
    if (vbState.chip === 'weekend') {
      const day = d.getDay();
      return d < weekEnd && (day === 0 || day === 6);
    }
    if (vbState.chip === 'free') return vbPrice(e) === 0;
    return true;
  });
}

function vbWhen(d) {
  return d.toLocaleString('en-NG', { weekday: 'short', hour: 'numeric', minute: '2-digit' });
}

function vbStatus(title, body) {
  const box = document.getElementById('radarStatus');
  box.innerHTML = `<strong>${vbEsc(title)}</strong>${vbEsc(body)}`;
  box.hidden = false;
}

function vbRender() {
  const list = document.getElementById('radarList');
  const rows = vbFiltered();
  list.innerHTML = '';

  if (!rows.length) {
    const label = { tonight: 'Nothing live tonight', weekend: 'No weekend events yet', free: 'No free events right now' }[vbState.chip];
    const where = vbState.campus === 'all' ? '' : ` in ${vbState.campus}`;
    vbStatus(label + where, 'Try another filter, or pick a different campus.');
    return;
  }
  document.getElementById('radarStatus').hidden = true;

  rows.forEach((e, i) => {
    const d = vbDate(e);
    const price = vbPrice(e);
    const a = document.createElement('a');
    a.className = 'vb-card';
    a.href = `index.html?event=${encodeURIComponent(e.id)}`;
    a.style.animationDelay = `${Math.min(i, 8) * 70}ms`;
    a.innerHTML = `
      <div class="vb-row">
        <span class="vb-badge">${vbEsc(e.category || 'Event')}</span>
        <span class="vb-price ${price === 0 ? 'free' : ''}">${price === 0 ? 'Free' : '₦' + price.toLocaleString('en-NG')}</span>
      </div>
      <h3>${vbEsc(e.name || e.title || 'Untitled event')}</h3>
      <div class="vb-sub">${vbEsc(e.venue || vbCampus(e))} · ${vbEsc(d ? vbWhen(d) : 'Date TBA')}</div>
      <div class="vb-foot"><span>📍 ${vbEsc(vbCampus(e))}</span><span class="vb-go">View</span></div>
    `;
    list.appendChild(a);
  });
}

function vbSetChip(chip) {
  vbState.chip = chip;
  document.querySelectorAll('.vb-chip').forEach((c) => c.classList.toggle('on', c.dataset.chip === chip));
  vbRender();
}

function vbSetPanel(name) {
  vbState.panel = name;
  const order = ['radar', 'crew', 'splits'];
  document.querySelectorAll('.vb-seg button').forEach((b) => {
    const on = b.dataset.panel === name;
    b.classList.toggle('on', on);
    b.setAttribute('aria-selected', String(on));
  });
  document.getElementById('segThumb').className = `vb-thumb at-${order.indexOf(name)}`;
  order.forEach((p) => {
    document.getElementById('panel-' + p).hidden = p !== name;
  });
}

function vbCycleCampus() {
  const options = ['all', ...vbState.campuses];
  const next = options[(options.indexOf(vbState.campus) + 1) % options.length];
  vbState.campus = next;
  document.getElementById('hubName').textContent = next === 'all' ? PAGE_TITLE_CAMPUS : next;
  vbRender();
}

async function vbLoad() {
  vbStatus('Loading what’s on…', 'Fetching approved events.');
  try {
    const { data, error } = await supabaseClient
      .from('events')
      .select('id, name, title, category, date, starts_at, price, ticket_price_ngn, venue, campus, campus_name, status')
      .eq('status', 'approved');

    if (error) throw error;

    vbState.events = Array.isArray(data) ? data : [];
    vbRender();
  } catch (err) {
    console.error('Vibes: could not load events', err);
    vbStatus('Couldn’t load events', 'Check your connection and try again.');
  }
}

function vbInit() {
  if (vbIsGuest()) {
    window.location.replace('login.html');
    return;
  }

  document.querySelectorAll('.vb-seg button').forEach((b) => {
    b.addEventListener('click', () => vbSetPanel(b.dataset.panel));
  });
  document.querySelectorAll('.vb-chip').forEach((c) => {
    c.addEventListener('click', () => vbSetChip(c.dataset.chip));
  });
  document.getElementById('hubBtn').addEventListener('click', vbCycleCampus);

  vbSetPanel('radar');
  vbLoad();
}

vbInit();
