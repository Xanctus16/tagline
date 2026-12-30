/* ==========================================================================
   1. CONFIGURATION & SHARED STATE
   ========================================================================== */
const SUPABASE_URL = 'https://ylbqwgigsvdrglgjcpyu.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InlsYnF3Z2lnc3ZkcmdsZ2pjcHl1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTI2NDQ1OTUsImV4cCI6MjEwODIyMDU5NX0.VjhL9UjElDZTdyjM3tX7qnk-8U_Qgrehq6yxkeVLELw';
const supabaseClient = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

const appState = {
  events: [],
  isLoadingEvents: true,
  fetchErrorMessage: '',
  lastFocusedElement: null,
  authSession: null,
  verifiedProfile: null,
  followsDbEnabled: true,
  followsUserCol: 'user_id',
  followsTargetCol: 'organizer_id',
  followedTargetIds: new Set(),
  followedFallbackKeys: new Set(),
  soldCounts: new Map()
};

/* ==========================================================================
   2. STORAGE, SANITIZATION & NORMALIZATION HELPERS
   ========================================================================== */
function readStorageJson(storage, key, fallback = null) {
  if (!storage || !key) return fallback;
  try {
    const raw = storage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed ?? fallback;
  } catch (_err) {
    return fallback;
  }
}

function writeStorageJson(storage, key, value) {
  if (!storage || !key) return false;
  try {
    storage.setItem(key, JSON.stringify(value));
    return true;
  } catch (_err) {
    return false;
  }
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

function getEventTitle(e) {
  return e?.title || e?.name || 'Untitled Event';
}

function getEventDescription(e) {
  return e?.description ?? e?.desc ?? 'Discover this event.';
}

function getEventCampus(e) {
  return e?.campus_name || e?.campus || 'Campus TBA';
}

function getEventOrganizer(e) {
  return e?.organizer_name || e?.organizer || 'Campus Host';
}

function getEventOrganizerId(e) {
  const rawId = e?.organizer_id || e?.submitted_by || '';
  const cleaned = String(rawId ?? '').trim();
  return cleaned || null;
}

function getEventOrganizerFallbackKey(e) {
  const orgName = normalizeToken(getEventOrganizer(e));
  return orgName ? `name:${orgName}` : '';
}

function getEventCategory(e) {
  return e?.category || 'Uncategorized';
}

// Cards show the lowest tier price, so events with paid tiers are not shown as Free.
function getLowestTierPrice(e) {
  const prices = getNormalizedTiers(e).map(t => Number(t.price) || 0);
  return prices.length ? Math.min(...prices) : getEventPrice(e);
}

function getEventPrice(e) {
  const raw = e?.ticket_price_ngn ?? e?.price ?? 0;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
}

function getEventDateValue(e) {
  return e?.starts_at || e?.date || '';
}

function isDateOnlyString(d) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(d ?? '').trim());
}

function parseDateSafe(d) {
  if (!d) return null;
  const str = String(d).trim();
  if (isDateOnlyString(str)) {
    return new Date(`${str}T12:00:00`);
  }
  const dt = new Date(str);
  return Number.isNaN(dt.getTime()) ? null : dt;
}

function getEventReferenceEndMs(eventDateStr) {
  if (!eventDateStr) return null;
  const str = String(eventDateStr).trim();
  if (isDateOnlyString(str)) {
    const [y, m, day] = str.split('-').map(Number);
    return new Date(y, m - 1, day, 23, 59, 59, 999).getTime();
  }
  const dt = new Date(str);
  return Number.isNaN(dt.getTime()) ? null : dt.getTime();
}

