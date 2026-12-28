// Public voting page. Voters must be signed in (they are sent to login.html first).
// Free awards: one free vote per account in each award (category). Casting again in the same award moves the vote (cast_free_vote).
// Paid awards: shown with their price; voting opens when payments are live, so the button stays disabled.
// No vote counts are shown on this page.
const SUPABASE_URL = 'https://ylbqwgigsvdrglgjcpyu.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InlsYnF3Z2lnc3ZkcmdsZ2pjcHl1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTI2NDQ1OTUsImV4cCI6MjEwODIyMDU5NX0.VjhL9UjElDZTdyjM3tX7qnk-8U_Qgrehq6yxkeVLELw';
const supabaseClient = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { storage: window.sessionStorage } });
const PHOTO_BUCKET = 'contestant-photos';

const eventId = new URLSearchParams(location.search).get('event');
const $ = id => document.getElementById(id);
const naira = n => '₦' + Number(n || 0).toLocaleString('en-NG');
const esc = s => String(s ?? '').replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));

let awards = [];          // { id, name, campus, price_ngn, contestants: [] }
let contestants = [];     // flat list
let activeAward = null;   // award id or null for "All"
let selectedId = null;
let myFreeVotes = new Map(); // award id -> contestant id the account used its free vote on, in that award
let windowStart = null;   // voting_starts_at (ISO) or null = no start limit
let windowEnd = null;     // voting_ends_at (ISO) or null = no end limit

// 'before' | 'open' | 'ended', checked against the device clock for display only.
// The database (cast_free_vote) makes the real decision.
function windowState(now = Date.now()) {
  if (windowStart && now < new Date(windowStart).getTime()) return 'before';
  if (windowEnd && now > new Date(windowEnd).getTime()) return 'ended';
  return 'open';
}

