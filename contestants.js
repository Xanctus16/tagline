// Manage contestants for a pageantry event with e-voting on.
// Vote counts and income are shown only to the event owner and the admin (enforced by RLS on the votes table).
const SUPABASE_URL = 'https://ylbqwgigsvdrglgjcpyu.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InlsYnF3Z2lnc3ZkcmdsZ2pjcHl1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTI2NDQ1OTUsImV4cCI6MjEwODIyMDU5NX0.VjhL9UjElDZTdyjM3tX7qnk-8U_Qgrehq6yxkeVLELw';
const supabaseClient = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

const PHOTO_BUCKET = 'contestant-photos';
const MAX_PHOTO_BYTES = 3 * 1024 * 1024;
const MAX_SIDE_PX = 1000;
const MIN_PRICE = 100;
const MAX_PRICE = 5000;

const params = new URLSearchParams(location.search);
const eventId = params.get('event');

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, m => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[m]));
}
const naira = n => '₦' + Number(n || 0).toLocaleString('en-NG');
const normAward = s => String(s || '').trim().replace(/\s+/g, ' ').toLowerCase();

function setStatus(el, text, isError) {
  el.textContent = text || '';
  el.classList.toggle('err', !!isError);
}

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

function selectedPrice() {
  const choice = document.querySelector('input[name="ctPriceChoice"]:checked')?.value;
  if (choice === 'custom') {
    return Number(document.getElementById('ctCustomPrice').value);
  }
  return Number(choice);
}

async function loadEvent() {
  const statusEl = document.getElementById('ctEventStatus');
  if (!eventId) {
    setStatus(statusEl, 'No event selected. Go back to your dashboard and tap Manage contestants.', true);
    return null;
  }
  const { data: ev, error } = await supabaseClient
    .from('events')
    .select('id, name, category, voting_enabled, status')
    .eq('id', eventId)
    .maybeSingle();

  if (error || !ev) {
    setStatus(statusEl, 'This event could not be found, or it is not yours.', true);
    return null;
  }
  if (ev.category !== 'Pageantry & Festival' || !ev.voting_enabled) {
    setStatus(statusEl, 'Contestants are only set up for Pageantry & Festival events with e-voting turned on.', true);
    return null;
  }
  document.getElementById('ctTitle').textContent = ev.name + ' — contestants';
  setStatus(statusEl, '');
  document.getElementById('contestantForm').hidden = false;
  return ev;
}

async function loadContestants(ev) {
  const groupsEl = document.getElementById('ctGroups');
  const { data: rows, error } = await supabaseClient
    .from('contestants')
    .select('id, award, name, campus, photo_path, price_ngn, created_at')
    .eq('event_id', ev.id)
    .order('created_at', { ascending: true });

  if (error) {
    groupsEl.innerHTML = `<div class="ct-empty">Could not load contestants: ${esc(error.message)}</div>`;
    return;
  }

  // Vote totals: RLS returns rows only to the event owner or admin. Everyone else gets none.
  const { data: votes } = await supabaseClient
    .from('votes')
    .select('contestant_id, votes_count, amount_ngn, status')
    .eq('event_id', ev.id);
  const totals = {};
  (votes || []).forEach(v => {
    if (v.status !== 'paid') return;
    const t = totals[v.contestant_id] || (totals[v.contestant_id] = { votes: 0, amount: 0 });
    t.votes += v.votes_count;
    t.amount += v.amount_ngn;
  });

  // Suggest award names already used for this event.
  const awardList = document.getElementById('ctAwardList');
  const seen = new Map();
  (rows || []).forEach(r => { const k = normAward(r.award); if (!seen.has(k)) seen.set(k, r.award); });
  awardList.innerHTML = [...seen.values()].map(a => `<option value="${esc(a)}"></option>`).join('');

  if (!rows || rows.length === 0) {
    groupsEl.innerHTML = '<div class="ct-empty">No contestants yet. Add the first one above.</div>';
    return;
  }

  // Group by award, ignoring case and extra spaces. Show the first spelling used.
  const groups = new Map();
  rows.forEach(r => {
    const k = normAward(r.award);
    if (!groups.has(k)) groups.set(k, { label: r.award, items: [] });
    groups.get(k).items.push(r);
  });

  groupsEl.innerHTML = [...groups.values()].map(g => `
    <section class="ct-group">
      <h3>${esc(g.label)}</h3>
      <div class="ct-list">
        ${g.items.map(c => {
          const { data: img } = supabaseClient.storage.from(PHOTO_BUCKET).getPublicUrl(c.photo_path);
          const t = totals[c.id] || { votes: 0, amount: 0 };
          return `
            <div class="ct-item">
              <img src="${esc(img.publicUrl)}" alt="${esc(c.name)}" loading="lazy">
              <div class="ct-meta">
                <div class="ct-name">${esc(c.name)}</div>
                <div class="ct-sub">${c.campus ? esc(c.campus) : 'No campus given'}</div>
                <div class="ct-totals">Votes: <strong>${t.votes}</strong> · Income: <strong>${naira(t.amount)}</strong></div>
              </div>
              <div class="ct-price">${naira(c.price_ngn)} / vote</div>
            </div>`;
        }).join('')}
      </div>
    </section>`).join('');
}

