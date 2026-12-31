// Manage awards and contestants for a pageantry event with e-voting on.
// Price is set per award (blank = free voting). Vote counts and income are visible only to the event owner and admin (RLS).
const SUPABASE_URL = 'https://ylbqwgigsvdrglgjcpyu.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InlsYnF3Z2lnc3ZkcmdsZ2pjcHl1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTI2NDQ1OTUsImV4cCI6MjEwODIyMDU5NX0.VjhL9UjElDZTdyjM3tX7qnk-8U_Qgrehq6yxkeVLELw';
const supabaseClient = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

const PHOTO_BUCKET = 'contestant-photos';
const MAX_PHOTO_BYTES = 3 * 1024 * 1024;
const MAX_SIDE_PX = 1000;
const MIN_PRICE = 100;
const MAX_PRICE = 5000;
const SHOW_FIRST = 3;

const eventId = new URLSearchParams(location.search).get('event');
const $ = id => document.getElementById(id);

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
}
const naira = n => '₦' + Number(n || 0).toLocaleString('en-NG');

function setStatus(el, text, isError) {
  el.textContent = text || '';
  el.classList.toggle('err', !!isError);
}

let ev = null;
let awards = [];          // saved awards, with contestants and totals
let showAll = false;
let staged = [];          // contestants added to the award being drafted: { name, file, previewUrl }

// Shrink the photo in the browser so most uploads are well under the 3 MB limit.
function shrinkImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, MAX_SIDE_PX / Math.max(img.naturalWidth, img.naturalHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.naturalWidth * scale);
      canvas.height = Math.round(img.naturalHeight * scale);
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      canvas.toBlob(blob => (blob ? resolve(blob) : reject(new Error('Could not process the photo.'))), 'image/jpeg', 0.85);
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('That file is not a readable image.')); };
    img.src = url;
  });
}

async function loadEvent() {
  const statusEl = $('ctEventStatus');
  if (!eventId) {
    setStatus(statusEl, 'No event selected. Go back to your dashboard and tap Manage contestants.', true);
    return false;
  }
  const { data, error } = await supabaseClient
    .from('events')
    .select('id, name, category, voting_enabled, status, voting_starts_at, voting_ends_at')
    .eq('id', eventId)
    .maybeSingle();
  if (error || !data) {
    setStatus(statusEl, 'This event could not be found, or it is not yours.', true);
    return false;
  }
  if (data.category !== 'Pageantry & Award Night' || !data.voting_enabled) {
    setStatus(statusEl, 'Contestants are only set up for Pageantry & Award Night events with e-voting turned on.', true);
    return false;
  }
  ev = data;
  $('ctTitle').textContent = ev.name + ' — awards';
  setStatus(statusEl, '');
  $('ctAwardsSection').hidden = false;
  $('ctWindowSection').hidden = false;
  $('ctWinStart').value = toLocalInput(ev.voting_starts_at);
  $('ctWinEnd').value = toLocalInput(ev.voting_ends_at);
  return true;
}

