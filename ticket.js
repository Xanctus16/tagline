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

// 1. Route Security Check
let user = null;
try {
  user = JSON.parse(localStorage.getItem('cv_user') || 'null');
} catch (e) {
  user = null;
}

if (!user) {
  window.location.href = 'login.html';
}

const SUPABASE_URL = 'https://ylbqwgigsvdrglgjcpyu.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InlsYnF3Z2lnc3ZkcmdsZ2pjcHl1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTI2NDQ1OTUsImV4cCI6MjEwODIyMDU5NX0.VjhL9UjElDZTdyjM3tX7qnk-8U_Qgrehq6yxkeVLELw';
const supabaseClient = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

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
  const nav = document.getElementById('navLinks');
  if (!nav || !user) return;

  const isOrganizer = user.role === 'organizer' || user.is_organizer === true;
  const categoryShortcuts = `
    <div class="nav-group">
      <div class="nav-label">Vibes &amp; Categories</div>
      <button type="button" class="side-link" onclick="goToCategory('Music & Nightlife')">🎵 Music &amp; Nightlife</button>
      <button type="button" class="side-link" onclick="goToCategory('Comedy')">🎤 Comedy</button>
      <button type="button" class="side-link" onclick="goToCategory('Game Fest/Tournament')">🎮 Gaming</button>
      <button type="button" class="side-link" onclick="goToCategory('Campus Carnival')">🎪 Campus Carnival</button>
    </div>
  `;

  const hostSection = isOrganizer ? `
    <div class="nav-group">
      <div class="nav-label">Host Tools</div>
      <a href="organizer_dashboard.html">📊 My Dashboard</a>
      <a href="organizer.html">＋ Create Event</a>
      <a href="verify.html">🔍 Scan Tickets</a>
    </div>
  ` : '';

  nav.innerHTML = `
    <div class="nav-group">
      <div class="nav-label">Explore</div>
      <a href="index.html">✦ Discover</a>
      <a href="tickets.html" class="active">🎟️ My Tickets</a>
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
  window.location.href = 'index.html';
}

function niceDate(d) {
  if (!d) return 'Date TBA';
  return new Date(d + 'T12:00:00').toLocaleDateString('en-NG', { day: 'numeric', month: 'short', year: 'numeric' });
}

function money(n) {
  return Number(n) === 0 ? 'Free' : '₦' + Number(n).toLocaleString('en-NG');
}

function ticketBelongsToUser(ticket, currentUser) {
  if (!currentUser || !ticket) return false;
  if (ticket.user_id && currentUser.id) {
    return String(ticket.user_id) === String(currentUser.id);
  }
  if (ticket.user_email && currentUser.email) {
    return String(ticket.user_email).toLowerCase() === String(currentUser.email).toLowerCase();
  }
  return false;
}

function openTicketPass(ticketId) {
  window.location.href = 'ticket.html?id=' + encodeURIComponent(ticketId);
}

async function renderTickets() {
  const box = document.getElementById('ticketList');
  if (!box || !user) return;
  box.innerHTML = '<div class="empty">Loading your passes...</div>';

  const params = new URLSearchParams(window.location.search);
  const requestedId = params.get('id');

  const rawLocal = JSON.parse(localStorage.getItem('cv_tickets') || '[]');
  const localTickets = Array.isArray(rawLocal) ? rawLocal.filter(t => ticketBelongsToUser(t, user)) : [];

  let dbTickets = [];
  if (user && user.id) {
    let query = supabaseClient
      .from('tickets')
      .select('*, events(*)')
      .eq('user_id', user.id);

    if (requestedId) {
      query = query.eq('id', requestedId);
    }

    const { data, error } = await query;

    if (!error && data) {
      dbTickets = data
        .filter(t => !t.user_id || String(t.user_id) === String(user.id))
        .map(t => ({
          id: t.id,
          user_id: t.user_id,
          name: t.events ? t.events.name : (t.tier_name ? `Event Pass (${t.tier_name})` : 'Event Pass'),
          date: t.events ? t.events.date : '',
          venue: t.events ? t.events.venue : 'Venue TBA',
          campus: t.events ? t.events.campus : '',
          tier_name: t.tier_name || 'Regular Pass',
          price: t.price || 0,
          status: t.status || 'valid'
        }));
    }
  }

  const combinedMap = new Map();
  localTickets.forEach(t => combinedMap.set(t.id, t));
  dbTickets.forEach(t => combinedMap.set(t.id, t));

  let finalTickets = Array.from(combinedMap.values());
  if (requestedId) {
    finalTickets = finalTickets.filter(t => String(t.id) === String(requestedId));
  }

  if (!finalTickets.length) {
    box.innerHTML = '<div class="empty">No passes or tables booked yet. Check out events on the <a href="index.html" class="empty-link">Discover</a> page!</div>';
    return;
  }

  box.innerHTML = finalTickets.slice().reverse().map(t => `
    <div class="ticket" onclick="openTicketPass('${esc(escAttr(t.id))}')">
      <div class="ticketlogo">
        <span>TAGLINE / ENTRY PASS</span>
        <span class="badge ${t.status === 'used' ? 'used' : 'valid'}">${t.status === 'used' ? 'USED' : 'VALID'}</span>
      </div>
      <h2 class="ticket-title">${esc(t.name)}</h2>
      <div class="tier-badge">🏷️ ${esc(t.tier_name || 'Regular Pass')} • ${money(t.price || 0)}</div>
      <p class="ticket-meta">
        📅 ${niceDate(t.date)}<br>
        📍 ${esc(t.venue)}<br>
        🎓 ${esc(t.campus)}<br>
        Reference Code: <strong>${esc(t.id)}</strong>
      </p>
    </div>`).join('');
}

window.goToCategory = goToCategory;
window.logout = logout;
window.openTicketPass = openTicketPass;

renderSidebarNav();
renderTickets();