function isPastEvent(eventDateStr) {
  const refEndMs = getEventReferenceEndMs(eventDateStr);
  if (refEndMs === null) return false;
  return Date.now() > refEndMs;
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

function niceDate(d) {
  const dt = parseDateSafe(d);
  if (!dt) return 'Date TBA';
  return dt.toLocaleDateString('en-NG', { day: 'numeric', month: 'short', year: 'numeric' });
}

function money(n) {
  return Number(n) === 0 ? 'Free' : '₦' + Number(n).toLocaleString('en-NG');
}

/* ==========================================================================
   3. UI FEEDBACK: TOASTS & MODAL
   ========================================================================== */

function consumeFlashToast() {
  const pendingToast = readStorageJson(sessionStorage, 'cv_flash_toast', null);
  if (pendingToast && pendingToast.msg) {
    showToast(pendingToast.tag || 'NOTICE', pendingToast.msg, pendingToast.icon || '✦');
  }
  try {
    sessionStorage.removeItem('cv_flash_toast');
  } catch (_err) {}
}

function openModalWithContent(html) {
  appState.lastFocusedElement = document.activeElement instanceof HTMLElement ? document.activeElement : null;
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

function closeModal() {
  const modalEl = document.getElementById('modal');
  if (modalEl) {
    modalEl.classList.add('hidden');
  }
  document.body.classList.remove('modal-open');
  if (appState.lastFocusedElement && appState.lastFocusedElement.isConnected) {
    appState.lastFocusedElement.focus();
    appState.lastFocusedElement = null;
  }
}

/* ==========================================================================
   4. AUTHENTICATION & PROFILE HELPERS
   ========================================================================== */
function readCachedUserFallback() {
  const cached = readStorageJson(localStorage, 'cv_user', null);
  return cached && typeof cached === 'object' ? cached : null;
}

function getAuthenticatedUserId() {
  return appState.authSession?.user?.id || null;
}

function getCurrentUserForDisplay() {
  if (!appState.authSession?.user) return null;
  const cached = readCachedUserFallback();
  const sameUser = cached && String(cached.id) === String(appState.authSession.user.id);
  return {
    id: appState.authSession.user.id,
    email: appState.authSession.user.email || '',
    role: appState.verifiedProfile?.role || (sameUser ? cached.role : 'user') || 'user',
    nickname: appState.verifiedProfile?.nickname || (sameUser ? cached.nickname : '') || '',
    name: appState.verifiedProfile?.name || (sameUser ? cached.name : '') || '',
    campus: appState.verifiedProfile?.campus || (sameUser ? cached.campus : '') || ''
  };
}

function hasVerifiedOrganizerRole() {
  if (!appState.authSession?.user) return false;
  if (appState.verifiedProfile && typeof appState.verifiedProfile.role === 'string') {
    return appState.verifiedProfile.role === 'organizer';
  }
  const cached = readCachedUserFallback();
  return Boolean(cached && String(cached.id) === String(appState.authSession.user.id) && cached.role === 'organizer');
}

let profileCache = { userId: null, row: null, at: 0 };

async function refreshAuthSession() {
  try {
    const { data, error } = await supabaseClient.auth.getSession();
    if (error || !data?.session?.user) {
      appState.authSession = null;
      appState.verifiedProfile = null;
      return null;
    }

    appState.authSession = data.session;

    // Reuse the profile for 2 minutes: pages call this on every redraw, and each call was a separate database request.
    const uid = appState.authSession.user.id;
    let profileRow;
    let profileErr = null;
    if (profileCache.userId === uid && Date.now() - profileCache.at < 120000) {
      profileRow = profileCache.row;
    } else {
      const res = await supabaseClient
        .from('profiles')
        .select('id, role, nickname, name, campus, verified, is_admin')
        .eq('id', uid)
        .maybeSingle();
      profileRow = res.data;
      profileErr = res.error;
      if (!profileErr && profileRow) {
        profileCache = { userId: uid, row: profileRow, at: Date.now() };
      }
    }

    if (!profileErr && profileRow) {
      appState.verifiedProfile = profileRow;
      writeStorageJson(localStorage, 'cv_user', {
        id: profileRow.id,
        role: profileRow.role || 'user',
        nickname: profileRow.nickname || '',
        name: profileRow.name || '',
        campus: profileRow.campus || '',
        verified: profileRow.verified === true
      });
    } else {
      appState.verifiedProfile = null;
    }
  } catch (_err) {
    appState.authSession = null;
    appState.verifiedProfile = null;
  }

  return appState.authSession;
}

async function requireAuthenticatedUser() {
  await refreshAuthSession();
  await loadFollowsFromDatabase();
  renderEvents();
  const uid = getAuthenticatedUserId();
  if (!uid) {
    window.location.href = 'login.html';
    return null;
  }
  return appState.authSession.user;
}


async function logout() {
  try {
    await supabaseClient.auth.signOut({ scope: 'local' });
    await supabaseClient.auth.signOut();
  } catch (_err) {
    // Continue with local state cleanup and redirect
  }
  appState.authSession = null;
  appState.verifiedProfile = null;
  appState.followedTargetIds = new Set();
  appState.followedFallbackKeys = new Set();
  try {
    localStorage.removeItem('cv_user');
  } catch (_err) {}
  writeStorageJson(sessionStorage, 'cv_flash_toast', {
    tag: 'AUTHENTICATION',
    msg: 'Logged out successfully.',
    icon: '🔒'
  });
  window.location.href = 'login.html';
}

/* ==========================================================================
   5. SEARCH & FILTERING
   ========================================================================== */
// Tap handler for the Campus, Category and Date buttons: moves to the next option and wraps.
/* Quick chips: one price choice (Free or Under ₦2,000) and one date choice (Today or This weekend). Tap again to clear. */
const quickFilters = { price: null, date: null };

function toggleQuickFilter(name) {
  const group = (name === 'free' || name === 'under') ? 'price' : 'date';
  quickFilters[group] = quickFilters[group] === name ? null : name;
  renderEvents();
}

function syncQuickChips() {
  document.querySelectorAll('.quick-chip').forEach(btn => {
    const key = btn.dataset.quick;
    const on = quickFilters.price === key || quickFilters.date === key;
    btn.classList.toggle('on', on);
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
  });
}

function matchesQuickPrice(e, choice) {
  if (!choice) return true;
  const price = Number(getLowestTierPrice(e)) || 0;
  return choice === 'free' ? price === 0 : price <= 2000;
}

function matchesQuickDate(eventDateStr, choice) {
  if (!choice) return true;
  const dt = parseDateSafe(eventDateStr);
  if (!dt) return false;
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const day = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate());
  if (choice === 'today') return day.getTime() === today.getTime();
  // This weekend: Saturday or Sunday within the next 7 days.
  const end = new Date(today); end.setDate(end.getDate() + 7);
  return (day.getDay() === 0 || day.getDay() === 6) && day >= today && day < end;
}

function cycleFilter(id) {
  const sel = document.getElementById(id);
  if (!sel || !sel.options.length) return;
  sel.selectedIndex = (sel.selectedIndex + 1) % sel.options.length;
  renderEvents();
}

// Shows each filter's current option on its button. Called whenever the list re-renders.
function syncFilterButtons() {
  ['campus', 'category', 'when'].forEach(id => {
    const sel = document.getElementById(id);
    const btn = document.getElementById(id + 'Chip');
    if (!sel || !btn) return;
    const label = sel.options[sel.selectedIndex]?.textContent || '';
    btn.querySelector('.filter-chip-value').textContent = label;
    btn.classList.toggle('on', sel.value !== 'all');
  });
}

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
    syncFilterButtons();
  }
}


function scrollToEvents() {
  document.getElementById('eventGrid')?.scrollIntoView({ behavior: 'smooth' });
}

function resetFilters() {
  const searchEl = document.getElementById('search');
  const campusEl = document.getElementById('campus');
  const categoryEl = document.getElementById('category');
  if (searchEl) searchEl.value = '';
  if (campusEl) campusEl.value = 'all';
  if (categoryEl) categoryEl.value = 'all';
  const whenEl = document.getElementById('when');
  if (whenEl) whenEl.value = 'all';
  renderEvents();
}

function matchesWhenFilter(eventDateStr, selectedWhen) {
  if (!selectedWhen || selectedWhen === 'all') return true;
  const dt = parseDateSafe(eventDateStr);
  if (!dt) return false;

  const now = new Date();
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  if (selectedWhen === 'week') {
    const end = new Date(startToday);
    end.setDate(end.getDate() + 7);
    return dt >= startToday && dt < end;
  }
  if (selectedWhen === 'month') {
    const end = new Date(now.getFullYear(), now.getMonth() + 1, 1);
    return dt >= startToday && dt < end;
  }
  return true;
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
    e?.name,
    e?.title,
    getEventDescription(e),
    e?.description,
    e?.desc,
    getEventCampus(e),
    e?.campus_name,
    e?.campus,
    getEventCategory(e),
    getEventOrganizer(e),
    e?.organizer_name,
    e?.organizer,
    e?.venue
  ].filter(Boolean);

  const rawHaystack = searchableFields.join(' ').toLowerCase();
  if (rawHaystack.includes(trimmed)) return true;

  const normQuery = normalizeToken(trimmed);
  if (!normQuery) return true;
  const normHaystack = normalizeToken(searchableFields.join(' '));
  return normQuery.split(' ').every(token => normHaystack.includes(token));
}

/* ==========================================================================
   6. EVENT FETCHING & CARD RENDERING
   ========================================================================== */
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

const DISCOVER_CACHE_KEY = 'tl_discover_events';

// Shows the last list from this browser tab at once; the fresh list replaces it when it arrives.
function restoreDiscoverCache() {
  try {
    const rows = JSON.parse(sessionStorage.getItem(DISCOVER_CACHE_KEY) || 'null');
    if (!Array.isArray(rows) || rows.length === 0) return false;
    appState.events = rows;
    appState.isLoadingEvents = false;
    return true;
  } catch (_err) {
    return false;
  }
}

function saveDiscoverCache() {
  try { sessionStorage.setItem(DISCOVER_CACHE_KEY, JSON.stringify(appState.events)); } catch (_err) { /* storage full or blocked */ }
}