// ISO timestamp -> value for a datetime-local input (device local time)
function toLocalInput(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

async function saveWindow() {
  const statusEl = $('ctWinStatus');
  const startVal = $('ctWinStart').value;
  const endVal = $('ctWinEnd').value;
  const start = startVal ? new Date(startVal) : null;
  const end = endVal ? new Date(endVal) : null;
  if ((startVal && Number.isNaN(start.getTime())) || (endVal && Number.isNaN(end.getTime()))) {
    setStatus(statusEl, 'Please enter a valid date and time.', true);
    return;
  }
  if (start && end && end <= start) {
    setStatus(statusEl, 'The end time must be after the start time.', true);
    return;
  }
  const btn = $('ctWinSave');
  const busy = TLMotion.busy(btn, 'Saving…');
  setStatus(statusEl, 'Saving…');
  const { error } = await supabaseClient.rpc('set_voting_window', {
    p_event: eventId,
    p_start: start ? start.toISOString() : null,
    p_end: end ? end.toISOString() : null,
  });
  if (error) {
    busy.fail();
    setStatus(statusEl, error.message, true);
    return;
  }
  busy.success('✓ Saved');
  setStatus(statusEl, 'Voting window saved.');
}

async function loadAwards() {
  const { data: awardRows, error } = await supabaseClient
    .from('awards')
    .select('id, name, campus, price_ngn, created_at')
    .eq('event_id', ev.id)
    .order('created_at', { ascending: true });
  if (error) {
    $('ctAwardList').innerHTML = `<div class="ct-hint">Could not load awards: ${esc(error.message)}</div>`;
    return;
  }

  const { data: contestantRows } = await supabaseClient
    .from('contestants')
    .select('id, award_id, name, photo_path')
    .eq('event_id', ev.id)
    .order('created_at', { ascending: true });

  // Totals: RLS returns vote rows only to the event owner or admin.
  const { data: voteRows } = await supabaseClient
    .from('votes')
    .select('award_id, contestant_id, votes_count, amount_ngn, status')
    .eq('event_id', ev.id);

  const totals = {};
  const contestantTotals = {};
  const addTo = (bucket, key, v) => {
    const t = bucket[key] || (bucket[key] = { votes: 0, income: 0 });
    t.votes += v.votes_count;
    if (v.status === 'paid') t.income += v.amount_ngn;
  };
  (voteRows || []).forEach(v => { addTo(totals, v.award_id, v); addTo(contestantTotals, v.contestant_id, v); });

  awards = (awardRows || []).map(a => ({
    ...a,
    contestants: (contestantRows || []).filter(c => c.award_id === a.id).map(c => ({ ...c, totals: contestantTotals[c.id] || { votes: 0, income: 0 } })),
    totals: totals[a.id] || { votes: 0, income: 0 }
  }));
  renderAwards();
  // With no awards yet, show the form straight away.
  if (awards.length === 0) showForm(true);
}

function awardCard(a) {
  const isFree = a.price_ngn == null;
  const rows = a.contestants.length ? a.contestants.map(c => {
    const { data: img } = supabaseClient.storage.from(PHOTO_BUCKET).getPublicUrl(c.photo_path);
    return `
        <div class="ct-crow">
          <img src="${esc(img.publicUrl)}" alt="${esc(c.name)}" width="48" height="48" loading="lazy" decoding="async">
          <div class="ct-cn">${esc(c.name)}</div>
          <div class="ct-ctot"><strong>${c.totals.votes}</strong> votes · ${naira(c.totals.income)}</div>
        </div>`;
  }).join('') : '<div class="ct-hint">No contestants yet</div>';
  return `
    <div class="ct-award">
      <div class="ct-award-top">
        <div>
          <div class="ct-award-name">${esc(a.name)}</div>
          <div class="ct-sub">${a.campus ? esc(a.campus) + ' · ' : ''}${a.contestants.length} contestant${a.contestants.length === 1 ? '' : 's'}</div>
        </div>
        <span class="ct-tag ${isFree ? 'free' : ''}">${isFree ? 'Free vote' : naira(a.price_ngn) + ' per vote'}</span>
      </div>
      <div class="ct-list">${rows}</div>
      <div class="ct-totals">Award total: <strong>${a.totals.votes}</strong> votes · Income <strong>${naira(a.totals.income)}</strong></div>
    </div>`;
}

function renderAwards() {
  const list = $('ctAwardList');
  if (awards.length === 0) {
    list.innerHTML = '<div class="ct-hint">No awards yet. Add the first one below.</div>';
  } else {
    const shown = showAll ? awards : awards.slice(0, SHOW_FIRST);
    list.innerHTML = shown.map(awardCard).join('');
  }
  const more = $('ctShowAll');
  if (awards.length > SHOW_FIRST) {
    more.hidden = false;
    more.textContent = showAll ? 'Show fewer awards' : `Show all ${awards.length} awards`;
  } else {
    more.hidden = true;
  }
}

function showForm(on) {
  $('awardForm').hidden = !on;
  $('ctAddAward').hidden = on;
  if (on) renderStaged();
}

function renderStaged() {
  const box = $('ctStaged');
  if (staged.length === 0) {
    box.innerHTML = '<div class="ct-hint">No contestants added to this award yet.</div>';
    return;
  }
  box.innerHTML = staged.map((c, i) => `
    <div class="ct-row">
      <img src="${esc(c.previewUrl)}" alt="${esc(c.name)}" width="48" height="48" loading="lazy" decoding="async">
      <div class="ct-nm">${esc(c.name)}</div>
      <button type="button" data-remove="${i}">Remove</button>
    </div>`).join('');
}

function addStaged() {
  const status = $('awStatus');
  const name = $('ctName').value.trim();
  const file = $('ctPhoto').files[0];
  if (name.length < 2) return setStatus(status, 'Type the contestant name.', true);
  if (!file) return setStatus(status, 'Choose a photo for this contestant.', true);
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) return setStatus(status, 'Photo must be JPEG, PNG or WebP.', true);
  if (file.size > MAX_PHOTO_BYTES) return setStatus(status, 'Photo is larger than 3 MB. Choose a smaller one.', true);

  staged.push({ name, file, previewUrl: URL.createObjectURL(file) });
  $('ctName').value = '';
  $('ctPhoto').value = '';
  setStatus(status, '');
  renderStaged();
}

