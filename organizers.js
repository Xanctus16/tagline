const SUPABASE_URL = 'https://ylbqwgigsvdrglgjcpyu.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InlsYnF3Z2lnc3ZkcmdsZ2pjcHl1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTI2NDQ1OTUsImV4cCI6MjEwODIyMDU5NX0.VjhL9UjElDZTdyjM3tX7qnk-8U_Qgrehq6yxkeVLELw';
const supabaseClient = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

const FOLLOW_FALLBACK_KEY = 'cv_followed_organizers';
const MAX_TOASTS = 3;

let allOrganizers = [];
let allEvents = [];
let currentUser = null;
let currentProfile = null;
let followedOrganizerIds = new Set();
let followsTableAvailable = true;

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

function goToCategory(categoryName) {
  setDrawerOpen(false);
  window.location.href = `index.html?category=${encodeURIComponent(categoryName)}`;
}

let orgProfileCache = { userId: null, row: null, at: 0 };

async function syncAuthState() {
  const cachedUser = readCachedUser();

  try {
    const { data: { user }, error: authError } = await supabaseClient.auth.getUser();
    if (!authError && user) {
      currentUser = user;
      // Reuse the profile for 2 minutes; this check ran on every redraw.
      let profile;
      let profError = null;
      if (orgProfileCache.userId === user.id && Date.now() - orgProfileCache.at < 120000) {
        profile = orgProfileCache.row;
      } else {
        const res = await supabaseClient
          .from('profiles')
          .select('id, role, nickname, name, campus, verified, bio, avatar_url')
          .eq('id', user.id)
          .maybeSingle();
        profile = res.data;
        profError = res.error;
        if (!profError && profile) {
          orgProfileCache = { userId: user.id, row: profile, at: Date.now() };
        }
      }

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
    // Keep read-only fallback state if auth lookup fails
  }

  currentUser = null;
  currentProfile = cachedUser;
}

function isOrganizerSession() {
  const role = currentProfile?.role || readCachedUser()?.role;
  return Boolean(currentUser && role === 'organizer');
}

function renderNavbar() {
  const nav = document.getElementById('navLinks');
  if (!nav) return;

  const activeUser = currentUser || readCachedUser();
  const displayName = currentProfile?.nickname || currentProfile?.name || activeUser?.nickname || activeUser?.email || 'Member';
  const showOrganizerLinks = isOrganizerSession();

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
        <a href="index.html"><svg class="tl-nav-mark" viewBox="14 11 68 68" width="16" height="16" aria-hidden="true"><rect x="18" y="15" width="60" height="60" rx="14" fill="none" stroke="#ff7b36" stroke-width="5"/><path d="M32 34 H58 M45 34 V58" stroke="#f4f6ff" stroke-width="5" stroke-linecap="round"/><path d="M56 44 V58 H66" fill="none" stroke="#ff7b36" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/></svg> Discover</a>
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
      <a href="index.html"><svg class="tl-nav-mark" viewBox="14 11 68 68" width="16" height="16" aria-hidden="true"><rect x="18" y="15" width="60" height="60" rx="14" fill="none" stroke="#ff7b36" stroke-width="5"/><path d="M32 34 H58 M45 34 V58" stroke="#f4f6ff" stroke-width="5" stroke-linecap="round"/><path d="M56 44 V58 H66" fill="none" stroke="#ff7b36" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/></svg> Discover</a>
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
    await supabaseClient.auth.signOut({ scope: 'local' });
    await supabaseClient.auth.signOut();
  } catch (e) {
    // Proceed to login even if signOut encounters a network issue
  }
  sessionStorage.setItem('cv_flash_toast', JSON.stringify({
    tag: 'AUTHENTICATION',
    msg: 'Logged out successfully.',
    icon: '🔒'
  }));
  window.location.href = 'login.html';
}

function readLocalFollows() {
  const saved = safeParseJson(localStorage.getItem(FOLLOW_FALLBACK_KEY), []);
  return new Set(Array.isArray(saved) ? saved.map(String) : []);
}