async function fetchEventsFromSupabase() {
  if (!appState.events.length) appState.isLoadingEvents = true;
  appState.fetchErrorMessage = '';
  renderEvents();

  try {
    const { data, error } = await supabaseClient
      .from('events')
      .select('id, name, title, description, desc, organizer, organizer_name, organizer_id, submitted_by, campus, campus_name, venue, category, date, starts_at, price, ticket_price_ngn, tiers, image_url, status, voting_enabled')
      .eq('status', 'approved');

    appState.isLoadingEvents = false;

    if (error) {
      console.error('Error fetching events:', error);
      appState.fetchErrorMessage = error.message || 'Could not reach the events database.';
      appState.events = [];
      renderEvents();
      showToast('DATABASE ERROR', 'Unable to load events right now.', '⚠️');
      return;
    }

    const safeRows = Array.isArray(data)
      ? data.filter(row => row && typeof row === 'object' && !isPastEvent(getEventDateValue(row)))
      : [];
    await loadSoldCounts();
    appState.events = sortEventsByDateAsc(safeRows);
    saveDiscoverCache();
    renderEvents();
  } catch (_err) {
    appState.isLoadingEvents = false;
    appState.fetchErrorMessage = 'Unexpected network error while loading events.';
    appState.events = [];
    renderEvents();
    showToast('NETWORK ERROR', 'Unable to load events right now.', '⚠️');
  }
}

function renderPosterHtml(e) {
  const title = getEventTitle(e);
  const imageUrl = typeof e?.image_url === 'string' ? e.image_url.trim() : '';
  const safeUrl = imageUrl && /^(https?:\/\/|\/|\.\/|\.\.\/)/i.test(imageUrl) ? esc(imageUrl) : '';

  if (!safeUrl) {
    return `<div class="poster"><span>${esc(title)}</span></div>`;
  }

  return `
    <div class="poster has-image">
      <img
        class="poster-img"
        src="${esc(window.TLMotion ? TLMotion.resizedUrl(imageUrl, 640) : imageUrl)}"
        data-orig="${safeUrl}"
        alt="${esc(title)} event poster"
        loading="lazy"
        onload="this.classList.add('is-loaded')"
        onerror="TLMotion.imgFallback(this, function () { this.parentElement.classList.remove('has-image'); })"
      >
      <span>${esc(title)}</span>
    </div>
  `;
}

/* "Find with TAL" (off until the ai-event-search function is deployed and its secrets are set). */
const AI_SEARCH_ENABLED = false;
let aiSearchIds = null; // null = normal keyword search; an array = only these event IDs

function aiSearchReset() {
  aiSearchIds = null;
  updateAiResultBar();
}

/* Shows "AI matched N events" with Clear while a TAL search is active. */
function updateAiResultBar() {
  const bar = document.getElementById('aiResultBar');
  if (!bar) return;
  const active = AI_SEARCH_ENABLED && aiSearchIds !== null;
  bar.hidden = !active;
  if (active) {
    const n = aiSearchIds.length;
    document.getElementById('aiResultText').textContent = `TAL matched ${n} event${n === 1 ? '' : 's'}`;
  }
}

function wireAiSearchControls() {
  const pill = document.getElementById('aiPillBtn');
  if (pill && !pill.dataset.ready) {
    pill.dataset.ready = '1';
    pill.addEventListener('click', () => runAiSearch());
  }
  const clear = document.getElementById('aiClearBtn');
  if (clear && !clear.dataset.ready) {
    clear.dataset.ready = '1';
    clear.addEventListener('click', () => { aiSearchReset(); renderEvents(); });
  }
}

async function runAiSearch() {
  const query = (document.getElementById('search')?.value || '').trim();
  if (query.length < 3) {
    showToast('TAL', 'Type a little more so we can search.');
    return;
  }
  const btn = document.getElementById('aiSearchBtn');
  const events = appState.events
    .filter(e => !isPastEvent(getEventDateValue(e)))
    .map(e => ({
      id: String(e.id),
      name: getEventTitle(e),
      date: getEventDateValue(e),
      campus: getEventCampus(e),
      venue: e.venue || '',
      category: getEventCategory(e),
      desc: getEventDescription(e),
    }));
  if (btn) btn.disabled = true;
  try {
    const { data, error } = await supabaseClient.functions.invoke('ai-event-search', { body: { query, events } });
    if (error || !data || !Array.isArray(data.ids)) {
      aiSearchIds = null;
      showToast('TAL', 'AI search is unavailable right now. Showing normal results.');
    } else {
      aiSearchIds = data.ids;
      if (!data.ids.length) showToast('TAL', 'No matches. Try different words.');
    }
  } catch {
    aiSearchIds = null;
    showToast('TAL', 'AI search is unavailable right now. Showing normal results.');
  } finally {
    if (btn) btn.disabled = false;
    updateAiResultBar();
    renderEvents();
  }
}

/* Floating "Find with TAL" button: drag it up or down, it snaps to the left or right edge
   when released. A tap (no drag) runs the search. Position is remembered on this device. */
const AI_FAB_KEY = 'tl_ai_fab';

function readAiFabPosition() {
  try {
    const saved = JSON.parse(localStorage.getItem(AI_FAB_KEY) || 'null');
    if (saved && (saved.side === 'left' || saved.side === 'right') && Number.isFinite(saved.top)) return saved;
  } catch (e) { /* storage blocked: use the default */ }
  return { side: 'right', top: Math.round(window.innerHeight / 2) };
}

function saveAiFabPosition(pos) {
  try { localStorage.setItem(AI_FAB_KEY, JSON.stringify(pos)); } catch (e) { /* ignore */ }
}

function placeAiFab(btn, pos) {
  const size = btn.offsetHeight || 60;
  const maxTop = Math.max(72, window.innerHeight - size - 120);
  const top = Math.min(Math.max(pos.top, 72), maxTop);
  btn.classList.toggle('is-left', pos.side === 'left');
  btn.style.top = top + 'px';
  return { side: pos.side, top };
}

function initAiFab() {
  const btn = document.getElementById('aiSearchBtn');
  if (!btn || btn.dataset.ready) return;
  btn.dataset.ready = '1';
  let pos = placeAiFab(btn, readAiFabPosition());
  let start = null;

  btn.addEventListener('pointerdown', (ev) => {
    start = { x: ev.clientX, y: ev.clientY, top: pos.top, moved: false };
    btn.setPointerCapture(ev.pointerId);
  });
  btn.addEventListener('pointermove', (ev) => {
    if (!start) return;
    const dx = ev.clientX - start.x;
    const dy = ev.clientY - start.y;
    if (!start.moved && Math.hypot(dx, dy) < 6) return;
    start.moved = true;
    btn.style.transition = 'none';
    pos = placeAiFab(btn, { side: pos.side, top: start.top + dy });
  });
  const finish = () => {
    if (!start) return;
    const wasDrag = start.moved;
    start = null;
    btn.style.transition = '';
    if (!wasDrag) { runAiSearch(); return; }
    const side = btn.getBoundingClientRect().left + btn.offsetWidth / 2 < window.innerWidth / 2 ? 'left' : 'right';
    pos = placeAiFab(btn, { side, top: pos.top });
    saveAiFabPosition(pos);
  };
  btn.addEventListener('pointerup', finish);
  btn.addEventListener('pointercancel', () => { start = null; btn.style.transition = ''; });
  window.addEventListener('resize', () => { pos = placeAiFab(btn, pos); });
}

