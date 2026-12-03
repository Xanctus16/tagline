const SUPABASE_URL = 'https://ylbqwgigsvdrglgjcpyu.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InlsYnF3Z2lnc3ZkcmdsZ2pjcHl1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTI2NDQ1OTUsImV4cCI6MjEwODIyMDU5NX0.VjhL9UjElDZTdyjM3tX7qnk-8U_Qgrehq6yxkeVLELw';
const supabaseClient = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

const FOLLOW_STORAGE_KEY = 'cv_followed_organizers';
const MAX_TOASTS = 3;

let allOrganizers = [];
let allEvents = [];
let currentUser = null;
let currentProfile = null;
let followedOrganizers = new Set();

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

function safeParseJson(raw, fallback) {
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw);
    return parsed ?? fallback;
  } catch (e) {
    return fallback;
  }
}

function readCachedUser() {
  const cached = safeParseJson(localStorage.getItem('cv_user'), null);
  return cached && typeof cached === 'object' ? cached : null;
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

function showToast(badgeText, title, icon = '✦') {
  let container = document.getElementById('toastContainer');
  if (!container) {
    container = document.createElement('div');
    container.id = 'toastContainer';
    container.className = 'cv-toast-container';
    document.body.appendChild(container);
  }

  while (container.children.length >= MAX_TOASTS) {
    container.firstElementChild?.remove();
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
    <button type="button" class="cv-toast-close" aria-label="Dismiss notification">×</button>
  `;

  toast.querySelector('.cv-toast-close')?.addEventListener('click', () => toast.remove());
  container.appendChild(toast);

  setTimeout(() => {
    if (!toast.isConnected) return;
    toast.style.animation = 'slideOut 0.3s forwards';
    setTimeout(() => toast.remove(), 300);
  }, 4500);
}

function goToCategory(categoryName) {
  setDrawerOpen(false);
  window.location.href = `index.html?category=${encodeURIComponent(categoryName)}`;
}

async function syncAuthState() {
  const cachedUser = readCachedUser();

  try {
    const { data: { user }, error: authError } = await supabaseClient.auth.getUser();
    if (!authError && user) {
      currentUser = user;
      const { data: profile, error: profError } = await supabaseClient
        .from('profiles')
        .select('id, role, nickname, name, campus, verified, bio, avatar_url')
        .eq('id', user.id)
        .maybeSingle();

      if (!profError && profile) {
        currentProfile = profile;
        localStorage.setItem('cv_user', JSON.stringify({
          id: profile.id,
          role: profile.role || 'user',
          nickname: profile.nickname || '',
          name: profile.name || '',
          campus: profile.campus || '',
          verified: profile.verified === true
        }));
        return;
      }
    }
  } catch (e) {
    // Fall back to cached session display info only for read-only nav display
  }

  currentUser = null;
  currentProfile = cachedUser;
}

function isVerifiedOrganizerSession() {
  const role = currentProfile?.role || readCachedUser()?.role;
  return Boolean(currentUser && role === 'organizer');
}

function renderNavbar() {
  const nav = document.getElementById('navLinks');
  if (!nav) return;

  const activeUser = currentUser || readCachedUser();
  const displayName = currentProfile?.nickname || currentProfile?.name || activeUser?.nickname || activeUser?.email || 'Member';
  const showOrganizerLinks = isVerifiedOrganizerSession();

  const categoryShortcuts = `
    <div class="nav-group">
      <div class="nav-label">Vibes &amp; Categories</div>
      <button type="button" class="side-link" onclick="goToCategory('Music & Nightlife')">🎵 Music &amp; Nightlife</button>
      <button type="button" class="side-link" onclick="goToCategory('Comedy')">🎤 Comedy</button>
      <button type="button" class="side-link" onclick="goToCategory('Game Fest/Tournament')">🎮 Gaming</button>
      <button type="button" class="side-link" onclick="goToCategory('Campus Carnival')">🎪 Campus Carnival</button>
    </div>
  `;

  if (!activeUser) {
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

  const hostSection = showOrganizerLinks ? `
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
      <a href="ticket.html">🎟️ My Tickets</a>
      <a href="organizers.html" class="active">⭐ Organizers</a>
    </div>
    ${categoryShortcuts}
    ${hostSection}
    <div class="nav-group">
      <div class="nav-label">Account</div>
      <a href="#" onclick="logout(event)" class="logout-btn">Logout (${esc(displayName)})</a>
    </div>
  `;
}

async function logout(event) {
  if (event) event.preventDefault();
  localStorage.removeItem('cv_user');
  try {
    await supabaseClient.auth.signOut();
  } catch (e) {
    // Ignore sign-out network errors and proceed to login
  }
  sessionStorage.setItem('cv_flash_toast', JSON.stringify({
    tag: 'AUTHENTICATION',
    msg: 'Logged out successfully.',
    icon: '🔒'
  }));
  window.location.href = 'login.html';
}

function loadFollowedOrganizers() {
  const saved = safeParseJson(localStorage.getItem(FOLLOW_STORAGE_KEY), []);
  followedOrganizers = new Set(Array.isArray(saved) ? saved.map(String) : []);
}

function saveFollowedOrganizers() {
  localStorage.setItem(FOLLOW_STORAGE_KEY, JSON.stringify(Array.from(followedOrganizers)));
}

function getOrganizerKey(org) {
  return String(org.id || org.handle || org.name).toLowerCase();
}

function toggleFollowOrganizer(orgKey, event) {
  if (event) event.stopPropagation();
  const normalizedKey = String(orgKey).toLowerCase();
  if (followedOrganizers.has(normalizedKey)) {
    followedOrganizers.delete(normalizedKey);
    showToast('FOLLOW UPDATED', 'Unfollowed organizer.', '☆');
  } else {
    followedOrganizers.add(normalizedKey);
    showToast('FOLLOW UPDATED', 'Following organizer.', '⭐');
  }
  saveFollowedOrganizers();
  renderOrganizers();
}

function parseEventTimestamp(ev) {
  if (ev.starts_at) {
    const ts = Date.parse(ev.starts_at);
    if (!Number.isNaN(ts)) return ts;
  }
  if (ev.date) {
    const ts = Date.parse(ev.date);
    if (!Number.isNaN(ts)) return ts;
  }
  if (ev.created_at) {
    const ts = Date.parse(ev.created_at);
    if (!Number.isNaN(ts)) return ts;
  }
  return null;
}

function formatEventDate(ev) {
  const ts = parseEventTimestamp(ev);
  if (ts !== null) {
    return new Date(ts).toLocaleDateString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric'
    });
  }
  return ev.date || 'Date TBA';
}

function normalizeEventTiers(ev) {
  if (Array.isArray(ev.tiers) && ev.tiers.length > 0) {
    return ev.tiers.map((tier, idx) => ({
      index: idx,
      name: tier?.name || `Tier ${idx + 1}`,
      price: Number(tier?.price ?? ev.price ?? ev.ticket_price_ngn ?? 0)
    }));
  }

  const basePrice = Number(ev.price ?? ev.ticket_price_ngn ?? 0);
  return [{
    index: 0,
    name: basePrice > 0 ? 'Standard Pass' : 'Free Entry',
    price: Number.isNaN(basePrice) ? 0 : basePrice
  }];
}

function buildOrganizersList(profilesRows, eventsRows) {
  const map = new Map();

  for (const p of profilesRows || []) {
    const isOrgProfile = p.role === 'organizer' || p.verified === true;
    if (!isOrgProfile) continue;

    const key = String(p.id).toLowerCase();
    const displayName = p.name || p.nickname || 'Event Organizer';
    const handle = p.nickname ? `@${String(p.nickname).replace(/^@/, '')}` : '';

    map.set(key, {
      id: p.id,
      key,
      name: displayName,
      handle,
      campus: p.campus || 'Campus Community',
      bio: p.bio || 'Event organizer on Tag Line.',
      avatar_url: p.avatar_url || '',
      verified: p.verified === true,
      role: p.role || 'user',
      events: []
    });
  }

  for (const ev of eventsRows || []) {
    const hostId = ev.organizer_id || ev.submitted_by || '';
    const hostName = ev.organizer_name || ev.organizer || 'Campus Host';
    const key = hostId ? String(hostId).toLowerCase() : `name:${hostName.toLowerCase()}`;

    if (!map.has(key)) {
      const matchedProfile = hostId
        ? (profilesRows || []).find(p => String(p.id) === String(hostId))
        : null;

      map.set(key, {
        id: matchedProfile?.id || hostId || null,
        key,
        name: matchedProfile?.name || matchedProfile?.nickname || hostName,
        handle: matchedProfile?.nickname ? `@${String(matchedProfile.nickname).replace(/^@/, '')}` : '',
        campus: matchedProfile?.campus || ev.campus || ev.campus_name || 'Campus Community',
        bio: matchedProfile?.bio || 'Host profile created from event listings.',
        avatar_url: matchedProfile?.avatar_url || '',
        verified: matchedProfile?.verified === true,
        role: matchedProfile?.role || 'organizer',
        events: []
      });
    }

    const entry = map.get(key);
    entry.events.push(ev);
    if (!entry.campus || entry.campus === 'Campus Community') {
      entry.campus = ev.campus || ev.campus_name || entry.campus;
    }
  }

  return Array.from(map.values()).sort((a, b) => {
    if (a.verified !== b.verified) return a.verified ? -1 : 1;
    return b.events.length - a.events.length || a.name.localeCompare(b.name);
  });
}

function getFilteredOrganizers() {
  const inputEl = document.getElementById('organizerSearch') || document.getElementById('searchInput');
  const query = (inputEl?.value || '').trim().toLowerCase();
  if (!query) return allOrganizers;

  return allOrganizers.filter(org => {
    const haystack = [org.name, org.handle, org.campus, org.bio]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    return haystack.includes(query);
  });
}

function renderOrganizers() {
  const container = document.getElementById('organizersGrid') || document.getElementById('organizerList');
  if (!container) return;

  const list = getFilteredOrganizers();
  if (!list.length) {
    container.innerHTML = `<div class="empty">No matching organizers found. Try another name, handle, or campus.</div>`;
    return;
  }

  container.innerHTML = list.map(org => {
    const isFollowing = followedOrganizers.has(org.key);
    const verifiedBadge = org.verified
      ? `<span class="tag">✓ Verified Organizer</span>`
      : `<span class="tag used">Unverified Host</span>`;
    const initial = esc((org.name || 'O').charAt(0).toUpperCase());
    const safeKey = esc(escAttr(org.key));

    return `
      <article class="card" onclick="openOrganizerModal('${safeKey}')">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;">
          <div class="ticket-id">${initial}</div>
          ${verifiedBadge}
        </div>
        <h3 style="margin:0;">${esc(org.name)}</h3>
        <div class="meta">
          ${org.handle ? `<span>${esc(org.handle)}</span>` : ''}
          <span>🎓 Campus: ${esc(org.campus)}</span>
          <span>🎟️ Events: ${org.events.length}</span>
        </div>
        <p style="margin:0;color:var(--muted);font-size:13px;line-height:1.5;">${esc(org.bio)}</p>
        <div style="display:flex;gap:8px;margin-top:auto;">
          <button type="button" onclick="openOrganizerModal('${safeKey}'); event.stopPropagation();">View Profile</button>
          <button type="button" class="download-btn" style="width:auto;margin-top:0;" onclick="toggleFollowOrganizer('${safeKey}', event)">
            ${isFollowing ? '✓ Following' : '+ Follow'}
          </button>
        </div>
      </article>
    `;
  }).join('');
}

function ensureModalElement() {
  let modal = document.getElementById('organizerModal');
  if (modal) return modal;

  modal = document.createElement('div');
  modal.id = 'organizerModal';
  modal.style.cssText = 'position:fixed;inset:0;background:rgba(5,7,17,0.8);display:none;align-items:center;justify-content:center;padding:16px;z-index:1200;';
  modal.innerHTML = `
    <div id="organizerModalBody" style="background:var(--panel);border:1px solid var(--line);border-radius:20px;padding:24px;max-width:640px;width:100%;max-height:85vh;overflow-y:auto;position:relative;"></div>
  `;
  modal.addEventListener('click', e => {
    if (e.target === modal) closeOrganizerModal();
  });
  document.body.appendChild(modal);
  return modal;
}

function closeOrganizerModal() {
  const modal = document.getElementById('organizerModal');
  if (modal) modal.style.display = 'none';
}

function openOrganizerModal(orgKey) {
  const org = allOrganizers.find(o => o.key === String(orgKey).toLowerCase());
  if (!org) return;

  const modal = ensureModalElement();
  const body = document.getElementById('organizerModalBody');
  if (!body) return;

  const now = Date.now();
  const upcoming = [];
  const past = [];

  for (const ev of org.events) {
    const ts = parseEventTimestamp(ev);
    if (ts !== null && ts < now) {
      past.push({ ev, ts });
    } else {
      upcoming.push({ ev, ts: ts ?? Number.MAX_SAFE_INTEGER });
    }
  }

  upcoming.sort((a, b) => a.ts - b.ts);
  past.sort((a, b) => b.ts - a.ts);

  const renderEventItems = (items, isPast) => {
    if (!items.length) {
      return `<p style="color:var(--muted);font-size:13px;margin:6px 0 0;">No ${isPast ? 'past' : 'upcoming'} events.</p>`;
    }

    return items.map(({ ev }) => {
      const evTitle = ev.title || ev.name || 'Campus Event';
      const evDesc = ev.description || ev.desc || '';
      const tiers = normalizeEventTiers(ev);
      const safeEventId = esc(escAttr(ev.id));

      const tierButtons = tiers.map(tier => {
        const priceLabel = tier.price > 0 ? `₦${Number(tier.price).toLocaleString()}` : 'Free';
        return `
          <button
            type="button"
            onclick="claimEventTicket('${safeEventId}', ${tier.index})"
            ${isPast ? 'disabled style="opacity:0.5;cursor:not-allowed;"' : ''}
          >
            ${esc(tier.name)} (${esc(priceLabel)})
          </button>
        `;
      }).join(' ');

      return `
        <div style="background:var(--panel2);border:1px solid var(--line);border-radius:14px;padding:14px;margin-top:10px;display:flex;flex-direction:column;gap:8px;">
          <strong>${esc(evTitle)}</strong>
          <div class="meta">
            <span>📅 ${esc(formatEventDate(ev))}</span>
            <span>📍 ${esc(ev.venue || 'Venue TBA')} • 🎓 ${esc(ev.campus || ev.campus_name || org.campus)}</span>
          </div>
          ${evDesc ? `<p style="margin:0;color:var(--muted);font-size:13px;">${esc(evDesc)}</p>` : ''}
          <div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:4px;">${tierButtons}</div>
        </div>
      `;
    }).join('');
  };

  body.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;">
      <div>
        <h2 style="margin:0;">${esc(org.name)}</h2>
        <div class="meta" style="margin-top:4px;">
          ${org.handle ? `<span>${esc(org.handle)}</span>` : ''}
          <span>🎓 ${esc(org.campus)}</span>
        </div>
      </div>
      <button type="button" class="download-btn" style="width:auto;margin:0;" onclick="closeOrganizerModal()">✕ Close</button>
    </div>
    <p style="margin:14px 0;color:var(--muted);font-size:13.5px;line-height:1.55;">${esc(org.bio)}</p>
    <h3 style="margin:16px 0 4px;font-size:16px;">Upcoming Events</h3>
    ${renderEventItems(upcoming, false)}
    <h3 style="margin:18px 0 4px;font-size:16px;">Past Events</h3>
    ${renderEventItems(past, true)}
  `;

  modal.style.display = 'flex';
}

async function claimEventTicket(eventId, tierIndex = 0) {
  if (!currentUser) {
    showToast('SIGN IN REQUIRED', 'Please log in to claim a pass.', '🔒');
    window.location.href = 'login.html';
    return;
  }

  // Fetch authoritative event & tier details from Supabase
  const { data: eventRow, error: eventError } = await supabaseClient
    .from('events')
    .select('id, title, name, price, ticket_price_ngn, tiers, status')
    .eq('id', eventId)
    .maybeSingle();

  if (eventError || !eventRow) {
    showToast('BOOKING FAILED', 'Could not verify event details.', '⚠️');
    return;
  }

  // Check if user already holds a ticket for this event
  const { data: existingTickets, error: existingError } = await supabaseClient
    .from('tickets')
    .select('id, status')
    .eq('event_id', eventRow.id)
    .eq('user_id', currentUser.id)
    .limit(1);

  if (existingError) {
    showToast('BOOKING FAILED', 'Could not check existing passes.', '⚠️');
    return;
  }

  if (existingTickets && existingTickets.length > 0) {
    showToast('ALREADY CLAIMED', `Pass ${existingTickets[0].id} is already on your account.`, '🎟️');
    return;
  }

  const tiers = normalizeEventTiers(eventRow);
  const chosenTier = tiers[tierIndex] || tiers[0];
  const ticketId = `TL-${Math.random().toString(36).substring(2, 7).toUpperCase()}`;
  const attendeeName = currentProfile?.name || currentProfile?.nickname || currentUser.email || 'Attendee';

  const { error: insertError } = await supabaseClient
    .from('tickets')
    .insert([{
      id: ticketId,
      event_id: eventRow.id,
      user_id: currentUser.id,
      user_name: attendeeName,
      tier_name: chosenTier.name,
      price: chosenTier.price,
      status: 'valid'
    }]);

  if (insertError) {
    showToast('BOOKING ERROR', insertError.message || 'Unable to issue ticket.', '⚠️');
    return;
  }

  showToast('PASS ISSUED', `Ticket ${ticketId} added to My Tickets.`, '✅');
}

async function loadOrganizersData() {
  const container = document.getElementById('organizersGrid') || document.getElementById('organizerList');
  if (container) {
    container.innerHTML = `<div class="empty">Loading organizers...</div>`;
  }

  const [profilesRes, eventsRes] = await Promise.all([
    supabaseClient
      .from('profiles')
      .select('id, role, nickname, name, campus, verified, bio, avatar_url'),
    supabaseClient
      .from('events')
      .select('id, title, name, description, desc, category, campus, campus_name, venue, date, starts_at, price, ticket_price_ngn, tiers, organizer, organizer_name, organizer_id, submitted_by, status, created_at')
  ]);

  if (profilesRes.error || eventsRes.error) {
    const errMsg = profilesRes.error?.message || eventsRes.error?.message || 'Database request failed.';
    if (container) {
      container.innerHTML = `<div class="empty">Could not load organizers right now (${esc(errMsg)}). Please refresh.</div>`;
    }
    showToast('LOAD ERROR', 'Failed to fetch organizers from Supabase.', '⚠️');
    return;
  }

  allEvents = eventsRes.data || [];
  allOrganizers = buildOrganizersList(profilesRes.data || [], allEvents);
  renderOrganizers();
}

window.goToCategory = goToCategory;
window.logout = logout;
window.toggleFollowOrganizer = toggleFollowOrganizer;
window.openOrganizerModal = openOrganizerModal;
window.closeOrganizerModal = closeOrganizerModal;
window.claimEventTicket = claimEventTicket;

document.addEventListener('DOMContentLoaded', async () => {
  loadFollowedOrganizers();
  renderNavbar();
  await syncAuthState();
  renderNavbar();
  await loadOrganizersData();

  const searchInput = document.getElementById('organizerSearch') || document.getElementById('searchInput');
  if (searchInput) {
    searchInput.addEventListener('input', renderOrganizers);
  }
});
