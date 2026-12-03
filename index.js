const SUPABASE_URL = 'https://ylbqwgigsvdrglgjcpyu.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InlsYnF3Z2lnc3ZkcmdsZ2pjcHl1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTI2NDQ1OTUsImV4cCI6MjEwODIyMDU5NX0.VjhL9UjElDZTdyjM3tX7qnk-8U_Qgrehq6yxkeVLELw';
const supabaseClient = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

let events = [];
let isLoadingEvents = true;
let fetchErrorMessage = '';
let lastFocusedElement = null;
let authSession = null;
let verifiedProfile = null;
let authReady = false;

function readStorageJson(storage, key, fallback = null) {
  if (!storage || !key) return fallback;
  try {
    const raw = storage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed ?? fallback;
  } catch (e) {
    return fallback;
  }
}

function writeStorageJson(storage, key, value) {
  if (!storage || !key) return false;
  try {
    storage.setItem(key, JSON.stringify(value));
    return true;
  } catch (e) {
    return false;
  }
}

function readCachedUserFallback() {
  const cached = readStorageJson(localStorage, 'cv_user', null);
  if (!cached || typeof cached !== 'object') return null;
  return cached;
}

function getAuthenticatedUserId() {
  return authSession?.user?.id || null;
}

function getCurrentUserForDisplay() {
  if (authSession?.user) {
    const cached = readCachedUserFallback();
    const sameUser = cached && String(cached.id) === String(authSession.user.id);
    return {
      id: authSession.user.id,
      email: authSession.user.email || '',
      role: verifiedProfile?.role || (sameUser ? cached.role : 'user') || 'user',
      nickname: verifiedProfile?.nickname || (sameUser ? cached.nickname : '') || '',
      name: verifiedProfile?.name || (sameUser ? cached.name : '') || '',
      campus: verifiedProfile?.campus || (sameUser ? cached.campus : '') || ''
    };
  }
  return null;
}

function hasVerifiedOrganizerRole() {
  if (!authSession?.user) return false;
  if (verifiedProfile && typeof verifiedProfile.role === 'string') {
    return verifiedProfile.role === 'organizer';
  }
  const cached = readCachedUserFallback();
  return Boolean(cached && String(cached.id) === String(authSession.user.id) && cached.role === 'organizer');
}

async function refreshAuthSession() {
  try {
    const { data, error } = await supabaseClient.auth.getSession();
    if (error) {
      authSession = null;
      verifiedProfile = null;
      authReady = true;
      return null;
    }

    authSession = data?.session || null;

    if (!authSession?.user) {
      verifiedProfile = null;
      authReady = true;
      return null;
    }

    const { data: profileRow, error: profileErr } = await supabaseClient
      .from('profiles')
      .select('id, role, nickname, name, campus, verified')
      .eq('id', authSession.user.id)
      .maybeSingle();

    if (!profileErr && profileRow) {
      verifiedProfile = profileRow;
      writeStorageJson(localStorage, 'cv_user', {
        id: profileRow.id,
        role: profileRow.role || 'user',
        nickname: profileRow.nickname || '',
        name: profileRow.name || '',
        campus: profileRow.campus || '',
        verified: profileRow.verified === true
      });
    } else {
      verifiedProfile = null;
    }
  } catch (e) {
    authSession = null;
    verifiedProfile = null;
  }

  authReady = true;
  return authSession;
}

function getFollowsStorageKey() {
  const uid = getAuthenticatedUserId();
  return uid ? `cv_follows_${uid}` : 'cv_follows_guest';
}

function loadFollowsFromStorage() {
  const key = getFollowsStorageKey();
  const parsed = readStorageJson(localStorage, key, null);
  if (Array.isArray(parsed)) return parsed.map(String);

  if (!getAuthenticatedUserId()) {
    const legacy = readStorageJson(localStorage, 'cv_follows', []);
    return Array.isArray(legacy) ? legacy.map(String) : [];
  }
  return [];
}

let follows = loadFollowsFromStorage();

// Mobile Sidebar Drawer Toggle
const menuToggle = document.getElementById('menuToggle');
const sidebarEl = document.getElementById('sidebar');
const drawerBackdrop = document.getElementById('drawerBackdrop');