function renderEvents() {
  const aiBtn = document.getElementById('aiSearchBtn');
  if (aiBtn && AI_SEARCH_ENABLED) {
    aiBtn.hidden = false;
    initAiFab();
    wireAiSearchControls();
    const pill = document.getElementById('aiPillBtn');
    const help = document.getElementById('aiHelp');
    if (pill) pill.hidden = false;
    if (help) help.hidden = false;
    updateAiResultBar();
  }
  syncFilterButtons();
  syncQuickChips();
  const countEl = document.getElementById('count');
  const grid = document.getElementById('eventGrid');
  if (!grid) return;

  if (appState.isLoadingEvents) {
    if (countEl) countEl.textContent = 'Loading…';
    if (window.TLMotion && document.getElementById('eventGrid')) { document.getElementById('eventGrid').innerHTML = TLMotion.skeletonCards(6); } else { renderGridMessage('Loading approved events…', 'Fetching the latest campus events from Supabase.'); }
    return;
  }

  if (appState.fetchErrorMessage) {
    if (countEl) countEl.textContent = '0 events';
    renderGridMessage(
      'Unable to load events',
      appState.fetchErrorMessage,
      `<button type="button" class="secondary" onclick="fetchEventsFromSupabase()">↻ Retry</button>`
    );
    return;
  }

  const isAuthenticated = Boolean(getAuthenticatedUserId());
  const q = document.getElementById('search')?.value || '';
  const c = document.getElementById('campus')?.value || 'all';
  const k = document.getElementById('category')?.value || 'all';
  const w = document.getElementById('when')?.value || 'all';

  const filtered = appState.events.filter(e =>
    !isPastEvent(getEventDateValue(e)) &&
    matchesCampusFilter(getEventCampus(e), c) &&
    matchesCategoryFilter(getEventCategory(e), k) &&
    matchesWhenFilter(getEventDateValue(e), w) &&
    matchesQuickPrice(e, quickFilters.price) &&
    matchesQuickDate(getEventDateValue(e), quickFilters.date) &&
    matchesSearchQuery(e, q) &&
    (aiSearchIds === null || aiSearchIds.includes(String(e.id)))
  );

  const list = sortEventsByDateAsc(filtered);

  if (countEl) countEl.textContent = list.length + (list.length === 1 ? ' event' : ' events');
  grid.innerHTML = '';

  if (!list.length) {
    const hasActiveFilters = Boolean(q.trim() || c !== 'all' || k !== 'all' || w !== 'all');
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

  const fragment = document.createDocumentFragment();

  list.forEach((e, index) => {
    const safeId = String(e?.id ?? `event-${index}`);
    const organizerVal = getEventOrganizer(e);
    const titleVal = getEventTitle(e);
    const descVal = getEventDescription(e);
    const campusVal = getEventCampus(e);
    const categoryVal = getEventCategory(e);
    const priceVal = getLowestTierPrice(e);
    const dateVal = getEventDateValue(e);

    const f = isEventOrganizerFollowed(e);
    const isPast = isPastEvent(dateVal);
    const soldOut = !isPast && isEventSoldOut(e);
    const article = document.createElement('article');
    article.className = 'card';
    article.dataset.eventId = safeId;

    const actionArea = isAuthenticated ? `
      <div class="actions">
        <button
          type="button"
          class="secondary follow-btn"
          aria-pressed="${f ? 'true' : 'false'}"
          onclick="toggleFollow('${esc(escAttr(safeId))}')"
        >${f ? 'Following' : '＋ Follow'}</button>
        <button type="button" onclick="eventDetails('${esc(escAttr(safeId))}')">${isPast ? 'View Pass' : 'View event'}</button>
      </div>
    ` : `
      <button type="button" class="auth-gate-btn" onclick="window.location.href='login.html'">
        🔐 Login or create account first
      </button>
    `;

    article.innerHTML = `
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
          <div class="pricewrap">
            <span class="price">${money(priceVal)}</span>
            ${soldOut ? '<span class="tag sold-out-tag">SOLD OUT</span>' : ''}
          </div>
          ${actionArea}
        </div>
      </div>`;
    fragment.appendChild(article);
  });

  grid.appendChild(fragment);
}

/* ==========================================================================
   7. ORGANIZER FOLLOWING (SUPABASE + CACHE FALLBACK)
   ========================================================================== */
function getFollowsFallbackStorageKey() {
  const uid = getAuthenticatedUserId();
  return uid ? `cv_follows_${uid}` : 'cv_follows_guest';
}

function writeFollowsCache() {
  writeStorageJson(localStorage, getFollowsFallbackStorageKey(), {
    ids: Array.from(appState.followedTargetIds),
    keys: Array.from(appState.followedFallbackKeys)
  });
}

function readFollowsCache() {
  const raw = readStorageJson(localStorage, getFollowsFallbackStorageKey(), null);
  const ids = new Set();
  const keys = new Set();

  if (Array.isArray(raw)) {
    raw.forEach(item => {
      const s = String(item ?? '').trim();
      if (!s) return;
      if (s.startsWith('name:')) keys.add(s.toLowerCase());
      else keys.add(`name:${normalizeToken(s)}`);
    });
  } else if (raw && typeof raw === 'object') {
    (Array.isArray(raw.ids) ? raw.ids : []).forEach(id => {
      if (id) ids.add(String(id).toLowerCase());
    });
    (Array.isArray(raw.keys) ? raw.keys : []).forEach(k => {
      if (k) keys.add(String(k).toLowerCase());
    });
  }

  return { ids, keys };
}

async function loadFollowsFromDatabase() {
  const uid = getAuthenticatedUserId();
  if (!uid) {
    appState.followedTargetIds = new Set();
    appState.followedFallbackKeys = new Set();
    return;
  }

  const columnPairs = [
    [appState.followsUserCol, appState.followsTargetCol],
    ['user_id', 'organizer_id'],
    ['follower_id', 'followed_id'],
    ['follower_id', 'organizer_id'],
    ['user_id', 'followed_id']
  ];

  for (const [uCol, tCol] of columnPairs) {
    const { data, error } = await supabaseClient
      .from('follows')
      .select('*')
      .eq(uCol, uid);

    if (!error) {
      appState.followsDbEnabled = true;
      appState.followsUserCol = uCol;
      appState.followsTargetCol = tCol;

      const nextIds = new Set();
      for (const row of Array.isArray(data) ? data : []) {
        const targetVal = row?.[tCol] ?? row?.organizer_id ?? row?.followed_id ?? row?.target_user_id;
        if (targetVal) nextIds.add(String(targetVal).toLowerCase());
      }

      const cached = readFollowsCache();
      appState.followedTargetIds = nextIds;
      appState.followedFallbackKeys = cached.keys;
      writeFollowsCache();
      return;
    }
  }

  appState.followsDbEnabled = false;
  const cached = readFollowsCache();
  appState.followedTargetIds = cached.ids;
  appState.followedFallbackKeys = cached.keys;
  showToast('FOLLOW SYNC WARNING', 'Could not sync follows from database; using local cache.', '⚠️');
}

function isEventOrganizerFollowed(ev) {
  const orgId = getEventOrganizerId(ev);
  if (orgId && appState.followedTargetIds.has(orgId.toLowerCase())) {
    return true;
  }
  const fallbackKey = getEventOrganizerFallbackKey(ev);
  return Boolean(fallbackKey && appState.followedFallbackKeys.has(fallbackKey));
}

function updateFollowButtonsInDom() {
  const grid = document.getElementById('eventGrid');
  if (!grid) return;

  for (const ev of appState.events) {
    const idStr = String(ev?.id ?? '');
    if (!idStr) continue;
    const isFollowed = isEventOrganizerFollowed(ev);
    const buttons = grid.querySelectorAll(`article[data-event-id="${CSS.escape(idStr)}"] .follow-btn`);
    buttons.forEach(btn => {
      btn.setAttribute('aria-pressed', isFollowed ? 'true' : 'false');
      btn.textContent = isFollowed ? 'Following' : '＋ Follow';
    });
  }
}

// Reads whether this account follows the organizer on the server. Returns null if it cannot tell.
async function readFollowRow(uid, organizerId) {
  try {
    const { data, error } = await TLMotion.timeout(
      supabaseClient.from('follows').select(appState.followsTargetCol)
        .eq(appState.followsUserCol, uid).eq(appState.followsTargetCol, organizerId).maybeSingle(),
      8000, 'The server took too long to answer.');
    return error ? null : !!data;
  } catch (_err) {
    return null;
  }
}

async function toggleFollow(eventId) {
  const authedUser = await requireAuthenticatedUser();
  if (!authedUser) return;

  const ev = appState.events.find(x => String(x?.id) === String(eventId));
  if (!ev) return;

  const uid = authedUser.id;
  const organizerName = getEventOrganizer(ev);
  const organizerId = getEventOrganizerId(ev);
  const fallbackKey = getEventOrganizerFallbackKey(ev);

  if (organizerId && appState.followsDbEnabled) {
    const targetLower = organizerId.toLowerCase();
    const wasFollowing = appState.followedTargetIds.has(targetLower);
    const setLocal = (on) => {
      if (on) {
        appState.followedTargetIds.add(targetLower);
        if (fallbackKey) appState.followedFallbackKeys.add(fallbackKey);
      } else {
        appState.followedTargetIds.delete(targetLower);
        if (fallbackKey) appState.followedFallbackKeys.delete(fallbackKey);
      }
      writeFollowsCache();
      updateFollowButtonsInDom();
    };

    // Optimistic: the button changes at once. Errors are corrected from the server's row.
    // On a timeout the write may still land, so the button is corrected again when it answers.
    const desired = !wasFollowing;
    setLocal(desired);
    const write = wasFollowing
      ? supabaseClient.from('follows').delete()
          .eq(appState.followsUserCol, uid).eq(appState.followsTargetCol, organizerId)
      : supabaseClient.from('follows').insert([{ [appState.followsUserCol]: uid, [appState.followsTargetCol]: organizerId }]);
    const pending = Promise.resolve(write);
    const successToast = () => showToast(
      desired ? 'ORGANIZER FOLLOWED' : 'ORGANIZER UNFOLLOWED',
      desired ? `You are now following ${organizerName}` : `You unfollowed ${organizerName}`,
      desired ? '⭐' : '👥'
    );

    let result = null;
    try {
      result = await TLMotion.timeout(pending, 8000, 'The server took too long to answer.');
    } catch (_timeout) {
      result = null;
    }

    if (result && !result.error) {
      successToast();
      return;
    }

    if (result && result.error) {
      console.error('Follow change failed:', result.error);
      const truth = await readFollowRow(uid, organizerId);
      setLocal(truth === null ? wasFollowing : truth);
      if ((truth === null ? wasFollowing : truth) === desired) {
        successToast(); // the change went through after all
      } else {
        showToast('FOLLOW ERROR', result.error.message || 'Could not update follow. Please try again.', '⚠️');
      }
      return;
    }

    // Timed out: show what the server has so far, then correct the button when the write answers.
    const truthNow = await readFollowRow(uid, organizerId);
    setLocal(truthNow === null ? wasFollowing : truthNow);
    showToast('FOLLOW PENDING', 'The connection is slow. We are still checking.', '⏳');
    pending.then((res) => {
      if (res && res.error) {
        setLocal(wasFollowing);
        showToast('FOLLOW ERROR', 'Could not update follow. Please try again.', '⚠️');
      } else {
        setLocal(desired);
        successToast();
      }
    }).catch(() => {});
    return;
  }

  if (!fallbackKey) {
    showToast('FOLLOW UNAVAILABLE', 'Organizer identifier is missing for this event.', '⚠️');
    return;
  }

  if (appState.followedFallbackKeys.has(fallbackKey)) {
    appState.followedFallbackKeys.delete(fallbackKey);
    writeFollowsCache();
    updateFollowButtonsInDom();
    showToast('ORGANIZER UNFOLLOWED', `You unfollowed ${organizerName}`, '👥');
  } else {
    appState.followedFallbackKeys.add(fallbackKey);
    writeFollowsCache();
    updateFollowButtonsInDom();
    showToast('ORGANIZER FOLLOWED', `You are now following ${organizerName}`, '⭐');
  }
}

/* ==========================================================================
   8. EVENT DETAILS & TICKET RESERVATION
   ========================================================================== */
function newTicketId() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const buf = new Uint32Array(8);
  crypto.getRandomValues(buf);
  return 'TL-' + Array.from(buf, n => chars[n % chars.length]).join('');
}