function writeLocalFollows(setObj) {
  localStorage.setItem(FOLLOW_FALLBACK_KEY, JSON.stringify(Array.from(setObj)));
}

async function loadFollowedOrganizers() {
  if (!currentUser) {
    followedOrganizerIds = readLocalFollows();
    return;
  }

  const { data, error } = await supabaseClient
    .from('follows')
    .select('organizer_id')
    .eq('user_id', currentUser.id);

  if (error) {
    followsTableAvailable = false;
    followedOrganizerIds = readLocalFollows();
    return;
  }

  followsTableAvailable = true;
  followedOrganizerIds = new Set((data || []).map(row => String(row.organizer_id)).filter(Boolean));
}

function canFollowInDb(org) {
  return Boolean(currentUser && followsTableAvailable && org && org.id);
}

function isOrganizerFollowed(org) {
  const key = org.id ? String(org.id) : org.key;
  return followedOrganizerIds.has(key);
}

async function toggleFollowOrganizer(orgKey, event) {
  if (event) event.stopPropagation();
  const org = allOrganizers.find(o => o.key === String(orgKey).toLowerCase());
  if (!org) return;

  const idOrKey = org.id ? String(org.id) : org.key;
  const currentlyFollowing = followedOrganizerIds.has(idOrKey);

  if (!currentUser) {
    if (currentlyFollowing) {
      followedOrganizerIds.delete(idOrKey);
      showToast('FOLLOW UPDATED', 'Unfollowed organizer.', '☆');
    } else {
      followedOrganizerIds.add(idOrKey);
      showToast('FOLLOW UPDATED', 'Following organizer.', '⭐');
    }
    writeLocalFollows(followedOrganizerIds);
    renderOrganizers();
    return;
  }

  if (!canFollowInDb(org)) {
    showToast('FOLLOW UNAVAILABLE', 'This host does not have a linked account profile yet.', '⚠️');
    return;
  }

  if (currentlyFollowing) {
    const { error } = await supabaseClient
      .from('follows')
      .delete()
      .eq('user_id', currentUser.id)
      .eq('organizer_id', org.id);

    if (error) {
      showToast('FOLLOW ERROR', error.message || 'Could not unfollow organizer.', '⚠️');
      return;
    }
    followedOrganizerIds.delete(idOrKey);
    showToast('FOLLOW UPDATED', `Unfollowed ${org.name}.`, '☆');
  } else {
    const { error } = await supabaseClient
      .from('follows')
      .insert([{ user_id: currentUser.id, organizer_id: org.id }]);

    if (error) {
      showToast('FOLLOW ERROR', error.message || 'Could not follow organizer.', '⚠️');
      return;
    }
    followedOrganizerIds.add(idOrKey);
    showToast('FOLLOW UPDATED', `Following ${org.name}.`, '⭐');
  }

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

function getTrustedEventPrice(ev) {
  const rawPrice = ev.price ?? ev.ticket_price_ngn ?? 0;
  const num = Number(rawPrice);
  return Number.isFinite(num) && num >= 0 ? num : 0;
}

function normalizeEventTiers(ev) {
  const trustedBasePrice = getTrustedEventPrice(ev);

  if (Array.isArray(ev.tiers) && ev.tiers.length > 0) {
    return ev.tiers.map((tier, idx) => {
      const tierPrice = Number(tier?.price);
      const validPrice = Number.isFinite(tierPrice) && tierPrice >= 0 ? tierPrice : trustedBasePrice;
      return {
        index: idx,
        name: tier?.name || `Tier ${idx + 1}`,
        price: validPrice
      };
    });
  }

  return [{
    index: 0,
    name: trustedBasePrice > 0 ? 'Standard Pass' : 'Free Entry',
    price: trustedBasePrice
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
    const evCampus = ev.campus || ev.campus_name || 'Campus Community';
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
        campus: matchedProfile?.campus || evCampus,
        bio: matchedProfile?.bio || 'Host profile from event listings.',
        avatar_url: matchedProfile?.avatar_url || '',
        verified: matchedProfile?.verified === true,
        role: matchedProfile?.role || 'organizer',
        events: []
      });
    }

    const entry = map.get(key);
    entry.events.push(ev);
    if (!entry.campus || entry.campus === 'Campus Community') {
      entry.campus = evCampus;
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
  const container = document.getElementById('organizerGrid') || document.getElementById('organizersGrid') || document.getElementById('organizerList');
  if (!container) return;

  const list = getFilteredOrganizers();
  if (!list.length) {
    container.innerHTML = `<div class="empty">No matching organizers found. Try another name, handle, or campus.</div>`;
    return;
  }

  container.innerHTML = list.map(org => {
    const isFollowing = isOrganizerFollowed(org);
    const safeKey = esc(escAttr(org.key));
    const nickname = String(org.handle || '').replace(/^@/, '') || org.name;

    return `
      <article class="card ticket-pass" onclick="openOrganizerModal('${safeKey}')">
        <div class="tp-head">
          <svg class="tp-logo" viewBox="0 0 280 90" width="110" height="36" role="img" aria-label="Tag Line"><rect x="18" y="15" width="60" height="60" rx="14" fill="none" stroke="#ff7b36" stroke-width="5"/><path d="M32 34 H58 M45 34 V58" stroke="#f4f6ff" stroke-width="5" stroke-linecap="round"/><path d="M56 44 V58 H66" fill="none" stroke="#ff7b36" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/><text x="98" y="55" fill="#f4f6ff" font-family="Plus Jakarta Sans, Arial, sans-serif" font-size="30" font-weight="800" letter-spacing="-0.9">Tag Line</text></svg>
          <span class="tp-pill">${org.verified ? 'VERIFIED' : 'UNVERIFIED'}</span>
        </div>
        <div class="tp-center">
          <h3>${esc(nickname)}</h3>
          <p class="desc">${esc(org.bio)}</p>
        </div>
        <dl class="pass-facts tp-facts">
          <div><dt>CAMPUS</dt><dd>${esc(org.campus)}</dd></div>
          <div><dt>EVENTS</dt><dd>${org.events.length}</dd></div>
        </dl>
        <div class="tp-perf"></div>
        <div class="tp-actions">
          <button type="button" class="download-btn" onclick="openOrganizerModal('${safeKey}'); event.stopPropagation();">View Profile</button>
          <button type="button" class="download-btn" onclick="toggleFollowOrganizer('${safeKey}', event)">
            ${isFollowing ? 'Following' : '＋ Follow'}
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
      const evCampus = ev.campus || ev.campus_name || org.campus;
      const tiers = normalizeEventTiers(ev);
      const safeEventId = esc(escAttr(ev.id));

      const tierButtons = tiers.map(tier => {
        const priceLabel = tier.price > 0 ? `₦${tier.price.toLocaleString()}` : 'Free';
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
            <span>📍 ${esc(ev.venue || 'Venue TBA')} • 🎓 ${esc(evCampus)}</span>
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

  // Re-fetch authoritative event data so price, tiers, and date cannot be tampered with in the browser
  const { data: eventRow, error: eventError } = await supabaseClient
    .from('events')
    .select('id, title, name, date, starts_at, price, ticket_price_ngn, tiers, status')
    .eq('id', eventId)
    .maybeSingle();

  if (eventError || !eventRow) {
    showToast('BOOKING FAILED', 'Could not verify event details.', '⚠️');
    return;
  }

  const evTs = parseEventTimestamp(eventRow);
  if (evTs !== null && evTs < Date.now()) {
    showToast('EVENT ENDED', 'Tickets are no longer available for past events.', '⚠️');
    return;
  }

  // Prevent duplicate tickets for the same user and event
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
  const safeIdx = Number.isInteger(Number(tierIndex)) && tiers[Number(tierIndex)] ? Number(tierIndex) : 0;
  const chosenTier = tiers[safeIdx];

  // Paid tiers go through Paystack. The server sets the price and the webhook creates the ticket after payment.
  if (chosenTier.price > 0) {
    const { data: sessionData } = await supabaseClient.auth.getSession();
    const accessToken = sessionData?.session?.access_token || SUPABASE_ANON_KEY;
    const resp = await fetch(`${SUPABASE_URL}/functions/v1/paystack-initialize`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'apikey': SUPABASE_ANON_KEY,
        'Authorization': `Bearer ${accessToken}`
      },
      body: JSON.stringify({ event_id: eventRow.id, tier_name: chosenTier.name })
    });
    const payData = await resp.json().catch(() => ({}));
    if (!resp.ok || !payData.authorization_url) {
      showToast('PAYMENT ERROR', payData.error || 'Could not start payment.', '⚠️');
      return;
    }
    window.location.href = payData.authorization_url;
    return;
  }

  // Free tiers: claim_free_pass checks the event, the tier, the limit and the one-pass rule on the server.
  const { data: claimData, error: claimError } = await supabaseClient.rpc('claim_free_pass', {
    p_event_id: eventRow.id,
    p_tier_name: chosenTier.name
  });
  if (claimError || !claimData?.ok) {
    showToast('BOOKING ERROR', claimData?.error || claimError?.message || 'Unable to issue ticket.', '⚠️');
    return;
  }
  const ticketId = claimData.ticket_id;

  // Email the pass with its QR code. Not awaited: the pass is already issued.
  supabaseClient.functions.invoke('send-ticket-email', { body: { ticket_id: ticketId } })
    .catch(err => console.error('Pass email failed', err));

  showToast('PASS ISSUED', `Ticket ${ticketId} added to My Tickets.`, '✅');
}

async function loadOrganizersData() {
  const container = document.getElementById('organizerGrid') || document.getElementById('organizersGrid') || document.getElementById('organizerList');
  if (container && window.TLMotion) container.innerHTML = TLMotion.skeletonCards(4);

  const [profilesRes, eventsRes] = await Promise.all([
    supabaseClient
      .from('profiles')
      .select('id, role, nickname, name, campus, verified, bio, avatar_url'),
    supabaseClient
      .from('events')
      .select('id, title, name, description, desc, category, campus, campus_name, venue, date, starts_at, price, ticket_price_ngn, tiers, organizer, organizer_name, organizer_id, submitted_by, status')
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
  // Only show organizers who have at least one event; empty profiles were cluttering the list.
  allOrganizers = buildOrganizersList(profilesRes.data || [], allEvents).filter(o => o.events.length > 0);
  await loadFollowedOrganizers();
  renderOrganizers();
}

window.goToCategory = goToCategory;
window.logout = logout;
window.toggleFollowOrganizer = toggleFollowOrganizer;
window.openOrganizerModal = openOrganizerModal;
window.closeOrganizerModal = closeOrganizerModal;
window.claimEventTicket = claimEventTicket;

// Skeleton cards from the first paint. If the page is still loading after 10 seconds, show an error with Retry.
function startOrganizers() {
  const grid = document.getElementById('organizerGrid') || document.getElementById('organizersGrid') || document.getElementById('organizerList');
  const stop = grid && window.TLMotion
    ? TLMotion.loadingGuard(grid, TLMotion.skeletonCards(4), startOrganizers)
    : () => {};
  return (async () => {
    try {
      renderNavbar();
      await syncAuthState();
      renderNavbar();
      await loadOrganizersData();
    } finally {
      stop();
    }
  })();
}

document.addEventListener('DOMContentLoaded', async () => {
  await startOrganizers();

  const searchInput = document.getElementById('organizerSearch') || document.getElementById('searchInput');
  if (searchInput) {
    searchInput.addEventListener('input', renderOrganizers);
  }
});

// Show the Admin menu section to admins.
TagLineAdminNav.attach(supabaseClient);