async function submitContestant(ev, event) {
  event.preventDefault();
  const statusEl = document.getElementById('ctFormStatus');
  const btn = document.getElementById('ctSubmit');
  const award = document.getElementById('ctAward').value.trim().replace(/\s+/g, ' ');
  const name = document.getElementById('ctName').value.trim();
  const campus = document.getElementById('ctCampus').value.trim();
  const file = document.getElementById('ctPhoto').files[0];
  const price = selectedPrice();

  if (award.length < 2) return setStatus(statusEl, 'Type the award name, e.g. Mr. SDU.', true);
  if (name.length < 2) return setStatus(statusEl, 'Type the contestant name.', true);
  if (!file) return setStatus(statusEl, 'Choose a photo.', true);
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) return setStatus(statusEl, 'Photo must be JPEG, PNG or WebP.', true);
  if (file.size > MAX_PHOTO_BYTES) return setStatus(statusEl, 'Photo is larger than 3 MB. Choose a smaller one.', true);
  if (!Number.isInteger(price) || price < MIN_PRICE || price > MAX_PRICE) {
    return setStatus(statusEl, `Price must be a whole amount between ₦${MIN_PRICE} and ₦${MAX_PRICE.toLocaleString('en-NG')}.`, true);
  }

  btn.disabled = true;
  setStatus(statusEl, 'Uploading…');
  try {
    const { data: authData } = await supabaseClient.auth.getUser();
    const uid = authData?.user?.id;
    if (!uid) throw new Error('Please sign in again.');

    const blob = await shrinkImage(file);
    const path = `${uid}/${crypto.randomUUID()}.jpg`;
    const { error: upErr } = await supabaseClient.storage.from(PHOTO_BUCKET)
      .upload(path, blob, { contentType: 'image/jpeg', cacheControl: '3600' });
    if (upErr) throw new Error('Photo upload failed: ' + upErr.message);

    const { error: insErr } = await supabaseClient.from('contestants').insert([{
      event_id: ev.id,
      award,
      name,
      campus: campus || null,
      photo_path: path,
      price_ngn: price,
      created_by: uid
    }]);
    if (insErr) {
      await supabaseClient.storage.from(PHOTO_BUCKET).remove([path]);
      throw new Error('Could not save the contestant: ' + insErr.message);
    }

    document.getElementById('contestantForm').reset();
    document.getElementById('ctCustomPrice').hidden = true;
    setStatus(statusEl, `${name} added to ${award}.`);
    await loadContestants(ev);
  } catch (err) {
    setStatus(statusEl, err.message || 'Something went wrong.', true);
  } finally {
    btn.disabled = false;
  }
}

(async function init() {
  const ev = await loadEvent();
  if (!ev) return;

  document.querySelectorAll('input[name="ctPriceChoice"]').forEach(r => {
    r.addEventListener('change', () => {
      const custom = document.querySelector('input[name="ctPriceChoice"]:checked')?.value === 'custom';
      document.getElementById('ctCustomPrice').hidden = !custom;
    });
  });
  document.getElementById('contestantForm').addEventListener('submit', e => submitContestant(ev, e));
  await loadContestants(ev);
})();