function getNormalizedTiers(e) {
  const fallbackPrice = getEventPrice(e);
  let tiers = e?.tiers;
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
    const rawLimit = t?.limit == null ? null : Number(t.limit);
    const limit = Number.isFinite(rawLimit) && rawLimit >= 0 ? rawLimit : null;
    const rawSize = Number(t?.table_size);
    const tableSize = Number.isInteger(rawSize) && rawSize >= 2 ? rawSize : null;
    return { name: cleanName, price: validPrice, limit, table_size: tableSize };
  });
}

// Sold-out labels. Counts come from tier_sold_counts() (totals only). A tier is sold out
// when its limit has been reached. Tiers without a limit never sell out.
async function loadSoldCounts() {
  appState.soldCounts = new Map();
  try {
    const { data, error } = await supabaseClient.rpc('tier_sold_counts');
    if (error || !Array.isArray(data)) return;
    data.forEach(row => appState.soldCounts.set(`${row.ev_id}|${row.tier}`, Number(row.sold_count) || 0));
  } catch (_err) {
    // Without counts, no sold-out labels are shown; sales still stop on the server.
  }
}

// Early bird prices, from early_bird_status(). Without them, regular prices show and the server still decides.
async function loadEarlyBirds() {
  appState.earlyBirds = new Map();
  try {
    const { data, error } = await supabaseClient.rpc('early_bird_status');
    if (error || !Array.isArray(data)) return;
    data.forEach(row => appState.earlyBirds.set(String(row.ev_id), row));
  } catch (_err) { /* no early bird labels */ }
}

