const SUPABASE_URL = 'https://ylbqwgigsvdrglgjcpyu.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InlsYnF3Z2lnc3ZkcmdsZ2pjcHl1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTI2NDQ1OTUsImV4cCI6MjEwODIyMDU5NX0.VjhL9UjElDZTdyjM3tX7qnk-8U_Qgrehq6yxkeVLELw';
const supabaseClient = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

let organizersList = [];
let allEventsList = [];

let currentUser = null;
try {
  currentUser = JSON.parse(localStorage.getItem('cv_user') || 'null');
} catch (e) {
  currentUser = null;
}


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
  currentUser = user;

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

  if (!user) {
    nav.innerHTML = `
      <div class="nav-group">
        <div class="nav-label">Explore</div>
        <a href="index.html">✦ Discover</a>
        <a href="organizers.html" class="active">⭐ Organizers</a>
      </div>
      ${categoryShortcuts}
      <div class="nav-group">
        <div class="nav-label">Account</div>
        <a href="login.html" class="logout-btn">🔐 Login / Sign Up</a>
      </div>
    `;
    return;
  }

  const isOrganizer = user.role === 'organizer' || user.is_organizer === true;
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
      <a href="index.html">✦ Discover</a>
      <a href="ticket.html">🎟️ My Tickets</a>
      <a href="organizers.html" class="active">⭐ Organizers</a>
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

function newTicketId() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const buf = new Uint32Array(8);
  crypto.getRandomValues(buf);
  return 'TL-' + Array.from(buf, n => chars[n % chars.length]).join('');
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

async function loadData() {
  const { data: eventsData } = await supabaseClient.from('events').select('*');
  allEventsList = eventsData || [];

  const { data: profilesData } = await supabaseClient.from('profiles').select('*').eq('role', 'organizer');

  // Organizers are keyed by profile id. Events belong to an organizer through submitted_by.
  const map = new Map();
  const nameToIds = {};
  const addName = (n, id) => {
    if (!n || !id) return;
    (nameToIds[n] = nameToIds[n] || []);
    if (!nameToIds[n].includes(id)) nameToIds[n].push(id);
  };

  (profilesData || []).forEach(p => {
    const nm = p.nickname || p.name || 'Organizer';
    map.set(p.id, {
      key: p.id,
      id: p.id,
      name: nm,
      verified: p.verified !== false,
      bio: p.bio || 'Official Event Host on TagLine.',
      handle: '@' + nm.toLowerCase().replace(/\s+/g, '')
    });
    addName(nm, p.id);
  });

  allEventsList.forEach(e => {
    addName(e.organizer, e.submitted_by);
    // Events without a listed owner still get a card (read-only, cannot be followed)
    if (e.organizer && !(e.submitted_by && map.has(e.submitted_by))) {
      const k = 'name:' + e.organizer;
      if (!map.has(k)) {
        map.set(k, {
          key: k,
          id: null,
          name: e.organizer,
          verified: true,
          bio: 'Verified Event Organizer on TagLine.',
          handle: '@' + e.organizer.toLowerCase().replace(/\s+/g, '')
        });
      }
    }
  });

  organizersList = Array.from(map.values());
  filterOrganizers();

  if (currentUser) {
    const ok = await TLFollows.load(supabaseClient, currentUser);
    if (ok) {
      await TLFollows.migrateLegacy(supabaseClient, currentUser, nameToIds);
      filterOrganizers();
    }
  }
}

function eventsOf(o) {
  return allEventsList.filter(e => o.id ? e.submitted_by === o.id : (!e.submitted_by || !map_has(e.submitted_by)) && e.organizer === o.name);
}
function map_has(id) { return organizersList.some(o => o.id === id); }
function orgKeyOfEvent(e) {
  return e.submitted_by && map_has(e.submitted_by) ? e.submitted_by : 'name:' + e.organizer;
}

function filterOrganizers() {
  const q = (document.getElementById('searchInput').value || '').toLowerCase();
  const grid = document.getElementById('organizerGrid');
  grid.innerHTML = '';

  const list = organizersList.filter(o => o.name.toLowerCase().includes(q) || o.handle.toLowerCase().includes(q));

  if (!list.length) {
    grid.innerHTML = '<div class="empty">No organizers found matching your search.</div>';
    return;
  }

  list.forEach(o => {
    const orgEvents = eventsOf(o);
    const isFollowing = TLFollows.has(o.id);
    const isSelf = !!(currentUser && o.id === currentUser.id);

    const card = document.createElement('div');
    card.className = 'org-card';
    card.onclick = (e) => {
      if (!e.target.classList.contains('follow-btn')) {
        openOrganizerProfile(o.key);
      }
    };

    card.innerHTML = `
      <div class="org-card-top">
        <div class="avatar">${esc(o.name.charAt(0).toUpperCase())}</div>
        <div>
          <h3>${esc(o.name)}</h3>
          <span class="verified-badge">✔ Verified Organizer ✦</span>
        </div>
      </div>
      <p class="org-bio">${esc(o.bio)}</p>
      <div class="stats-row">
        <span>Hosted: <strong>${esc(orgEvents.length)} Events</strong></span>
        <span class="stats-hint">Tap to view profile →</span>
      </div>
      ${o.id && !isSelf ? `<button type="button" class="follow-btn ${isFollowing ? 'secondary' : ''}" onclick="event.stopPropagation(); toggleFollow('${esc(escAttr(o.id))}', '${esc(escAttr(o.name))}')">
        ${isFollowing ? '✓ Following' : '＋ Follow Host'}
      </button>` : ''}
    `;
    grid.appendChild(card);
  });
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
  filterOrganizers();
}