function setDrawerOpen(open) {
  if (!sidebarEl || !drawerBackdrop) return;
  const isOpen = Boolean(open);
  sidebarEl.classList.toggle('active', isOpen);
  drawerBackdrop.classList.toggle('active', isOpen);
  document.body.classList.toggle('drawer-open', isOpen);
  if (menuToggle) {
    menuToggle.textContent = isOpen ? '✕' : '☰';
    menuToggle.setAttribute('aria-expanded', String(isOpen));
  }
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

function normalizeToken(val) {
  return String(val ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

function showToast(badgeText, title, icon = '✦') {
  let container = document.getElementById('toastContainer');
  if (!container) {
    container = document.createElement('div');
    container.id = 'toastContainer';
    container.className = 'cv-toast-container';
    container.setAttribute('aria-live', 'polite');
    document.body.appendChild(container);
  }

  const now = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const toast = document.createElement('div');
  toast.className = 'cv-toast';
  toast.setAttribute('role', 'status');

  toast.innerHTML = `
    <div class="cv-toast-icon" aria-hidden="true">${esc(icon)}</div>
    <div class="cv-toast-content">
      <div class="cv-toast-tag">${esc(badgeText)}</div>
      <div class="cv-toast-title">${esc(title)}</div>
      <div class="cv-toast-time">${esc(now)}</div>
    </div>
    <button type="button" class="cv-toast-close" aria-label="Dismiss notification" onclick="this.parentElement.remove()">×</button>
  `;

  container.appendChild(toast);

  setTimeout(() => {
    toast.style.animation = 'slideOut 0.3s forwards';
    setTimeout(() => toast.remove(), 300);
  }, 5000);
}

const pendingToast = readStorageJson(sessionStorage, 'cv_flash_toast', null);
if (pendingToast && pendingToast.msg) {
  showToast(pendingToast.tag || 'NOTICE', pendingToast.msg, pendingToast.icon || '✦');
}
try {
  sessionStorage.removeItem('cv_flash_toast');
} catch (e) {}

function applyUrlCategoryFilter() {
  const urlCategory = new URLSearchParams(window.location.search).get('category');
  const catSelect = document.getElementById('category');
  if (!urlCategory || !catSelect) return;

  const targetNorm = normalizeToken(urlCategory);
  if (!targetNorm) return;

  const matchedOption = Array.from(catSelect.options).find(opt => {
    if (!opt.value || opt.value === 'all') return false;
    return (
      opt.value.toLowerCase() === urlCategory.trim().toLowerCase() ||
      normalizeToken(opt.value) === targetNorm ||
      normalizeToken(opt.textContent) === targetNorm
    );
  });

  if (matchedOption) {
    catSelect.value = matchedOption.value;
  }
}

function selectCategoryFromSidebar(catValue) {
  const catSelect = document.getElementById('category');
  if (catSelect) {
    const targetNorm = normalizeToken(catValue);
    const matchedOption = Array.from(catSelect.options).find(
      opt => opt.value === catValue || normalizeToken(opt.value) === targetNorm
    );
    catSelect.value = matchedOption ? matchedOption.value : catValue;
    renderEvents();
    document.getElementById('eventGrid')?.scrollIntoView({ behavior: 'smooth' });
  }
  setDrawerOpen(false);
}

function scrollToEvents() {
  document.getElementById('eventGrid')?.scrollIntoView({ behavior: 'smooth' });
}

function renderSidebarNav() {
  const nav = document.getElementById('navLinks');
  if (!nav) return;

  const displayUser = getCurrentUserForDisplay();
  const isOrganizer = hasVerifiedOrganizerRole();
  const currentPage = (window.location.pathname.split('/').pop() || 'index.html').toLowerCase();
  const isDiscoverActive = currentPage === '' || currentPage === 'index.html';

  const categoryShortcuts = `
    <div class="nav-group">
      <div class="nav-label">Vibes &amp; Categories</div>
      <button type="button" class="side-link" onclick="selectCategoryFromSidebar('Music & Nightlife')">🎵 Music &amp; Nightlife</button>
      <button type="button" class="side-link" onclick="selectCategoryFromSidebar('Comedy')">🎤 Comedy</button>
      <button type="button" class="side-link" onclick="selectCategoryFromSidebar('Game Fest/Tournament')">🎮 Gaming</button>
      <button type="button" class="side-link" onclick="selectCategoryFromSidebar('Campus Carnival')">🎪 Campus Carnival</button>
    </div>
  `;

  if (!displayUser) {
    nav.innerHTML = `
      <div class="nav-group">
        <div class="nav-label">Explore</div>
        <a href="index.html" class="${isDiscoverActive ? 'active' : ''}" ${isDiscoverActive ? 'aria-current="page"' : ''}>✦ Discover</a>
        <a href="organizers.html" class="${currentPage === 'organizers.html' ? 'active' : ''}">⭐ Organizers</a>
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
      <a href="organizer_dashboard.html" class="${currentPage === 'organizer_dashboard.html' ? 'active' : ''}">📊 My Dashboard</a>
      <a href="organizer.html" class="${currentPage === 'organizer.html' ? 'active' : ''}">+ Create Event</a>
      <a href="verify.html" class="${currentPage === 'verify.html' ? 'active' : ''}">🔍 Scan Tickets</a>
    </div>
  ` : '';

  const userLabel = displayUser.nickname || displayUser.name || displayUser.email || 'User';

  nav.innerHTML = `
    <div class="nav-group">
      <div class="nav-label">Explore</div>
      <a href="index.html" class="${isDiscoverActive ? 'active' : ''}" ${isDiscoverActive ? 'aria-current="page"' : ''}>✦ Discover</a>
      <a href="ticket.html" class="${currentPage === 'ticket.html' ? 'active' : ''}">🎟️ My Tickets</a>
      <a href="organizers.html" class="${currentPage === 'organizers.html' ? 'active' : ''}">⭐ Organizers</a>
    </div>
    ${categoryShortcuts}
    ${hostSection}
    <div class="nav-group">
      <div class="nav-label">Account</div>
      <button type="button" onclick="logout()" class="logout-btn">Logout (${esc(userLabel)})</button>
    </div>
  `;
}

async function logout() {
  try {
    await supabaseClient.auth.signOut();
  } catch (e) {
    // Proceed with local cleanup and redirect
  }
  authSession = null;
  verifiedProfile = null;
  try {
    localStorage.removeItem('cv_user');
  } catch (e) {}
  writeStorageJson(sessionStorage, 'cv_flash_toast', {
    tag: 'AUTHENTICATION',
    msg: 'Logged out successfully.',
    icon: '🔒'
  });
  window.location.href = 'login.html';
}

function getEventTitle(e) {
  return e.title || e.name || 'Untitled Event';
}

function getEventDescription(e) {
  return e.description ?? e.desc ?? 'Discover this event.';
}

function getEventCampus(e) {
  return e.campus_name || e.campus || 'Campus TBA';
}

function getEventOrganizer(e) {
  return e.organizer_name || e.organizer || 'Campus Host';
}

function getEventCategory(e) {
  return e.category || 'Uncategorized';
}

function getEventPrice(e) {
  const raw = e.ticket_price_ngn ?? e.price ?? 0;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
}

function getEventDateValue(e) {
  return e.starts_at || e.date || '';
}

function parseDateSafe(d) {
  if (!d) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(d).trim())) {
    return new Date(`${String(d).trim()}T12:00:00`);
  }
  const dt = new Date(d);
  return Number.isNaN(dt.getTime()) ? null : dt;
}

function sortEventsByDateAsc(list) {
  return [...list].sort((a, b) => {
    const dtA = parseDateSafe(getEventDateValue(a));
    const dtB = parseDateSafe(getEventDateValue(b));
    const timeA = dtA ? dtA.getTime() : Number.MAX_SAFE_INTEGER;
    const timeB = dtB ? dtB.getTime() : Number.MAX_SAFE_INTEGER;
    return timeA - timeB;
  });
}

function matchesCampusFilter(eventCampus, selectedCampus) {
  if (!selectedCampus || selectedCampus === 'all') return true;
  const evNorm = normalizeToken(eventCampus);
  const selNorm = normalizeToken(selectedCampus);
  if (!evNorm || !selNorm) return false;
  return evNorm === selNorm || evNorm.includes(selNorm) || selNorm.includes(evNorm);
}

function matchesCategoryFilter(eventCategory, selectedCategory) {
  if (!selectedCategory || selectedCategory === 'all') return true;
  const evNorm = normalizeToken(eventCategory);
  const selNorm = normalizeToken(selectedCategory);
  if (!evNorm || !selNorm) return false;
  return evNorm === selNorm || evNorm.includes(selNorm);
}

function matchesSearchQuery(e, rawQuery) {
  const trimmed = String(rawQuery ?? '').trim().toLowerCase();
  if (!trimmed) return true;

  const searchableFields = [
    getEventTitle(e),
    e.name,
    e.title,
    getEventDescription(e),
    e.description,
    e.desc,
    getEventCampus(e),
    e.campus_name,
    e.campus,
    getEventCategory(e),
    getEventOrganizer(e),
    e.organizer_name,
    e.organizer,
    e.venue
  ].filter(Boolean);

  const rawHaystack = searchableFields.join(' ').toLowerCase();
  if (rawHaystack.includes(trimmed)) return true;

  const normQuery = normalizeToken(trimmed);
  if (!normQuery) return true;
  const normHaystack = normalizeToken(searchableFields.join(' '));
  return normQuery.split(' ').every(token => normHaystack.includes(token));
}

function renderGridMessage(title, subtitle, actionHtml = '') {
  const grid = document.getElementById('eventGrid');
  if (!grid) return;
  grid.innerHTML = `
    <div class="empty">
      <div><strong>${esc(title)}</strong></div>
      ${subtitle ? `<div class="empty-sub">${esc(subtitle)}</div>` : ''}
      ${actionHtml}
    </div>
  `;
}

async function fetchEventsFromSupabase() {
  isLoadingEvents = true;
  fetchErrorMessage = '';
  renderEvents();

  const { data, error } = await supabaseClient
    .from('events')
    .select('*')
    .eq('status', 'approved');

  isLoadingEvents = false;

  if (error) {
    console.error('Error fetching events:', error);
    fetchErrorMessage = error.message || 'Could not reach the events database.';
    events = [];
    renderEvents();
    showToast('DATABASE ERROR', 'Unable to load events right now.', '⚠️');
    return;
  }

  events = sortEventsByDateAsc(Array.isArray(data) ? data : []);
  renderEvents();
}

function saveLocal() {
  writeStorageJson(localStorage, getFollowsStorageKey(), follows);
}

function niceDate(d) {
  const dt = parseDateSafe(d);
  if (!dt) return 'Date TBA';
  return dt.toLocaleDateString('en-NG', { day: 'numeric', month: 'short', year: 'numeric' });
}

function money(n) {
  return Number(n) === 0 ? 'Free' : '₦' + Number(n).toLocaleString('en-NG');
}

function isPastEvent(eventDateStr) {
  const dt = parseDateSafe(eventDateStr);
  if (!dt) return false;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const endOfEventDay = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate(), 23, 59, 59, 999);
  return endOfEventDay < today;
}

function resetFilters() {
  const searchEl = document.getElementById('search');
  const campusEl = document.getElementById('campus');
  const categoryEl = document.getElementById('category');
  if (searchEl) searchEl.value = '';
  if (campusEl) campusEl.value = 'all';
  if (categoryEl) categoryEl.value = 'all';
  renderEvents();
}

function renderPosterHtml(e) {
  const title = getEventTitle(e);
  const imageUrl = typeof e.image_url === 'string' ? e.image_url.trim() : '';
  const safeUrl = imageUrl && /^(https?:\/\/|\/|\.\/|\.\.\/)/i.test(imageUrl) ? esc(imageUrl) : '';

  if (!safeUrl) {
    return `<div class="poster"><span>${esc(title)}</span></div>`;
  }

  return `
    <div class="poster has-image">
      <img
        class="poster-img"
        src="${safeUrl}"
        alt="${esc(title)} event poster"
        loading="lazy"
        onerror="this.remove(); this.parentElement.classList.remove('has-image');"
      >
      <span>${esc(title)}</span>
    </div>
  `;
}

function renderEvents() {
  const countEl = document.getElementById('count');
  const grid = document.getElementById('eventGrid');
  if (!grid) return;

  if (isLoadingEvents) {
    if (countEl) countEl.textContent = 'Loading…';
    renderGridMessage('Loading approved events…', 'Fetching the latest campus events from Supabase.');
    return;
  }

  if (fetchErrorMessage) {
    if (countEl) countEl.textContent = '0 events';
    renderGridMessage(
      'Unable to load events',
      fetchErrorMessage,
      `<button type="button" class="secondary" onclick="fetchEventsFromSupabase()">↻ Retry</button>`
    );
    return;
  }

  const isAuthenticated = Boolean(getAuthenticatedUserId());
  const q = document.getElementById('search')?.value || '';
  const c = document.getElementById('campus')?.value || 'all';
  const k = document.getElementById('category')?.value || 'all';

  const filtered = events.filter(e =>
    matchesCampusFilter(getEventCampus(e), c) &&
    matchesCategoryFilter(getEventCategory(e), k) &&
    matchesSearchQuery(e, q)
  );

  const list = sortEventsByDateAsc(filtered);

  if (countEl) countEl.textContent = list.length + (list.length === 1 ? ' event' : ' events');
  grid.innerHTML = '';

  if (!list.length) {
    const hasActiveFilters = Boolean(q.trim() || c !== 'all' || k !== 'all');
    renderGridMessage(
      'No approved events found matching your filter.',
      hasActiveFilters
        ? 'Try clearing a filter or searching another keyword.'
        : 'Check back soon for newly approved events.',
      hasActiveFilters
        ? `<button type="button" class="secondary" onclick="resetFilters()">Clear filters</button>`
        : ''
    );
    return;
  }

  list.forEach(e => {
    const organizerVal = getEventOrganizer(e);
    const titleVal = getEventTitle(e);
    const descVal = getEventDescription(e);
    const campusVal = getEventCampus(e);
    const categoryVal = getEventCategory(e);
    const priceVal = getEventPrice(e);
    const dateVal = getEventDateValue(e);

    const f = follows.includes(organizerVal);
    const isPast = isPastEvent(dateVal);
    const d = document.createElement('article');
    d.className = 'card';

    const actionArea = isAuthenticated ? `
      <div class="actions">
        <button
          type="button"
          class="secondary"
          aria-pressed="${f ? 'true' : 'false'}"
          onclick="toggleFollow('${esc(escAttr(organizerVal))}')"
        >${f ? 'Following' : '＋ Follow'}</button>
        <button type="button" onclick="eventDetails('${esc(escAttr(e.id))}')">${isPast ? 'View Pass' : 'View event'}</button>
      </div>
    ` : `
      <button type="button" class="auth-gate-btn" onclick="window.location.href='login.html'">
        🔐 Login or create account first
      </button>
    `;

    d.innerHTML = `
      ${renderPosterHtml(e)}
      <div class="cardbody">
        <div class="meta">
          <span>📍 ${esc(campusVal)}</span>
          <span>•</span>
          <span>📅 ${niceDate(dateVal)}</span>
          <span class="tag ${isPast ? 'past-tag' : 'active-tag'}">${isPast ? 'PAST EVENT' : 'UPCOMING'}</span>
        </div>
        <h3>${esc(titleVal)}</h3>
        <p class="desc">${esc(descVal)}</p>
        <div class="card-host-row">
          <span class="tag">${esc(categoryVal)}</span>
          <span>By ${esc(organizerVal)}</span>
        </div>
        <div class="cardfoot">
          <span class="price">${money(priceVal)}</span>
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

async function requireAuthenticatedUser() {
  await refreshAuthSession();
  renderSidebarNav();
  follows = loadFollowsFromStorage();
  renderEvents();
  const uid = getAuthenticatedUserId();
  if (!uid) {
    window.location.href = 'login.html';
    return null;
  }
  return authSession.user;
}

async function toggleFollow(name) {
  const authedUser = await requireAuthenticatedUser();
  if (!authedUser) return;

  const cleanName = String(name ?? '').trim();
  if (!cleanName) return;

  if (follows.includes(cleanName)) {
    follows = follows.filter(x => x !== cleanName);
    showToast('ORGANIZER UNFOLLOWED', `You unfollowed ${cleanName}`, '👥');
  } else {
    follows.push(cleanName);
    showToast('ORGANIZER FOLLOWED', `You are now following ${cleanName}`, '⭐');
  }
  saveLocal();
  renderEvents();
}

function openModalWithContent(html) {
  lastFocusedElement = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const contentEl = document.getElementById('modalContent');
  const modalEl = document.getElementById('modal');
  if (!contentEl || !modalEl) return;

  contentEl.innerHTML = html;
  modalEl.classList.remove('hidden');
  document.body.classList.add('modal-open');

  const closeBtn = modalEl.querySelector('.close');
  if (closeBtn instanceof HTMLElement) {
    closeBtn.focus();
  }
}

function getNormalizedTiers(e) {
  const fallbackPrice = getEventPrice(e);
  let tiers = e.tiers;
  if (typeof tiers === 'string') {
    tiers = readStorageJson({ getItem: () => tiers }, 'tier_str', null);
  }
  if (!Array.isArray(tiers) || !tiers.length) {
    return [{ name: 'Regular Pass', price: fallbackPrice }];
  }

  return tiers.map((t, idx) => {
    const rawPrice = Number(t?.price);
    const validPrice = Number.isFinite(rawPrice) && rawPrice >= 0 ? rawPrice : fallbackPrice;
    const cleanName = String(t?.name ?? '').trim() || `Tier ${idx + 1}`;
    return { name: cleanName, price: validPrice };
  });
}

async function eventDetails(id) {
  const authedUser = await requireAuthenticatedUser();
  if (!authedUser) return;

  const cleanId = String(id ?? '').trim();
  const e = events.find(x => String(x.id) === cleanId);
  if (!e) {
    showToast('EVENT NOT FOUND', 'This event may no longer be available.', '⚠️');
    return;
  }

  const titleVal = getEventTitle(e);
  const descVal = getEventDescription(e);
  const campusVal = getEventCampus(e);
  const organizerVal = getEventOrganizer(e);
  const categoryVal = getEventCategory(e);
  const dateVal = getEventDateValue(e);
  const isPast = isPastEvent(dateVal);

  openModalWithContent(`
    <div class="eyebrow">${esc(categoryVal)} • ${isPast ? 'PAST EVENT' : 'UPCOMING'}</div>
    <h2 id="modalTitle">${esc(titleVal)}</h2>
    <p class="modal-desc">${esc(descVal)}</p>
    <div class="box modal-info-box">
      <p>
        📍 <strong>Venue:</strong> ${esc(e.venue || 'Venue TBA')}<br>
        🎓 <strong>Location:</strong> ${esc(campusVal)}<br>
        📅 <strong>Date:</strong> ${niceDate(dateVal)}<br>
        👤 <strong>Organizer:</strong> ${esc(organizerVal)}
      </p>
    </div>
    ${isPast
      ? `<button type="button" disabled class="modal-cta disabled-pass">⌛ Event Has Ended</button>`
      : `<button type="button" class="modal-cta" onclick="showTierSelection('${esc(escAttr(e.id))}')">🎟️ Claim Ticket Pass</button>`
    }
  `);
}

async function showTierSelection(eventId) {
  const authedUser = await requireAuthenticatedUser();
  if (!authedUser) return;

  const cleanId = String(eventId ?? '').trim();
  const e = events.find(x => String(x.id) === cleanId);
  if (!e) return;

  if (isPastEvent(getEventDateValue(e))) {
    showToast('EVENT ENDED', 'Tickets cannot be claimed for past events.', '⚠️');
    return;
  }

  const titleVal = getEventTitle(e);
  const tiers = getNormalizedTiers(e);

  const tierOptionsHTML = tiers.map((t, idx) => `
    <label class="tier-option">
      <div>
        <input type="radio" name="selectedTier" value="${esc(idx)}" ${idx === 0 ? 'checked' : ''}>
        <strong>${esc(t.name)}</strong>
      </div>
      <span class="tier-price">${money(t.price)}</span>
    </label>
  `).join('');

  openModalWithContent(`
    <h2 id="modalTitle">Select Package / Table Tier</h2>
    <p class="modal-sub">Choose your pass or table tier for <strong>${esc(titleVal)}</strong>:</p>

    <form onsubmit="confirmTierTicket(event, '${esc(escAttr(e.id))}')">
      <div class="tier-list">
        ${tierOptionsHTML}
      </div>
      <button type="submit" class="modal-cta">Confirm &amp; Claim Pass</button>
    </form>
  `);
}

async function confirmTierTicket(eventObj, eventId) {
  eventObj.preventDefault();
  const submitBtn = eventObj.target?.querySelector('button[type="submit"]');
  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.textContent = 'Reserving Pass…';
  }

  const authedUser = await requireAuthenticatedUser();
  if (!authedUser) return;

  const cleanEventId = String(eventId ?? '').trim();
  if (!cleanEventId) {
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Confirm & Claim Pass';
    }
    showToast('INVALID EVENT', 'Missing event reference.', '⚠️');
    return;
  }

  // Re-fetch authoritative event record from database to validate status, date, and tier pricing
  const { data: dbEvent, error: dbEventErr } = await supabaseClient
    .from('events')
    .select('*')
    .eq('id', cleanEventId)
    .eq('status', 'approved')
    .maybeSingle();

  const e = (!dbEventErr && dbEvent) ? dbEvent : events.find(x => String(x.id) === cleanEventId);
  if (!e) {
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Confirm & Claim Pass';
    }
    showToast('BOOKING ERROR', 'Event could not be verified as approved.', '⚠️');
    return;
  }

  const dateVal = getEventDateValue(e);
  if (isPastEvent(dateVal)) {
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Confirm & Claim Pass';
    }
    showToast('EVENT ENDED', 'Passes are no longer available for past events.', '⚠️');
    return;
  }

  const tiers = getNormalizedTiers(e);
  const rawIdx = Number(document.querySelector('input[name="selectedTier"]:checked')?.value);
  const safeIdx = Number.isInteger(rawIdx) && rawIdx >= 0 && rawIdx < tiers.length ? rawIdx : 0;
  const chosenTier = tiers[safeIdx];

  const ticketId = newTicketId();
  const displayUser = getCurrentUserForDisplay();
  const attendeeName = (displayUser?.name || displayUser?.nickname || authedUser.email || 'Attendee').trim().slice(0, 120);

  const { error } = await supabaseClient.from('tickets').insert([
    {
      id: ticketId,
      event_id: e.id,
      user_id: authedUser.id,
      user_name: attendeeName,
      tier_name: chosenTier.name,
      price: chosenTier.price,
      status: 'valid'
    }
  ]);

  if (error) {
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Confirm & Claim Pass';
    }
    showToast('BOOKING ERROR', error.message, '⚠️');
    return;
  }

  const localTickets = readStorageJson(localStorage, 'cv_tickets', []);
  const nextTickets = Array.isArray(localTickets) ? localTickets : [];
  nextTickets.push({
    id: ticketId,
    user_id: authedUser.id,
    name: `${getEventTitle(e)} (${chosenTier.name})`,
    date: dateVal,
    venue: e.venue,
    campus: getEventCampus(e),
    tier_name: chosenTier.name,
    price: chosenTier.price,
    status: 'valid'
  });
  writeStorageJson(localStorage, 'cv_tickets', nextTickets);

  closeModal();
  showToast('PASS RESERVED', `Pass generated for ${chosenTier.name}! Ref: ${ticketId}`, '🎟️');
}

function closeModal() {
  const modalEl = document.getElementById('modal');
  if (modalEl) {
    modalEl.classList.add('hidden');
  }
  document.body.classList.remove('modal-open');
  if (lastFocusedElement && lastFocusedElement.isConnected) {
    lastFocusedElement.focus();
    lastFocusedElement = null;
  }
}

document.addEventListener('keydown', event => {
  if (event.key !== 'Escape') return;
  const modalEl = document.getElementById('modal');
  if (modalEl && !modalEl.classList.contains('hidden')) {
    closeModal();
    return;
  }
  if (sidebarEl?.classList.contains('active')) {
    setDrawerOpen(false);
  }
});

supabaseClient.auth.onAuthStateChange(async (_event, session) => {
  authSession = session || null;
  if (authSession?.user) {
    await refreshAuthSession();
  } else {
    verifiedProfile = null;
  }
  authReady = true;
  follows = loadFollowsFromStorage();
  renderSidebarNav();
  renderEvents();
});

window.scrollToEvents = scrollToEvents;
window.selectCategoryFromSidebar = selectCategoryFromSidebar;
window.logout = logout;
window.renderEvents = renderEvents;
window.fetchEventsFromSupabase = fetchEventsFromSupabase;
window.resetFilters = resetFilters;
window.toggleFollow = toggleFollow;
window.eventDetails = eventDetails;
window.showTierSelection = showTierSelection;
window.confirmTierTicket = confirmTierTicket;
window.closeModal = closeModal;

(async function initPage() {
  renderSidebarNav();
  applyUrlCategoryFilter();
  await refreshAuthSession();
  follows = loadFollowsFromStorage();
  renderSidebarNav();
  await fetchEventsFromSupabase();
})();