function earlyBirdFor(eventObj, tier) {
  const eb = appState.earlyBirds?.get(String(eventObj?.id));
  return eb && tier && !tier.table_size && eb.tier === tier.name && eb.price < tier.price ? eb : null;
}

function earlyBirdNote(eb) {
  const parts = [];
  if (eb.max_passes) parts.push(`${Math.max(0, eb.max_passes - eb.used)} of ${eb.max_passes} left`);
  if (eb.ends_at) parts.push(`ends ${new Date(eb.ends_at).toLocaleDateString('en-NG', { day: 'numeric', month: 'short', timeZone: 'Africa/Lagos' })}`);
  return `Early bird · ${parts.join(' · ')}`;
}

function isTierSoldOut(eventObj, tier) {
  if (!tier || tier.limit == null) return false;
  const sold = appState.soldCounts.get(`${eventObj?.id}|${tier.name}`) || 0;
  return sold >= tier.limit;
}

function isEventSoldOut(eventObj) {
  const tiers = getNormalizedTiers(eventObj);
  return tiers.length > 0 && tiers.every(t => isTierSoldOut(eventObj, t));
}

// Join the waitlist for a sold-out tier. The server checks the tier really is sold out.
async function joinWaitlist(eventId, idx) {
  const authedUser = await requireAuthenticatedUser();
  if (!authedUser) return;
  const e = appState.events.find(x => String(x?.id) === String(eventId));
  const tier = e ? getNormalizedTiers(e)[idx] : null;
  if (!tier) return;
  try {
    const { data, error } = await supabaseClient.rpc('join_waitlist', { p_event_id: eventId, p_tier_name: tier.name });
    if (error || !data || !data.ok) {
      showToast('WAITLIST', (data && data.error) || 'Could not join the waitlist. Please try again.', '⚠️');
      return;
    }
    showToast('ON THE WAITLIST', `We will tell you in your bell if a ${tier.name} pass is released.`, '✅');
  } catch (_err) {
    showToast('WAITLIST', 'Could not join the waitlist. Please try again.', '⚠️');
  }
}

// ---- Add to calendar ----
// Returns the start and end in calendar format, or null if the event has no usable date.
// Events with only a date are treated as all-day. Events with a time get a 3-hour default length.
function calendarTimes(e) {
  const raw = String(getEventDateValue(e) || '').trim();
  if (!raw) return null;
  if (isDateOnlyString(raw)) {
    const ymd = raw.replace(/-/g, '');
    const next = new Date(Date.UTC(Number(ymd.slice(0, 4)), Number(ymd.slice(4, 6)) - 1, Number(ymd.slice(6, 8)) + 1));
    return { allDay: true, start: ymd, end: next.toISOString().slice(0, 10).replace(/-/g, '') };
  }
  const start = parseDateSafe(raw);
  if (!start) return null;
  const end = new Date(start.getTime() + 3 * 3600e3);
  const fmt = (d) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  return { allDay: false, start: fmt(start), end: fmt(end) };
}

function calendarDetails(e) {
  const url = `${window.location.origin}${window.location.pathname}?event=${encodeURIComponent(e.id)}`;
  return `${getEventDescription(e)}\n${url}`;
}