function openOrganizerProfile(orgKey) {
  const o = organizersList.find(x => x.key === orgKey);
  if (!o) return;

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const orgEvents = eventsOf(o);
  const upcoming = orgEvents.filter(e => new Date(e.date + 'T23:59:59') >= today);
  const past = orgEvents.filter(e => new Date(e.date + 'T23:59:59') < today);

  document.getElementById('modalContent').innerHTML = `
    <div class="profile-header">
      <div class="profile-avatar">${esc(o.name.charAt(0).toUpperCase())}</div>
      <div>
        <h2>${esc(o.name)}</h2>
        <span class="verified-badge">✔ Verified Organizer ✦</span>
        <p class="profile-handle">${esc(o.handle)}</p>
      </div>
    </div>
    <p class="profile-bio">${esc(o.bio)}</p>

    <div class="tab-bar">
      <button type="button" class="tab-btn active" id="tabUpcoming" onclick="switchTab('upcoming')">Upcoming / Live (${esc(upcoming.length)})</button>
      <button type="button" class="tab-btn" id="tabPast" onclick="switchTab('past')">Past Events (${esc(past.length)})</button>
    </div>

    <div id="eventsContainer"></div>
  `;

  window.currentOrgUpcoming = upcoming;
  window.currentOrgPast = past;

  document.getElementById('modal').classList.remove('hidden');
  switchTab('upcoming');
}

function switchTab(type) {
  const container = document.getElementById('eventsContainer');
  const tabUpcoming = document.getElementById('tabUpcoming');
  const tabPast = document.getElementById('tabPast');

  if (type === 'upcoming') {
    tabUpcoming.classList.add('active');
    tabPast.classList.remove('active');

    if (!window.currentOrgUpcoming.length) {
      container.innerHTML = '<div class="empty">No upcoming events scheduled right now.</div>';
      return;
    }

    container.innerHTML = window.currentOrgUpcoming.map(e => `
      <div class="event-mini-card">
        <div>
          <h4>${esc(e.name)}</h4>
          <p>📍 ${esc(e.venue || e.campus)} • 📅 ${niceDate(e.date)}</p>
        </div>
        <button type="button" class="mini-action-btn" onclick="eventDetails('${esc(escAttr(e.id))}')">View Event</button>
      </div>
    `).join('');
  } else {
    tabPast.classList.add('active');
    tabUpcoming.classList.remove('active');

    if (!window.currentOrgPast.length) {
      container.innerHTML = '<div class="empty">No past events recorded.</div>';
      return;
    }

    container.innerHTML = window.currentOrgPast.map(e => `
      <div class="event-mini-card past-card">
        <div>
          <h4>${esc(e.name)}</h4>
          <p>📍 ${esc(e.venue || e.campus)} • 📅 ${niceDate(e.date)}</p>
        </div>
        <button type="button" class="secondary mini-action-btn" onclick="eventDetails('${esc(escAttr(e.id))}')">View Pass</button>
      </div>
    `).join('');
  }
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

  const e = allEventsList.find(x => String(x.id) === String(id));
  if (!e) return;

  const isPast = isPastEvent(e.date);

  document.getElementById('modalContent').innerHTML = `
    <div class="back-row">
      <button type="button" class="secondary back-btn" onclick="openOrganizerProfile('${esc(escAttr(orgKeyOfEvent(e)))}')">← Back to Profile</button>
    </div>
    <div class="modal-eyebrow">${esc(e.category)} • ${isPast ? 'PAST EVENT' : 'UPCOMING'}</div>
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
}

function showTierSelection(eventId) {
  const e = allEventsList.find(x => String(x.id) === String(eventId));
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
    <div class="back-row">
      <button type="button" class="secondary back-btn" onclick="eventDetails('${esc(escAttr(e.id))}')">← Back to Event Details</button>
    </div>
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
  const e = allEventsList.find(x => String(x.id) === String(eventId));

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

window.goToCategory = goToCategory;
window.logout = logout;
window.filterOrganizers = filterOrganizers;
window.toggleFollow = toggleFollow;
window.openOrganizerProfile = openOrganizerProfile;
window.switchTab = switchTab;
window.eventDetails = eventDetails;
window.showTierSelection = showTierSelection;
window.confirmTierTicket = confirmTierTicket;
window.closeModal = closeModal;

renderSidebarNav();
loadData();