const fmtWhen = iso => new Date(iso).toLocaleString('en-NG', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

function windowMessage(state) {
  if (state === 'before') return 'Voting opens ' + fmtWhen(windowStart) + '.';
  if (state === 'ended') return 'Voting has ended. Thank you for taking part.';
  return windowEnd ? 'Voting closes ' + fmtWhen(windowEnd) + '.' : '';
}

function setStatus(text, isError) {
  const el = $('vtStatus');
  el.textContent = text || '';
  el.classList.toggle('err', !!isError);
  el.hidden = !text;
}

function renderTabs() {
  const tabs = $('vtTabs');
  tabs.hidden = awards.length < 2;
  tabs.innerHTML = [`<button type="button" class="vt-tab ${activeAward === null ? 'on' : ''}" data-award="">All</button>`]
    .concat(awards.map(a => `<button type="button" class="vt-tab ${activeAward === a.id ? 'on' : ''}" data-award="${esc(a.id)}">${esc(a.name)}</button>`))
    .join('');
}

function renderCards() {
  const list = activeAward ? contestants.filter(c => c.award_id === activeAward) : contestants;
  $('vtGrid').innerHTML = list.map(c => {
    const award = awards.find(a => a.id === c.award_id);
    const isFree = award && award.price_ngn == null;
    const { data: img } = supabaseClient.storage.from(PHOTO_BUCKET).getPublicUrl(c.photo_path);
    const { data: thumb } = supabaseClient.storage.from(PHOTO_BUCKET).getPublicUrl(c.photo_path, { transform: { width: 400, height: 400, resize: 'cover', quality: 70 } });
    const mine = myFreeVotes.get(c.award_id) === c.id;
    return `
      <button type="button" class="vt-card ${selectedId === c.id ? 'on' : ''} ${mine ? 'mine' : ''}" data-id="${esc(c.id)}">
        <img src="${esc(thumb.publicUrl)}" data-orig="${esc(img.publicUrl)}" width="400" height="400" alt="${esc(c.name)}" loading="lazy" onload="this.classList.add('is-loaded')" onerror="TLMotion.imgFallback(this)">
        <div class="vt-body">
          <div class="vt-name">${esc(c.name)}</div>
          <div class="vt-meta">${esc(award?.name || '')}${award?.campus ? ' · ' + esc(award.campus) : ''}</div>
          <span class="vt-tag ${isFree ? 'free' : ''}">${isFree ? 'Free vote' : naira(award.price_ngn) + ' per vote'}</span>
          ${mine ? '<div class="vt-mine">✓ Your free vote</div>' : ''}
        </div>
      </button>`;
  }).join('');
}

function renderPanel() {
  const panel = $('vtPanel');
  const c = contestants.find(x => x.id === selectedId);
  if (!c) { panel.hidden = true; return; }
  const award = awards.find(a => a.id === c.award_id);
  const isFree = award.price_ngn == null;
  const btn = $('vtPay');

  panel.hidden = false;
  $('vtPickTitle').textContent = c.name + ' · ' + award.name;
  $('vtPriceLabel').textContent = isFree ? 'Vote' : 'Price per vote';
  $('vtPriceValue').textContent = isFree ? 'Free' : naira(award.price_ngn);

  const wstate = windowState();
  if (wstate !== 'open') {
    $('vtNote').textContent = windowMessage(wstate);
    btn.textContent = wstate === 'ended' ? 'Voting has ended' : 'Voting not open yet';
    btn.disabled = true;
    return;
  }

  $('vtCountWrap').hidden = isFree;
  if (!isFree) {
    $('vtNote').textContent = `Each vote costs ${naira(award.price_ngn)}. Paid votes are non-refundable.`;
    updatePaidButton(award);
  } else if (myFreeVotes.has(c.award_id)) {
    const usedId = myFreeVotes.get(c.award_id);
    const usedOn = contestants.find(x => x.id === usedId);
    if (usedId === c.id) {
      $('vtNote').textContent = `This is your free vote for ${award.name}. You can switch it to someone else until voting closes.`;
      btn.textContent = 'Your vote';
      btn.disabled = true;
    } else {
      $('vtNote').textContent = `Your free vote for ${award.name} is on ${usedOn ? usedOn.name : 'someone else'}. Tap below to move it to ${c.name}. You can change it until voting closes.`;
      btn.textContent = 'Change my vote to ' + c.name;
      btn.disabled = false;
    }
  } else {
    $('vtNote').textContent = `One free vote per account for ${award.name}. You can\u2019t change it after voting.`;
    btn.textContent = 'Vote for free';
    btn.disabled = false;
  }
}

// Number of votes in the box: a whole number from 1 to 100.
function chosenVoteCount() {
  const v = Math.floor(Number($('vtCount').value));
  return Number.isInteger(v) && v >= 1 ? Math.min(v, 100) : 1;
}

function updatePaidButton(award) {
  const n = chosenVoteCount();
  const btn = $('vtPay');
  btn.textContent = `Pay ${naira(award.price_ngn * n)} for ${n} vote${n === 1 ? '' : 's'}`;
  btn.disabled = false;
}

document.addEventListener('input', e => {
  if (e.target.id !== 'vtCount') return;
  const c = contestants.find(x => x.id === selectedId);
  const award = c && awards.find(a => a.id === c.award_id);
  if (award && award.price_ngn != null) updatePaidButton(award);
});

// Starts a paid vote. The server sets the price and counts the votes after Paystack confirms payment.
async function castPaidVote() {
  const c = contestants.find(x => x.id === selectedId);
  const award = c && awards.find(a => a.id === c.award_id);
  if (!c || !award || award.price_ngn == null) return;
  const btn = $('vtPay');
  const statusEl = $('vtPanelStatus');
  const n = chosenVoteCount();
  statusEl.classList.remove('err');
  statusEl.textContent = 'Starting payment…';
  const busy = TLMotion.busy(btn, 'Starting payment…');
  try {
    const { data: sessionData } = await supabaseClient.auth.getSession();
    const accessToken = sessionData?.session?.access_token;
    if (!accessToken) throw new Error('Please sign in to vote.');
    const resp = await fetch(`${SUPABASE_URL}/functions/v1/vote-initialize`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'apikey': SUPABASE_ANON_KEY, 'Authorization': `Bearer ${accessToken}` },
      body: JSON.stringify({ contestant_id: c.id, votes_count: n }),
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok || !data.authorization_url) throw new Error(data.error || 'Could not start payment.');
    window.location.href = data.authorization_url;
  } catch (err) {
    statusEl.textContent = err.message || 'Could not start payment.';
    statusEl.classList.add('err');
    busy.fail();
  }
}

// After Paystack returns to this page, wait for the webhook to count the votes.
async function checkPaidReturn() {
  const ref = new URLSearchParams(location.search).get('paid');
  if (!ref) return;
  const panel = $('vtPanel');
  const statusEl = $('vtPanelStatus');
  panel.hidden = false;
  statusEl.classList.remove('err');
  statusEl.textContent = 'Checking your payment…';
  for (let i = 0; i < 10; i++) {
    const { data } = await supabaseClient.rpc('vote_payment_status', { p_reference: ref });
    if (data === 'paid') {
      statusEl.textContent = 'Payment received. Your votes are counted. Thank you.';
      return;
    }
    if (data === 'failed' || data === 'needs_review') {
      statusEl.textContent = `This payment did not go through. If money was taken, contact us with reference ${ref}.`;
      statusEl.classList.add('err');
      return;
    }
    await new Promise(r => setTimeout(r, 2000));
  }
  statusEl.textContent = 'Your payment is still being confirmed. Refresh this page in a minute.';
}