function googleCalendarUrl(e) {
  const t = calendarTimes(e);
  if (!t) return '';
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: getEventTitle(e),
    dates: `${t.start}/${t.end}`,
    details: calendarDetails(e),
    location: [e.venue, getEventCampus(e)].filter(Boolean).join(', '),
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

function icsEscape(value) {
  return String(value || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}

function buildEventIcs(e) {
  const t = calendarTimes(e);
  if (!t) return null;
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const url = `${window.location.origin}${window.location.pathname}?event=${encodeURIComponent(e.id)}`;
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Tag Line//Events//EN',
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    `UID:${e.id}@taglinee.netlify.app`,
    `DTSTAMP:${stamp}`,
    t.allDay ? `DTSTART;VALUE=DATE:${t.start}` : `DTSTART:${t.start}`,
    t.allDay ? `DTEND;VALUE=DATE:${t.end}` : `DTEND:${t.end}`,
    `SUMMARY:${icsEscape(getEventTitle(e))}`,
    `LOCATION:${icsEscape([e.venue, getEventCampus(e)].filter(Boolean).join(', '))}`,
    `DESCRIPTION:${icsEscape(calendarDetails(e))}`,
    `URL:${url}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  // Calendar format: lines longer than 75 characters continue on the next line, starting with a space.
  const fold = (line) => { const parts = []; let rest = line; while (rest.length > 75) { parts.push(rest.slice(0, 75)); rest = ' ' + rest.slice(75); } parts.push(rest); return parts.join('\r\n'); };
  return lines.map(fold).join('\r\n');
}

function toggleCalendarMenu() {
  const menu = document.getElementById('calendarMenu');
  const btn = document.querySelector('.calendar-toggle');
  if (!menu) return;
  menu.hidden = !menu.hidden;
  if (btn) btn.setAttribute('aria-expanded', String(!menu.hidden));
}

function downloadEventIcs(eventId) {
  const e = appState.events.find(x => String(x?.id) === String(eventId));
  const ics = e ? buildEventIcs(e) : null;
  if (!ics) {
    showToast('CALENDAR', 'This event does not have a date to add.', '⚠️');
    return;
  }
  const safeName = (getEventTitle(e).replace(/[^A-Za-z0-9 _-]+/g, '').trim() || 'event').slice(0, 60);
  const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = `${safeName}.ics`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

async function eventDetails(id) {
  const authedUser = await requireAuthenticatedUser();
  if (!authedUser) return;

  const cleanId = String(id ?? '').trim();
  const e = appState.events.find(x => String(x?.id) === cleanId);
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
  const shareUrl = eventShareUrl(e.id);
  const calendarOk = !!calendarTimes(e);
  const googleUrl = calendarOk ? googleCalendarUrl(e) : '';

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
    <div class="share-row">
      <a class="share-btn" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(`${titleVal} ${shareUrl}`)}">Share on WhatsApp</a>
      <button type="button" class="share-btn" onclick="copyEventLink('${esc(escAttr(e.id))}')">Copy link</button>
      ${calendarOk ? `<button type="button" class="share-btn calendar-toggle" onclick="toggleCalendarMenu()" aria-expanded="false" aria-controls="calendarMenu">Add to calendar</button>` : ''}
    </div>
    ${calendarOk ? `
    <div class="calendar-menu" id="calendarMenu" hidden>
      <a class="calendar-opt" target="_blank" rel="noopener" href="${esc(googleUrl)}">Google Calendar</a>
      <button type="button" class="calendar-opt" onclick="downloadEventIcs('${esc(escAttr(e.id))}')">Apple / Outlook (.ics file)</button>
    </div>` : ''}
    ${isPast
      ? `<button type="button" disabled class="modal-cta disabled-pass">⌛ Event Has Ended</button>`
      : isEventSoldOut(e)
        ? `<button type="button" class="modal-cta" onclick="showTierSelection('${esc(escAttr(e.id))}')">Join waitlist</button>`
        : `<button type="button" class="modal-cta" onclick="showTierSelection('${esc(escAttr(e.id))}')">🎟️ Claim Ticket Pass</button>`
    }
    ${!isPast && categoryVal === 'Pageantry & Award Night' && e.voting_enabled === true
      ? `<a class="modal-vote-cta" href="voting.html?event=${encodeURIComponent(e.id)}" style="display:block;margin-top:12px;padding:14px;border-radius:999px;border:2px solid currentColor;text-align:center;font-weight:800;text-decoration:none;color:inherit">🗳️ Vote for contestants</a>`
      : ''}
  `);
}

// Plain event link. The event-share function returned its HTML as plain text, so it is not used for sharing.
function eventShareUrl(eventId) {
  return `${window.location.origin}${window.location.pathname}?event=${encodeURIComponent(eventId)}`;
}

async function copyEventLink(eventId) {
  const url = eventShareUrl(eventId);
  try {
    await navigator.clipboard.writeText(url);
    showToast('LINK COPIED', 'Share it with your group.', '🔗');
  } catch (err) {
    window.prompt('Copy this link:', url);
  }
}
window.copyEventLink = copyEventLink;

async function showTierSelection(eventId) {
  const authedUser = await requireAuthenticatedUser();
  if (!authedUser) return;

  const cleanId = String(eventId ?? '').trim();
  const e = appState.events.find(x => String(x?.id) === cleanId);
  if (!e) return;

  if (isPastEvent(getEventDateValue(e))) {
    showToast('EVENT ENDED', 'Tickets cannot be claimed for past events.', '⚠️');
    return;
  }

  const titleVal = getEventTitle(e);
  const tiers = getNormalizedTiers(e);

  const firstAvailable = tiers.findIndex(t => !isTierSoldOut(e, t));

  if (firstAvailable === -1) {
    const soldRows = tiers.map((tier, idx) => `
      <div class="tier-option is-sold-out">
        <div><strong>${esc(tier.name)}</strong> <em class="sold-out-note">Sold out</em></div>
        <button type="button" class="waitlist-btn" onclick="joinWaitlist('${esc(escAttr(e.id))}', ${idx})">Join waitlist</button>
      </div>`).join('');
    openModalWithContent(`
      <h2 id="modalTitle">Sold Out</h2>
      <p class="modal-sub">All passes for <strong>${esc(titleVal)}</strong> have been claimed. Join a waitlist and we will let you know if one is released.</p>
      <div class="tier-list">${soldRows}</div>
    `);
    return;
  }

  await loadEarlyBirds();

  const tierOptionsHTML = tiers.map((t, idx) => {
    const soldOut = isTierSoldOut(e, t);
    const eb = earlyBirdFor(e, t);
    const priceHTML = eb?.open ? `<s>${money(t.price)}</s> ${money(eb.price)}` : money(t.price);
    const ebHTML = !eb ? '' : eb.open
      ? `<small style="display:block">${esc(earlyBirdNote(eb))}</small>`
      : '<small style="display:block">Early bird: <em class="sold-out-note">Sold out</em></small>';
    return `
    <label class="tier-option${soldOut ? ' is-sold-out' : ''}">
      <div>
        <input type="radio" name="selectedTier" value="${esc(idx)}" ${idx === firstAvailable ? 'checked' : ''} ${soldOut ? 'disabled' : ''}>
        <strong>${esc(t.name)}</strong>${soldOut ? ' <em class="sold-out-note">Sold out</em>' : ''}
        ${soldOut ? `<button type="button" class="waitlist-btn" onclick="joinWaitlist('${esc(escAttr(e.id))}', ${idx})">Join waitlist</button>` : ''}
        ${soldOut ? '' : ebHTML}
      </div>
      <span class="tier-price">${priceHTML}${t.table_size ? `<br><small>Table of ${t.table_size} · ${money(Math.floor(t.price / t.table_size))} each</small>` : ''}</span>
    </label>`;
  }).join('');

  openModalWithContent(`
    <h2 id="modalTitle">Select Package / Table Tier</h2>
    <p class="modal-sub">Choose your pass or table tier for <strong>${esc(titleVal)}</strong>:</p>

    <form onsubmit="confirmTierTicket(event, '${esc(escAttr(e.id))}')">
      <div class="tier-list">
        ${tierOptionsHTML}
      </div>
      ${tiers.some(t => t.price > 0 && !t.table_size) ? `
      <div class="promo-entry">
        <label for="promoCodeInput">Promo code</label>
        <div class="promo-entry-row">
          <input id="promoCodeInput" type="text" maxlength="20" autocomplete="off" placeholder="Enter code">
          <button type="button" class="promo-apply-btn" onclick="applyPromoPreview('${esc(escAttr(e.id))}')">Apply</button>
        </div>
        <p id="promoResult" class="promo-result" aria-live="polite"></p>
      </div>` : ''}
      <button type="submit" class="modal-cta">Confirm &amp; Claim Pass</button>
      <p class="modal-sub legal-notice">By getting a pass you agree to our <a href="./terms.html">Terms</a> and <a href="./privacy.html">Privacy Policy</a>.</p>
    </form>
  `);
}

// Promo preview: shows the discount for the tier picked right now. The server checks the code again at payment.
async function applyPromoPreview(eventId) {
  const out = document.getElementById('promoResult');
  const input = document.getElementById('promoCodeInput');
  if (!out || !input) return;
  const code = input.value.trim();
  if (!code) { out.textContent = 'Enter a code first.'; out.className = 'promo-result'; return; }
  const e = appState.events.find(x => String(x?.id) === String(eventId));
  const rawIdx = Number(document.querySelector('input[name="selectedTier"]:checked')?.value);
  const tier = e ? getNormalizedTiers(e)[rawIdx] : null;
  if (!tier || !(tier.price > 0) || tier.table_size) {
    out.textContent = 'Choose a paid pass to use a code.';
    out.className = 'promo-result is-error';
    return;
  }
  if (earlyBirdFor(e, tier)?.open) {
    out.textContent = "Promo codes can't be combined with the early bird price.";
    out.className = 'promo-result is-error';
    window.appliedPromo = null;
    return;
  }
  const { data, error } = await supabaseClient.rpc('check_promo_code', {
    p_event_id: eventId, p_code: code, p_price_naira: Number(tier.price) || 0
  });
  if (error || !data) {
    out.textContent = 'Could not check the code. Try again.';
    out.className = 'promo-result is-error';
    window.appliedPromo = null;
    return;
  }
  if (!data.valid) {
    out.textContent = data.reason || 'This code is not valid.';
    out.className = 'promo-result is-error';
    window.appliedPromo = null;
    return;
  }
  window.appliedPromo = { eventId: String(eventId), code: code.toUpperCase() };
  out.textContent = `${data.code} applied: −${money(data.discount)}. You pay ${money(data.final_price)}.`;
  out.className = 'promo-result is-ok';
}

// Table booking form: the leader enters the other names. The leader is added automatically.
function openTableBookingForm(eventId, tierName) {
  const cleanId = String(eventId ?? '').trim();
  const e = appState.events.find(x => String(x?.id) === cleanId);
  const tier = e ? getNormalizedTiers(e).find(t => t.name === tierName) : null;
  if (!tier || !tier.table_size) {
    showToast('TABLE ERROR', 'This table is no longer available.', '⚠️');
    return;
  }
  const seats = tier.table_size;
  const share = Math.floor(tier.price / seats);
  const leaderShare = tier.price - share * (seats - 1);
  const rows = Array.from({ length: seats - 1 }, (_v, i) => `
      <label class="table-name-row">
        <span>Person ${i + 2}</span>
        <input type="text" name="member" required autocomplete="off" placeholder="Tag Line email or nickname">
      </label>`).join('');
  const leaderNote = leaderShare === share
    ? `Each person pays <strong>${money(share)}</strong>.`
    : `Each person pays <strong>${money(share)}</strong>. You cover <strong>${money(leaderShare)}</strong>, which includes the remainder.`;

  openModalWithContent(`
    <h2 id="modalTitle">Book ${esc(tier.name)}</h2>
    <p class="modal-sub">You are person 1 and you pay your share too. Enter the other ${seats - 1} people. Each must have a Tag Line account.</p>
    <p class="modal-sub">${leaderNote} Seats are held for 24 hours until each person pays.</p>
    <form onsubmit="submitTableBooking(event, '${esc(escAttr(cleanId))}', '${esc(escAttr(tier.name))}')">
      <div class="table-name-list">${rows}</div>
      <button type="submit" class="modal-cta">Reserve table</button>
    </form>
  `);
}

async function submitTableBooking(evt, eventId, tierName) {
  evt.preventDefault();
  const btn = evt.target?.querySelector('button[type="submit"]');
  const authedUser = await requireAuthenticatedUser();
  if (!authedUser) return;
  const names = Array.from(evt.target.querySelectorAll('input[name="member"]'))
    .map(i => i.value.trim())
    .filter(Boolean);
  const myEmail = String(authedUser.email || '').trim();
  if (!myEmail) {
    showToast('TABLE ERROR', 'Your account has no email address.', '⚠️');
    return;
  }
  if (btn) { btn.disabled = true; btn.textContent = 'Reserving table…'; }

  const { data, error } = await supabaseClient.rpc('create_ticket_table', {
    p_event: eventId,
    p_tier: tierName,
    p_identifiers: [myEmail, ...names],
  });
  if (error) {
    if (btn) { btn.disabled = false; btn.textContent = 'Reserve table'; }
    showToast('TABLE ERROR', error.message || 'Could not reserve this table.', '⚠️');
    return;
  }
  closeModal();
  showToast('TABLE RESERVED', `Seats are held for 24 hours. Each person pays their share ₦${Number(data?.share_naira ?? 0).toLocaleString('en-NG')} from their tickets page.`, '✅');
  setTimeout(() => { window.location.href = 'ticket.html'; }, 1800);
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

  const { data: dbEvent, error: dbEventErr } = await supabaseClient
    .from('events')
    .select('*')
    .eq('id', cleanEventId)
    .eq('status', 'approved')
    .maybeSingle();

  const e = (!dbEventErr && dbEvent) ? dbEvent : appState.events.find(x => String(x?.id) === cleanEventId);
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

  if (chosenTier.table_size) {
    // Table tiers: the leader names the table first. Each named person then pays their own share.
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Confirm & Claim Pass';
    }
    openTableBookingForm(cleanEventId, chosenTier.name);
    return;
  }

  if (chosenTier.price > 0) {
    // Paid tiers: the server prices the ticket and starts Paystack checkout. The ticket is created by the webhook after payment.
    let payData = null;
    try {
      const { data: sessionData } = await supabaseClient.auth.getSession();
      const accessToken = sessionData?.session?.access_token || SUPABASE_ANON_KEY;
      const resp = await fetch(`${SUPABASE_URL}/functions/v1/paystack-initialize`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'apikey': SUPABASE_ANON_KEY,
          'Authorization': `Bearer ${accessToken}`
        },
        body: JSON.stringify({
          event_id: cleanEventId,
          tier_name: chosenTier.name,
          early_bird_price: earlyBirdFor(e, chosenTier)?.open || undefined,
          promo_code: !earlyBirdFor(e, chosenTier)?.open && window.appliedPromo && window.appliedPromo.eventId === String(cleanEventId) ? window.appliedPromo.code : undefined
        })
      });
      payData = await resp.json().catch(() => ({}));
      if (!resp.ok || !payData.authorization_url) {
        throw new Error(payData.error || 'Could not start payment.');
      }
    } catch (err) {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Confirm & Claim Pass';
      }
      showToast('PAYMENT ERROR', err.message || 'Could not start payment.', '⚠️');
      return;
    }
    window.location.href = payData.authorization_url;
    return;
  }

  // claim_free_pass checks the event, the tier, the limit and the one-pass rule on the server.
  const { data: claimData, error: claimError } = await supabaseClient.rpc('claim_free_pass', {
    p_event_id: e.id,
    p_tier_name: chosenTier.name
  });
  if (claimError || !claimData?.ok) {
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Confirm & Claim Pass';
    }
    showToast('BOOKING ERROR', claimData?.error || claimError?.message || 'Could not issue this pass.', '⚠️');
    return;
  }
  const ticketId = claimData.ticket_id;

  // Email the pass with its QR code. Not awaited: the pass is already issued.
  supabaseClient.functions.invoke('send-ticket-email', { body: { ticket_id: ticketId } })
    .catch(err => console.error('Pass email failed', err));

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
  window.TaglinePWA?.offerAfterClaim();
}

