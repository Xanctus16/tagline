const SUPABASE_URL = 'https://ylbqwgigsvdrglgjcpyu.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InlsYnF3Z2lnc3ZkcmdsZ2pjcHl1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTI2NDQ1OTUsImV4cCI6MjEwODIyMDU5NX0.VjhL9UjElDZTdyjM3tX7qnk-8U_Qgrehq6yxkeVLELw';
const supabaseClient = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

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

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, m => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[m]));
}

// Ticket & Table Tier Options
const tierOptions = [
  'Regular Pass',
  'VIP / Premium Pass',
  'Table for 4',
  'Table for 5',
  'Table for 6',
  'Table for 7',
  'Table for 8',
  'Table for 9',
  'Table for 10'
];

// "Table for 4" means a table of 4 seats (one pass per person). Returns null for other types.
function tableSeatsFromType(name) {
  const m = /^Table for (\d+)$/.exec(String(name ?? '').trim());
  return m ? Number(m[1]) : null;
}

// For table types the count box means tables to sell. Seats per table come from the name.
function syncTierRow(row) {
  const typeEl = row.querySelector('.tier-type');
  const qtyEl = row.querySelector('.tier-qty');
  if (!typeEl || !qtyEl) return;
  const isTable = tableSeatsFromType(typeEl.value) !== null;
  qtyEl.placeholder = isTable ? 'Tables to sell (blank = unlimited)' : 'Tickets (blank = unlimited)';
}

function addTierRow(defaultType = 'Regular Pass', defaultPrice = 0, defaultLimit = '') {
  const container = document.getElementById('tierContainer');
  if (!container) return;

  const div = document.createElement('div');
  div.className = 'tier-row';

  const optionsHTML = tierOptions
    .map(opt => `<option value="${esc(opt)}" ${opt === defaultType ? 'selected' : ''}>${esc(opt)}</option>`)
    .join('');

  div.innerHTML = `
    <select class="tier-type" required>${optionsHTML}</select>
    <input type="number" class="tier-price" placeholder="Price (₦) - 0 for Free" min="0" value="${esc(defaultPrice)}" required>
    <input type="number" class="tier-qty" placeholder="Tickets (blank = unlimited)" min="1" step="1" value="${esc(defaultLimit ?? '')}">
    <button type="button" class="remove-tier" onclick="this.parentElement.remove()" title="Remove Tier" aria-label="Remove tier">✕</button>
  `;
  if (window.TagLinePicker) window.TagLinePicker.enhance(div.querySelector('.tier-type'));
  div.addEventListener('change', () => syncTierRow(div));
  syncTierRow(div);
  container.appendChild(div);
}

// Pre-populate initial Regular Pass row
addTierRow('Regular Pass', 0);

function showToast(badgeText, title, icon = '✦') {
  let container = document.getElementById('toastContainer');
  if (!container) {
    container = document.createElement('div');
    container.id = 'toastContainer';
    container.className = 'cv-toast-container';
    document.body.appendChild(container);
  }

  const now = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const toast = document.createElement('div');
  toast.className = 'cv-toast';

  toast.innerHTML = `
    <div class="cv-toast-icon">${esc(icon)}</div>
    <div class="cv-toast-content">
      <div class="cv-toast-tag">${esc(badgeText)}</div>
      <div class="cv-toast-title">${esc(title)}</div>
      <div class="cv-toast-time">${esc(now)}</div>
    </div>
    <button type="button" class="cv-toast-close" onclick="this.parentElement.remove()">×</button>
  `;

  container.appendChild(toast);

  setTimeout(() => {
    toast.style.animation = 'slideOut 0.3s forwards';
    setTimeout(() => toast.remove(), 300);
  }, 5000);
}

const pendingToast = JSON.parse(sessionStorage.getItem('cv_flash_toast') || 'null');
if (pendingToast) {
  showToast(pendingToast.tag, pendingToast.msg, pendingToast.icon);
  sessionStorage.removeItem('cv_flash_toast');
}

function goToCategory(catValue) {
  setDrawerOpen(false);
  window.location.href = `index.html?category=${encodeURIComponent(catValue)}#discover`;
}

