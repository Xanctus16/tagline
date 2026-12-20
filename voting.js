// Public voting page. Shows contestants only: no vote counts are shown here.
// Payment is not live yet, so the pay button stays disabled and nothing is written.
const SUPABASE_URL = 'https://ylbqwgigsvdrglgjcpyu.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InlsYnF3Z2lnc3ZkcmdsZ2pjcHl1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTI2NDQ1OTUsImV4cCI6MjEwODIyMDU5NX0.VjhL9UjElDZTdyjM3tX7qnk-8U_Qgrehq6yxkeVLELw';
const supabaseClient = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
const PHOTO_BUCKET = 'contestant-photos';

const eventId = new URLSearchParams(location.search).get('event');
const $ = id => document.getElementById(id);
const naira = n => '₦' + Number(n || 0).toLocaleString('en-NG');
const esc = s => String(s ?? '').replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
const normAward = s => String(s || '').trim().replace(/\s+/g, ' ').toLowerCase();

let contestants = [];
let activeAward = null;
let selected = null;
let voteCount = 1;

function setStatus(text, isError) {
  const el = $('vtStatus');
  el.textContent = text || '';
  el.classList.toggle('err', !!isError);
  el.hidden = !text;
}

function renderTabs(awards) {
  const tabs = $('vtTabs');
  tabs.hidden = awards.length < 2;
  tabs.innerHTML = [['All', null], ...awards.map(a => [a.label, a.key])]
    .map(([label, key]) => `<button type="button" class="vt-tab ${activeAward === key ? 'on' : ''}" data-key="${esc(key ?? '')}">${esc(label)}</button>`)
    .join('');
}

function renderCards() {
  const list = activeAward ? contestants.filter(c => normAward(c.award) === activeAward) : contestants;
  $('vtGrid').innerHTML = list.map(c => {
    const { data: img } = supabaseClient.storage.from(PHOTO_BUCKET).getPublicUrl(c.photo_path);
    return `
      <button type="button" class="vt-card ${selected?.id === c.id ? 'on' : ''}" data-id="${esc(c.id)}">
        <img src="${esc(img.publicUrl)}" alt="${esc(c.name)}" loading="lazy">
        <div class="vt-body">
          <div class="vt-name">${esc(c.name)}</div>
          <div class="vt-meta">${esc(c.award)}${c.campus ? ' · ' + esc(c.campus) : ''}</div>
          <div class="vt-price">${naira(c.price_ngn)} per vote</div>
        </div>
      </button>`;
  }).join('');
}

function selectContestant(id) {
  selected = contestants.find(c => c.id === id) || null;
  voteCount = 1;
  $('vtPanel').hidden = !selected;
  if (selected) {
    $('vtPickTitle').textContent = 'Your vote: ' + selected.name;
  }
  syncCounts();
  renderCards();
}

function syncCounts() {
  document.querySelectorAll('#vtCounts button').forEach(b => b.classList.toggle('on', Number(b.dataset.n) === voteCount));
  $('vtTotal').textContent = selected ? naira(selected.price_ngn * voteCount) : '₦0';
}

async function init() {
  if (!eventId) {
    setStatus('No event selected.', true);
    return;
  }
  const { data: ev, error: evErr } = await supabaseClient
    .from('events')
    .select('id, name, campus_name, campus, status, category, voting_enabled')
    .eq('id', eventId)
    .maybeSingle();

  if (evErr || !ev || ev.status !== 'approved' || ev.category !== 'Pageantry & Festival' || !ev.voting_enabled) {
    setStatus('Voting is not open for this event.', true);
    return;
  }

  $('vtTitle').textContent = ev.name;
  $('vtSub').textContent = [ev.campus_name || ev.campus, 'Votes are non-refundable'].filter(Boolean).join(' · ');

  const { data: rows, error } = await supabaseClient
    .from('contestants')
    .select('id, award, name, campus, photo_path, price_ngn')
    .eq('event_id', ev.id)
    .order('created_at', { ascending: true });

  if (error) {
    setStatus('Could not load contestants. Please refresh.', true);
    return;
  }
  if (!rows || rows.length === 0) {
    setStatus('Contestants are not up yet. Check back soon.');
    return;
  }

  contestants = rows;
  const awards = new Map();
  rows.forEach(r => { const k = normAward(r.award); if (!awards.has(k)) awards.set(k, { key: k, label: r.award }); });
  renderTabs([...awards.values()]);
  setStatus('');
  renderCards();
}

document.addEventListener('click', e => {
  const tab = e.target.closest('.vt-tab');
  if (tab) {
    activeAward = tab.dataset.key || null;
    renderTabs([...new Map(contestants.map(c => [normAward(c.award), { key: normAward(c.award), label: c.award }])).values()]);
    renderCards();
    return;
  }
  const card = e.target.closest('.vt-card');
  if (card) { selectContestant(card.dataset.id); return; }
  const count = e.target.closest('#vtCounts button');
  if (count) { voteCount = Number(count.dataset.n); syncCounts(); }
});

init();