async function castFreeVote() {
  const c = contestants.find(x => x.id === selectedId);
  if (!c) return;
  const btn = $('vtPay');
  const statusEl = $('vtPanelStatus');
  statusEl.textContent = 'Recording your vote…';
  const busy = TLMotion.busy(btn, 'Saving…');
  let error = null;
  let timedOut = false;
  try {
    ({ error } = await TLMotion.timeout(
      supabaseClient.rpc('cast_free_vote', { p_contestant: c.id }), 8000, 'The server took too long to answer.'));
  } catch (err) {
    timedOut = true;
    error = err;
  }
  busy.fail();
  if (error && !timedOut) {
    statusEl.textContent = error.message;
    statusEl.classList.add('err');
    await refreshMyVote();
    renderCards();
    renderPanel();
    return;
  }
  // A timed-out request may still have been saved, so read the vote back before judging it.
  await refreshMyVote();
  if (timedOut && myFreeVotes.get(c.award_id) !== c.id) {
    statusEl.textContent = 'We could not confirm your vote. Check your connection and try again.';
    statusEl.classList.add('err');
  } else {
    statusEl.textContent = `Thanks. Your free vote for ${c.name} is recorded.`;
    statusEl.classList.remove('err');
  }
  renderCards();
  renderPanel();
}

async function refreshMyVote() {
  const { data, error } = await supabaseClient.rpc('my_free_votes', { p_event: eventId });
  if (error) return;
  myFreeVotes = new Map((data || []).map(r => [r.award_id, r.contestant_id]));
}

// Shows skeleton cards while the page loads; a slow load gets an error with Retry.
async function init() {
  setStatus('');
  const stop = TLMotion.loadingGuard($('vtGrid'), TLMotion.skeletonCards(4), () => location.reload());
  try {
    await loadVotingPage();
  } finally {
    stop();
    if ($('vtGrid').querySelector('.tl-skel-card')) $('vtGrid').innerHTML = '';
  }
}

async function loadVotingPage() {
  if (!eventId) {
    setStatus('No event selected.', true);
    return;
  }
  $('vtBack').href = 'index.html?event=' + encodeURIComponent(eventId);

  // Voters need an account. Send anyone who is not signed in to the login page.
  const { data: sessionData } = await supabaseClient.auth.getSession();
  if (!sessionData?.session) {
    location.href = 'login.html';
    return;
  }

  const { data: ev, error: evErr } = await supabaseClient
    .from('events')
    .select('id, name, campus_name, campus, status, category, voting_enabled, voting_starts_at, voting_ends_at')
    .eq('id', eventId)
    .maybeSingle();

  if (evErr || !ev || ev.status !== 'approved' || ev.category !== 'Pageantry & Award Night' || !ev.voting_enabled) {
    setStatus('Voting is not open for this event.', true);
    return;
  }

  $('vtTitle').textContent = ev.name;
  $('vtSub').textContent = [ev.campus_name || ev.campus, 'Votes are non-refundable'].filter(Boolean).join(' · ');
  windowStart = ev.voting_starts_at || null;
  windowEnd = ev.voting_ends_at || null;

  const { data: awardRows } = await supabaseClient
    .from('awards')
    .select('id, name, campus, price_ngn')
    .eq('event_id', ev.id)
    .order('created_at', { ascending: true });
  const { data: rows, error } = await supabaseClient
    .from('contestants')
    .select('id, award_id, name, photo_path')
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

  awards = awardRows || [];
  contestants = rows;
  await refreshMyVote();
  setStatus(windowMessage(windowState()));
  renderTabs();
  renderCards();
}

document.addEventListener('click', e => {
  const tab = e.target.closest('.vt-tab');
  if (tab) {
    activeAward = tab.dataset.award || null;
    renderTabs();
    renderCards();
    return;
  }
  const card = e.target.closest('.vt-card');
  if (card) {
    selectedId = card.dataset.id;
    $('vtPanelStatus').textContent = '';
    renderCards();
    renderPanel();
    return;
  }
  if (e.target.closest('#vtPay') && !e.target.closest('#vtPay').disabled) {
    const c = contestants.find(x => x.id === selectedId);
    const award = c && awards.find(a => a.id === c.award_id);
    if (award && award.price_ngn != null) castPaidVote(); else castFreeVote();
  }
});

init();
checkPaidReturn();