function renderSidebarNav() {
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
      msg: 'Organizer access required.',
      icon: '🔐'
    }));
    window.location.href = 'login.html';
    return;
  }

  const nav = document.getElementById('navLinks');
  if (!nav) return;

  const categoryShortcuts = `
    <div class="nav-group">
      <div class="nav-label">Vibes &amp; Categories</div>
      <button type="button" class="side-link" onclick="goToCategory('Music & Nightlife')">🎵 Music &amp; Nightlife</button>
      <button type="button" class="side-link" onclick="goToCategory('Comedy')">🎤 Comedy</button>
      <button type="button" class="side-link" onclick="goToCategory('Game Fest/Tournament')">🎮 Gaming</button>
      <button type="button" class="side-link" onclick="goToCategory('Campus Carnival')">🎪 Campus Carnival</button>
    </div>
  `;

  nav.innerHTML = `
    <div class="nav-group">
      <div class="nav-label">Explore</div>
      <a href="index.html">✦ Discover</a>
      <a href="ticket.html">🎟️ My Tickets</a>
      <a href="organizers.html">⭐ Organizers</a>
    </div>
    ${categoryShortcuts}
    <div class="nav-group">
      <div class="nav-label">Host Tools</div>
      <a href="organizer_dashboard.html">📊 My Dashboard</a>
      <a href="organizer.html" class="active">+ Create Event</a>
      <a href="verify.html">🔍 Scan Tickets</a>
    </div>
    <div class="nav-group">
      <div class="nav-label">Account</div>
      <a href="#" onclick="logout()" class="logout-btn">Logout (${esc(user.nickname || user.name || 'Organizer')})</a>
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

// Posters are shown at most about 1200px wide, so a large original only costs storage and load time.
// Re-encode big posters as JPEG at 1600px on the longest side. Keep the original if the result is not smaller.
const POSTER_MAX_SIDE_PX = 1600;
const POSTER_SKIP_BYTES = 600 * 1024;
async function compressPoster(file) {
  if (file.size <= POSTER_SKIP_BYTES || typeof createImageBitmap !== 'function') return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, POSTER_MAX_SIDE_PX / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close?.();
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.85));
    if (!blob || blob.size >= file.size) return file;
    const base = file.name.replace(/\.[^.]+$/, '');
    return new File([blob], base + '.jpg', { type: 'image/jpeg' });
  } catch (_err) {
    return file; // Could not decode it here: upload the original as before.
  }
}

document.getElementById('createEventForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  let user = null;
  try {
    user = JSON.parse(localStorage.getItem('cv_user') || 'null');
  } catch (err) {
    user = null;
  }

  const name = document.getElementById('eventName').value.trim();
  const campus = document.getElementById('eventCampus').value;
  const venue = document.getElementById('eventVenue').value.trim();
  const date = document.getElementById('eventDate').value;
  const category = document.getElementById('eventCategory').value;
  const desc = document.getElementById('eventDesc').value.trim();
  const votingEnabled = isPageantry() && document.querySelector('input[name="evoting"]:checked')?.value === 'yes';

  // Extract tiers & calculate baseline starting price
  const typeElements = document.querySelectorAll('.tier-type');
  const priceElements = document.querySelectorAll('.tier-price');
  const qtyElements = document.querySelectorAll('.tier-qty');
  const tiers = [];
  let minPrice = Infinity;

  typeElements.forEach((el, index) => {
    const typeName = el.value;
    const tierPrice = Number(priceElements[index].value) || 0;
    // Blank means unlimited. Otherwise a whole number, at least 1. For table types the number is
    // tables to sell, and the stored limit is in seats (tables × seats per table).
    const seatsN = tableSeatsFromType(typeName);
    const rawQty = String(qtyElements[index]?.value ?? '').trim();
    const count = rawQty === '' ? null : Math.max(1, Math.floor(Number(rawQty)) || 1);
    const limit = count === null ? null : (seatsN !== null ? count * seatsN : count);
    const tierObj = { name: typeName, price: tierPrice, limit };
    if (seatsN !== null) tierObj.table_size = seatsN;
    tiers.push(tierObj);
    if (tierPrice < minPrice) minPrice = tierPrice;
  });

  if (minPrice === Infinity) minPrice = 0;

  // Optional poster: upload first, then save its public link with the event.
  let imageUrl = null;
  const posterFile = document.getElementById('eventPoster')?.files?.[0] || null;
  if (posterFile) {
    const allowedTypes = ['image/jpeg', 'image/png', 'image/webp'];
    if (!allowedTypes.includes(posterFile.type) || posterFile.size > 5 * 1024 * 1024) {
      showToast('POSTER NOT ADDED', 'Use a JPG, PNG or WebP image up to 5 MB.', '⚠️');
      return;
    }
    const { data: authData } = await supabaseClient.auth.getUser();
    const authId = authData?.user?.id;
    if (!authId) {
      showToast('SIGN IN NEEDED', 'Sign in again to add a poster.', '⚠️');
      return;
    }
    const uploadFile = await compressPoster(posterFile);
    const safeFile = uploadFile.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(-80);
    const path = authId + '/' + Date.now() + '-' + safeFile;
    const { error: uploadErr } = await supabaseClient.storage
      .from('event-posters')
      .upload(path, uploadFile, { contentType: uploadFile.type, upsert: false });
    if (uploadErr) {
      showToast('POSTER UPLOAD FAILED', uploadErr.message, '⚠️');
      return;
    }
    imageUrl = supabaseClient.storage.from('event-posters').getPublicUrl(path).data.publicUrl;
  }

  // Free events pay a one-time listing fee first. The event is created once Paystack confirms it.
  const isFreeEvent = tiers.length > 0 && tiers.every(t => t.price === 0);
  if (isFreeEvent) {
    const { data: sessionData } = await supabaseClient.auth.getSession();
    const accessToken = sessionData?.session?.access_token;
    if (!accessToken) {
      showToast('SIGN IN NEEDED', 'Sign in again to submit a free event.', '⚠️');
      return;
    }
    const resp = await fetch(`${SUPABASE_URL}/functions/v1/start-free-event`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'apikey': SUPABASE_ANON_KEY,
        'Authorization': `Bearer ${accessToken}`
      },
      body: JSON.stringify({ name, campus, venue, date, category, desc, image_url: imageUrl, tiers, voting_enabled: votingEnabled })
    });
    const payData = await resp.json().catch(() => ({}));
    if (!resp.ok || !payData.authorization_url) {
      showToast('LISTING ERROR', payData.error || 'Could not start the listing payment.', '⚠️');
      return;
    }
    if (votingEnabled && isPageantry()) {
      localStorage.setItem('tl_contestant_prompt', JSON.stringify({ id: null, name }));
    }
    window.location.href = payData.authorization_url;
    return;
  }

  const { data: authData } = await supabaseClient.auth.getUser();
  const ownerId = authData?.user?.id || null;

  const { data: createdEvent, error } = await supabaseClient.from('events').insert([
    {
      name,
      campus,
      venue,
      date,
      category,
      price: minPrice,
      tiers,
      desc,
      image_url: imageUrl,
      organizer: user?.nickname || user?.name || 'Host',
      voting_enabled: votingEnabled,
      organizer_id: ownerId,
      submitted_by: ownerId,
      status: 'pending'
    }
  ]).select('id').single();

  if (error) {
    showToast('ERROR CREATING EVENT', error.message, '⚠️');
    return;
  }

  // After creating an event, take the organizer to their dashboard so they see it straight away.
  const addContestantsPrompt = votingEnabled && isPageantry();
  if (addContestantsPrompt && createdEvent?.id) {
    localStorage.setItem('tl_contestant_prompt', JSON.stringify({ id: createdEvent.id, name }));
  }
  sessionStorage.setItem('cv_flash_toast', JSON.stringify({
    tag: 'EVENT CREATED',
    msg: addContestantsPrompt
      ? `"${name}" was submitted. Add contestant details below to start e-voting.`
      : `"${name}" was submitted and will appear on Discover once an admin approves it.`,
    icon: '🎉'
  }));

  window.location.href = 'organizer_dashboard.html';
});

window.goToCategory = goToCategory;
window.addTierRow = addTierRow;
window.logout = logout;

renderSidebarNav();

// Show the Admin menu section to admins.
TagLineAdminNav.attach(supabaseClient);

// E-voting question: shown only when the category is Pageantry & Award Night.
function isPageantry() {
  const sel = document.getElementById('eventCategory');
  return !!sel && sel.value === 'Pageantry & Award Night';
}
function syncEvotingField() {
  const field = document.getElementById('evotingField');
  if (!field) return;
  const show = isPageantry();
  field.style.display = show ? '' : 'none';
  if (!show) {
    const no = document.querySelector('input[name="evoting"][value="no"]');
    if (no) no.checked = true;
  }
}
document.getElementById('eventCategory')?.addEventListener('change', syncEvotingField);
syncEvotingField();