function readPrice() {
  const raw = $('awPrice').value.trim();
  if (raw === '') return { ok: true, price: null };           // blank = free voting
  const n = Number(raw);
  if (!Number.isInteger(n) || n < MIN_PRICE || n > MAX_PRICE) {
    return { ok: false, message: `Price must be a whole amount between ₦${MIN_PRICE} and ₦${MAX_PRICE.toLocaleString('en-NG')}, or blank for free voting.` };
  }
  return { ok: true, price: n };
}

async function saveAward(event) {
  event.preventDefault();
  const status = $('awStatus');
  const btn = $('awSave');
  const name = $('awName').value.trim().replace(/\s+/g, ' ');
  const campus = $('awCampus').value.trim();

  if (name.length < 2) return setStatus(status, 'Type the award name, e.g. Mr. SDU.', true);
  if (staged.length === 0) return setStatus(status, 'Add at least one contestant to this award.', true);
  const price = readPrice();
  if (!price.ok) return setStatus(status, price.message, true);

  const busy = TLMotion.busy(btn, 'Saving award…');
  setStatus(status, 'Saving award…');
  try {
    const { data: authData } = await supabaseClient.auth.getUser();
    const uid = authData?.user?.id;
    if (!uid) throw new Error('Please sign in again.');

    const { data: award, error: awErr } = await supabaseClient
      .from('awards')
      .insert([{ event_id: ev.id, name, campus: campus || null, price_ngn: price.price, created_by: uid }])
      .select('id')
      .single();
    if (awErr) {
      const dup = /duplicate|unique/i.test(awErr.message);
      throw new Error(dup ? `An award called "${name}" already exists for this event.` : 'Could not save the award: ' + awErr.message);
    }

    const failed = [];
    for (let i = 0; i < staged.length; i++) {
      const c = staged[i];
      setStatus(status, `Saving contestant ${i + 1} of ${staged.length}…`);
      try {
        const blob = await shrinkImage(c.file);
        const path = `${uid}/${crypto.randomUUID()}.jpg`;
        const { error: upErr } = await supabaseClient.storage.from(PHOTO_BUCKET)
          .upload(path, blob, { contentType: 'image/jpeg', cacheControl: '3600' });
        if (upErr) throw new Error(upErr.message);
        const { error: insErr } = await supabaseClient.from('contestants').insert([{
          award_id: award.id, event_id: ev.id, name: c.name, photo_path: path, created_by: uid
        }]);
        if (insErr) {
          await supabaseClient.storage.from(PHOTO_BUCKET).remove([path]);
          throw new Error(insErr.message);
        }
      } catch (err) {
        failed.push(`${c.name} (${err.message})`);
      }
    }

    staged.forEach(c => URL.revokeObjectURL(c.previewUrl));
    staged = [];
    $('awardForm').reset();
    showForm(false);
    await loadAwards();

    if (failed.length) {
      setStatus(status, `Award saved, but these contestants were not added: ${failed.join('; ')}. Add them again.`, true);
      showForm(true);
    } else {
      setStatus(status, `${name} saved.`);
    }
  } catch (err) {
    setStatus(status, err.message || 'Something went wrong.', true);
  } finally {
    busy.fail();
  }
}

(async function init() {
  // Skeleton rows while the event loads; a slow load gets an error with Retry.
  const stop = TLMotion.loadingGuard($('ctEventStatus'), TLMotion.skeletonRows(2), () => location.reload());
  let ok = false;
  try {
    ok = await loadEvent();
  } finally {
    stop();
  }
  if (!ok) return;

  $('ctAddStaged').addEventListener('click', addStaged);
  $('ctStaged').addEventListener('click', e => {
    const btn = e.target.closest('button[data-remove]');
    if (!btn) return;
    const i = Number(btn.dataset.remove);
    URL.revokeObjectURL(staged[i].previewUrl);
    staged.splice(i, 1);
    renderStaged();
  });
  $('awardForm').addEventListener('submit', saveAward);
  $('ctAddAward').addEventListener('click', () => { showForm(true); setStatus($('awStatus'), ''); });
  $('ctShowAll').addEventListener('click', () => { showAll = !showAll; renderAwards(); });
  $('ctWinSave').addEventListener('click', saveWindow);
  await loadAwards();
})();