/* ==========================================================================
   9. GLOBAL EVENT LISTENERS & INITIALIZATION
   ========================================================================== */
document.addEventListener('keydown', event => {
  if (event.key !== 'Escape') return;
  const modalEl = document.getElementById('modal');
  if (modalEl && !modalEl.classList.contains('hidden')) {
    closeModal();
    return;
  }
});

supabaseClient.auth.onAuthStateChange(async (_event, session) => {
  appState.authSession = session || null;
  if (appState.authSession?.user) {
    await refreshAuthSession();
    await loadFollowsFromDatabase();
  } else {
    appState.verifiedProfile = null;
    appState.followedTargetIds = new Set();
    appState.followedFallbackKeys = new Set();
  }
  renderEvents();
});

window.scrollToEvents = scrollToEvents;
window.logout = logout;
window.renderEvents = renderEvents;
window.fetchEventsFromSupabase = fetchEventsFromSupabase;
window.resetFilters = resetFilters;
window.toggleFollow = toggleFollow;
window.eventDetails = eventDetails;
window.showTierSelection = showTierSelection;
window.openTableBookingForm = openTableBookingForm;
window.submitTableBooking = submitTableBooking;
window.confirmTierTicket = confirmTierTicket;
window.closeModal = closeModal;

(async function initPage() {
  consumeFlashToast();
  applyUrlCategoryFilter();
  await refreshAuthSession();
  await loadFollowsFromDatabase();
  if (restoreDiscoverCache()) renderEvents();
  await fetchEventsFromSupabase();
  // Opens an event shared as a link, e.g. ?event=ID.
  const sharedEventId = new URLSearchParams(window.location.search).get('event');
  if (sharedEventId) eventDetails(sharedEventId);
})();

