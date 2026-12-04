const SUPABASE_URL = 'https://ylbqwgigsvdrglgjcpyu.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InlsYnF3Z2lnc3ZkcmdsZ2pjcHl1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTI2NDQ1OTUsImV4cCI6MjEwODIyMDU5NX0.VjhL9UjElDZTdyjM3tX7qnk-8U_Qgrehq6yxkeVLELw';
const supabaseClient = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

let events = [];

// Follows live in Supabase (see follows.js), keyed by the organizer's profile id
let followsUser = null;
try {
  followsUser = JSON.parse(localStorage.getItem('cv_user') || 'null');
} catch (e) {}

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

function escAttr(s) {
  return String(s ?? '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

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

function applyUrlCategoryFilter() {
  const urlCategory = new URLSearchParams(window.location.search).get('category');
  const catSelect = document.getElementById('category');
  if (urlCategory && catSelect) {
    const exists = Array.from(catSelect.options).some(opt => opt.value === urlCategory);
    if (exists) {
      catSelect.value = urlCategory;
    }
  }
}

function selectCategoryFromSidebar(catValue) {
  const catSelect = document.getElementById('category');
  if (catSelect) {
    catSelect.value = catValue;
    renderEvents();
    document.getElementById('eventGrid')?.scrollIntoView({ behavior: 'smooth' });
  }
  setDrawerOpen(false);
}

function scrollToEvents() {
  document.getElementById('eventGrid')?.scrollIntoView({ behavior: 'smooth' });
}

function renderSidebarNav() {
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
      <button type="button" class="side-link" onclick="selectCategoryFromSidebar('Music & Nightlife')">🎵 Music &amp; Nightlife</button>
      <button type="button" class="side-link" onclick="selectCategoryFromSidebar('Comedy')">🎤 Comedy</button>
      <button type="button" class="side-link" onclick="selectCategoryFromSidebar('Game Fest/Tournament')">🎮 Gaming</button>
      <button type="button" class="side-link" onclick="selectCategoryFromSidebar('Campus Carnival')">🎪 Campus Carnival</button>
    </div>
  `;

  if (!user) {
    nav.innerHTML = `
      <div class="nav-group">
        <div class="nav-label">Explore</div>
        <a href="index.html" class="active">✦ Discover</a>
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
      <a href="index.html" class="active">✦ Discover</a>
      <a href="ticket.html">🎟️ My Tickets</a>
      <a href="organizers.html">⭐ Organizers</a>
    </div>
    ${categoryShortcuts}
    ${hostSection}
    <div class="nav-group">
      <div class="nav-label">Account</div>
      <a href="#" onclick="logout()" class="logout-btn">Logout (${esc(user.nickname || user.name || 'User')})</a>
    </div>
  `;
}

function logout() {
  localStorage.removeItem('cv_user');
  supabaseClient.auth.signOut();
  sessionStorage.setItem('cv_flash_toast', JSON.stringify({
    tag: 'AUTHENTICATION',
    msg: 'Logged out successfully.',
    icon: '🔒'
  }));
  window.location.href = 'login.html';
}

async function fetchEventsFromSupabase() {
  const { data, error } = await supabaseClient.from('events').select('*');
  if (error) {
    console.error('Error fetching events:', error);
  } else {
    events = data || [];
    renderEvents();
    await loadFollows();
    renderEvents();
  }
}

async function loadFollows() {
  if (!followsUser) return;
  const ok = await TLFollows.load(supabaseClient, followsUser);
  if (!ok) return;
  // name -> organizer ids, so follows saved by older versions can be moved over
  const nameToIds = {};
  const add = (n, id) => {
    if (!n || !id) return;
    (nameToIds[n] = nameToIds[n] || []);
    if (!nameToIds[n].includes(id)) nameToIds[n].push(id);
  };
  const { data: profs } = await supabaseClient.from('profiles').select('id, nickname').eq('role', 'organizer');
  (profs || []).forEach(p => add(p.nickname, p.id));
  events.forEach(e => add(e.organizer, e.submitted_by));
  await TLFollows.migrateLegacy(supabaseClient, followsUser, nameToIds);
}

function niceDate(d) {
  if (!d) return 'Date TBA';
  return new Date(d + 'T12:00:00').toLocaleDateString('en-NG', { day: 'numeric', month: 'short', year: 'numeric' });
}

function money(n) {
  return Number(n) === 0 ? 'Free' : '₦' + Number(n).toLocaleString('en-NG');
}

function isPastEvent(eventDateStr) {
  if (!eventDateStr) return false;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const eventDate = new Date(eventDateStr + 'T23:59:59');
  return eventDate < today;
}

function renderEvents() {
  let user = null;
  try {
    user = JSON.parse(localStorage.getItem('cv_user') || 'null');
  } catch (e) {
    user = null;
  }

  const q = (document.getElementById('search').value || '').toLowerCase();
  const c = document.getElementById('campus').value;
  const k = document.getElementById('category').value;

  const list = events.filter(e =>
    (c === 'all' || e.campus === c) &&
    (k === 'all' || e.category === k) &&
    [e.name, e.campus, e.category, e.organizer, e.venue].join(' ').toLowerCase().includes(q)
  );

  document.getElementById('count').textContent = list.length + ' events';
  const grid = document.getElementById('eventGrid');
  grid.innerHTML = '';

  if (!list.length) {
    grid.innerHTML = '<div class="empty">No events found matching your filter.</div>';
    return;
  }

  list.forEach(e => {
    const orgId = e.submitted_by || '';
    const f = TLFollows.has(orgId);
    const canFollow = orgId && !(user && orgId === user.id);
    const isPast = isPastEvent(e.date);
    const d = document.createElement('article');
    d.className = 'card';

    const actionArea = user ? `
      <div class="actions">
        ${canFollow ? `<button type="button" class="secondary" onclick="toggleFollow('${esc(escAttr(orgId))}', '${esc(escAttr(e.organizer))}')">${f ? 'Following' : '＋ Follow'}</button>` : ''}
        <button type="button" onclick="eventDetails('${esc(escAttr(e.id))}')">${isPast ? 'View Pass' : 'View event'}</button>
      </div>
    ` : `
      <button type="button" class="auth-gate-btn" onclick="window.location.href='login.html'">
        🔐 Login or create account first
      </button>
    `;

    d.innerHTML = `
      <div class="poster"><span>${esc(e.name)}</span></div>
      <div class="cardbody">
        <div class="meta">
          <span>📍 ${esc(e.campus)}</span>
          <span>•</span>
          <span>📅 ${niceDate(e.date)}</span>
          <span class="tag ${isPast ? 'past-tag' : 'active-tag'}">${isPast ? 'PAST EVENT' : 'UPCOMING'}</span>
        </div>
        <h3>${esc(e.name)}</h3>
        <p class="desc">${esc(e.desc || 'Discover this event.')}</p>
        <div class="meta"><span class="tag">${esc(e.category)}</span><span>By ${esc(e.organizer)}</span></div>
        <div class="cardfoot">
          <span class="price">${money(e.price)}</span>
          ${actionArea}
        </div>
      </div>`;
    grid.appendChild(d);
  });
}

function newTicketId() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const buf = new Uint32Array(8);
  crypto.getRandomValues(buf);
  return 'TL-' + Array.from(buf, n => chars[n % chars.length]).join('');
}

async function toggleFollow(orgId, name) {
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

  const r = await TLFollows.toggle(supabaseClient, user, orgId);
  if (!r.ok) {
    showToast('FOLLOW FAILED', r.error, '⚠️');
    return;
  }
  showToast(r.following ? 'ORGANIZER FOLLOWED' : 'ORGANIZER UNFOLLOWED',
    r.following ? `You are now following ${name}` : `You unfollowed ${name}`,
    r.following ? '⭐' : '👥');
  renderEvents();
}

function eventDetails(id) {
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

  const e = events.find(x => String(x.id) === String(id));
  if (!e) return;

  const isPast = isPastEvent(e.date);

  document.getElementById('modalContent').innerHTML = `
    <div class="eyebrow">${esc(e.category)} • ${isPast ? 'PAST EVENT' : 'UPCOMING'}</div>
    <h2>${esc(e.name)}</h2>
    <p class="modal-desc">${esc(e.desc || '')}</p>
    <div class="box modal-info-box">
      <p>
        📍 <strong>Venue:</strong> ${esc(e.venue)}<br>
        🎓 <strong>Location:</strong> ${esc(e.campus)}<br>
        📅 <strong>Date:</strong> ${niceDate(e.date)}<br>
        👤 <strong>Organizer:</strong> ${esc(e.organizer)}
      </p>
    </div>
    ${isPast
      ? `<button type="button" disabled class="modal-cta disabled-pass">⌛ Event Has Ended</button>`
      : `<button type="button" class="modal-cta" onclick="showTierSelection('${esc(escAttr(e.id))}')">🎟️ Claim Ticket Pass</button>`
    }`;
  document.getElementById('modal').classList.remove('hidden');
}

function showTierSelection(eventId) {
  const e = events.find(x => String(x.id) === String(eventId));
  if (!e) return;

  let tiers = e.tiers;
  if (typeof tiers === 'string') {
    try { tiers = JSON.parse(tiers); } catch (err) { tiers = null; }
  }

  if (!tiers || !tiers.length) {
    tiers = [{ name: 'Regular Pass', price: e.price || 0 }];
  }

  const tierOptionsHTML = tiers.map((t, idx) => `
    <label class="tier-option">
      <div>
        <input type="radio" name="selectedTier" value="${esc(idx)}" ${idx === 0 ? 'checked' : ''}>
        <strong>${esc(t.name)}</strong>
      </div>
      <span class="tier-price">${money(t.price)}</span>
    </label>
  `).join('');

  document.getElementById('modalContent').innerHTML = `
    <h2>Select Package / Table Tier</h2>
    <p class="modal-sub">Choose your pass or table tier for <strong>${esc(e.name)}</strong>:</p>

    <form onsubmit="confirmTierTicket(event, '${esc(escAttr(e.id))}')">
      <div class="tier-list">
        ${tierOptionsHTML}
      </div>
      <button type="submit" class="modal-cta">Confirm &amp; Claim Pass</button>
    </form>
  `;
}

async function confirmTierTicket(eventObj, eventId) {
  eventObj.preventDefault();
  const user = JSON.parse(localStorage.getItem('cv_user') || 'null');
  const e = events.find(x => String(x.id) === String(eventId));

  let tiers = e.tiers;
  if (typeof tiers === 'string') {
    try { tiers = JSON.parse(tiers); } catch (err) { tiers = null; }
  }
  if (!tiers || !tiers.length) {
    tiers = [{ name: 'Regular Pass', price: e.price || 0 }];
  }

  const selectedIndex = document.querySelector('input[name="selectedTier"]:checked')?.value || 0;
  const chosenTier = tiers[selectedIndex] || tiers[0];

  const ticketId = newTicketId();

  const { error } = await supabaseClient.from('tickets').insert([
    {
      id: ticketId,
      event_id: eventId,
      user_id: user.id,
      user_name: user.name || user.nickname || 'Attendee',
      tier_name: chosenTier.name,
      price: chosenTier.price,
      status: 'valid'
    }
  ]);

  if (error) {
    showToast('BOOKING ERROR', error.message, '⚠️');
    return;
  }

  const localTickets = JSON.parse(localStorage.getItem('cv_tickets') || '[]');
  localTickets.push({
    id: ticketId,
    user_id: user.id,
    name: e.name + ' (' + chosenTier.name + ')',
    date: e.date,
    venue: e.venue,
    campus: e.campus,
    tier_name: chosenTier.name,
    price: chosenTier.price,
    status: 'valid'
  });
  localStorage.setItem('cv_tickets', JSON.stringify(localTickets));

  closeModal();
  showToast('PASS RESERVED', `Pass generated for ${chosenTier.name}! Ref: ${ticketId}`, '🎟️');
}

function closeModal() {
  document.getElementById('modal').classList.add('hidden');
}

window.scrollToEvents = scrollToEvents;
window.selectCategoryFromSidebar = selectCategoryFromSidebar;
window.logout = logout;
window.renderEvents = renderEvents;
window.toggleFollow = toggleFollow;
window.eventDetails = eventDetails;
window.showTierSelection = showTierSelection;
window.confirmTierTicket = confirmTierTicket;
window.closeModal = closeModal;

renderSidebarNav();
applyUrlCategoryFilter();
fetchEventsFromSupabase();
