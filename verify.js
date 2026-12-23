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

function money(n) {
  return Number(n) === 0 ? 'Free' : '₦' + Number(n).toLocaleString('en-NG');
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

  if (!user || user.role !== 'organizer') {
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

  nav.innerHTML = `
    <div class="nav-group">
      <div class="nav-label">Explore</div>
      <a href="index.html">✦ Discover</a>
      <a href="ticket.html">🎟️ My Tickets</a>
      <a href="organizers.html">⭐ Organizers</a>
    </div>
    <div class="nav-group">
      <div class="nav-label">Vibes &amp; Categories</div>
      <button type="button" class="side-link" onclick="goToCategory('Music & Nightlife')">🎵 Music &amp; Nightlife</button>
      <button type="button" class="side-link" onclick="goToCategory('Comedy')">🎤 Comedy</button>
      <button type="button" class="side-link" onclick="goToCategory('Game Fest/Tournament')">🎮 Gaming</button>
      <button type="button" class="side-link" onclick="goToCategory('Campus Carnival')">🎪 Campus Carnival</button>
    </div>
    <div class="nav-group">
      <div class="nav-label">Host Tools</div>
      <a href="organizer_dashboard.html">📊 My Dashboard</a>
      <a href="organizer.html">+ Create Event</a>
      <a href="verify.html" class="active">🔍 Scan Tickets</a>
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

async function findTicketByCode(code) {
  const joined = await supabaseClient
    .from('tickets')
    .select('*, events(*)')
    .eq('id', code)
    .maybeSingle();

  if (!joined.error && joined.data) {
    return { ticket: joined.data, error: null };
  }

  const plain = await supabaseClient
    .from('tickets')
    .select('*')
    .eq('id', code)
    .maybeSingle();

  if (plain.error) {
    return { ticket: null, error: plain.error };
  }

  if (!plain.data) {
    return { ticket: null, error: null };
  }

  let eventObj = null;
  if (plain.data.event_id) {
    const { data: ev } = await supabaseClient
      .from('events')
      .select('*')
      .eq('id', plain.data.event_id)
      .maybeSingle();
    eventObj = ev || null;
  }

  return {
    ticket: { ...plain.data, events: eventObj },
    error: null
  };
}

// ---- Offline check-in ----
// Organizers save an event's passes to this device while online. Scans made with no signal
// are checked against that saved list, kept on the device, and sent to the server when
// signal returns. A pass scanned offline can still be used at another door until it syncs.
const OFFLINE_PREFIX = 'tl_offline_';

function readOffline(eventId) {
  try { return JSON.parse(localStorage.getItem(OFFLINE_PREFIX + eventId) || 'null'); } catch (_e) { return null; }
}

function writeOffline(eventId, data) {
  try { localStorage.setItem(OFFLINE_PREFIX + eventId, JSON.stringify(data)); return true; } catch (_e) { return false; }
}

function savedOfflineEventIds() {
  const ids = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(OFFLINE_PREFIX)) ids.push(k.slice(OFFLINE_PREFIX.length));
    }
  } catch (_e) { /* storage unavailable */ }
  return ids;
}

async function saveOfflineList(eventId) {
  const { data, error } = await supabaseClient
    .from('tickets')
    .select('id, status, tier_name, user_name, price')
    .eq('event_id', eventId);
  if (error) throw error;

  const existing = readOffline(eventId);
  const passes = {};
  (data || []).forEach(t => {
    passes[t.id] = { status: t.status, tier_name: t.tier_name, user_name: t.user_name, price: t.price };
  });
  // Keep scans that have not synced yet: those passes stay used on the new list too.
  (existing?.scans || []).forEach(s => { if (passes[s.id]) passes[s.id].status = 'used'; });

  const saved = writeOffline(eventId, {
    savedAt: Date.now(),
    passes,
    scans: existing?.scans || [],
    conflicts: existing?.conflicts || []
  });
  if (!saved) throw new Error('This device has no room to save the list. Free some storage and try again.');
  return Object.keys(passes).length;
}

function offlineCheckIn(eventId, code) {
  const d = readOffline(eventId);
  if (!d) {
    return { kind: 'warn', html: `<h2 class="result-status warn">⚠️ NO OFFLINE LIST</h2><p class="result-msg">Save this event's passes while online first.</p>` };
  }

  const p = d.passes[code];
  if (!p) {
    return { kind: 'warn', html: `<h2 class="result-status warn">⚠️ NOT ON SAVED LIST</h2><p class="result-msg">Reference code "${esc(code)}" is not in the saved list for this event. Check again when you are online.</p>` };
  }
  if (p.status === 'cancelled' || p.status === 'refunded') {
    return { kind: 'warn', html: `<h2 class="result-status warn">⚠️ NOT VALID FOR ENTRY</h2><p class="result-msg">This pass was ${p.status === 'cancelled' ? 'cancelled' : 'refunded'}. Do not admit this person.</p>` };
  }
  if (p.status === 'used') {
    return { kind: 'used', html: `<h2 class="result-status used">🛑 TICKET ALREADY USED</h2><p class="result-msg"><strong>Attendee:</strong> ${esc(p.user_name)}<br>Already checked in${d.scans.some(s => s.id === code) ? ' on this device' : ''}.</p>` };
  }
  if (p.status !== 'valid') {
    return { kind: 'warn', html: `<h2 class="result-status warn">⚠️ NOT VALID FOR ENTRY</h2><p class="result-msg">This pass is not paid or confirmed yet. Do not admit this person.</p>` };
  }

  p.status = 'used';
  d.scans.push({ id: code, at: Date.now() });
  writeOffline(eventId, d);
  const tierName = p.tier_name || 'Regular Pass';
  return {
    kind: 'valid',
    html: `<h2 class="result-status valid">✅ VALID — CHECKED IN OFFLINE</h2><div class="tier-badge">🏷️ ${esc(tierName)} • ${money(p.price || 0)}</div><p class="result-msg checked-in"><strong>Attendee:</strong> ${esc(p.user_name)}<br>Saved on this device. It will sync when you are online.</p>`
  };
}

// Sends this device's offline scans to the server. A scan that cannot be applied any more is
// kept as a conflict for the organizer to look at; it is never silently dropped.
async function syncOfflineScans(eventId) {
  const d = readOffline(eventId);
  if (!d || !d.scans.length) return { synced: 0, conflicts: 0 };

  let synced = 0;
  let conflicts = 0;
  const remaining = [];

  for (const s of d.scans) {
    const { data: updated, error } = await supabaseClient
      .from('tickets')
      .update({ status: 'used' })
      .eq('id', s.id)
      .eq('status', 'valid')
      .select('id');

    if (error) { remaining.push(s); continue; }      // still offline or server error: try again later
    if (updated && updated.length) { synced++; continue; }

    const { data: cur, error: curErr } = await supabaseClient
      .from('tickets').select('status').eq('id', s.id).maybeSingle();
    if (curErr) { remaining.push(s); continue; }

    conflicts++;
    d.conflicts = d.conflicts || [];
    d.conflicts.push({
      id: s.id,
      at: s.at,
      reason: cur?.status === 'used'
        ? 'Already checked in at another door'
        : `Pass is now ${cur?.status || 'not found'}`
    });
  }

  d.scans = remaining;
  writeOffline(eventId, d);
  return { synced, conflicts };
}

function renderOfflineCard() {
  const select = document.getElementById('offlineEvent');
  const statusEl = document.getElementById('offlineStatus');
  const syncBtn = document.getElementById('offlineSync');
  const conflictEl = document.getElementById('offlineConflicts');
  if (!select || !statusEl) return;

  const eventId = select.value;
  const d = eventId ? readOffline(eventId) : null;
  const offlineNow = !navigator.onLine;

  if (!eventId) {
    statusEl.textContent = offlineNow ? "You're offline. Choose an event that has a saved list." : 'Choose an event, then save its passes for offline use.';
  } else if (!d) {
    statusEl.textContent = offlineNow ? "You're offline. Save this event's passes while online first." : 'No passes saved on this device for this event yet.';
  } else {
    const count = Object.keys(d.passes).length;
    const when = new Date(d.savedAt).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    statusEl.textContent = `${count} passes saved on ${when}. ${d.scans.length} scan${d.scans.length === 1 ? '' : 's'} waiting to sync.${offlineNow ? " You're offline now." : ''}`;
  }

  if (syncBtn) syncBtn.hidden = !(d && d.scans.length) || offlineNow;

  if (conflictEl) {
    const list = d?.conflicts || [];
    conflictEl.innerHTML = list.length
      ? `<p class="offline-warn"><strong>${list.length} scan${list.length === 1 ? '' : 's'} need${list.length === 1 ? 's' : ''} a look:</strong></p>` +
        list.map(c => `<div class="offline-conflict">${esc(c.id)} · ${esc(c.reason)} · ${esc(new Date(c.at).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }))}</div>`).join('') +
        `<button type="button" class="offline-dismiss" id="offlineDismiss">Mark as reviewed</button>`
      : '';
  }
}

async function loadOfflineEvents() {
  const select = document.getElementById('offlineEvent');
  if (!select) return;
  let user = null;
  try { user = JSON.parse(localStorage.getItem('cv_user') || 'null'); } catch (_e) { user = null; }
  const uid = user?.id;

  const current = select.value;
  select.innerHTML = '<option value="">Choose an event</option>';
  if (uid && navigator.onLine) {
    const { data } = await supabaseClient
      .from('events')
      .select('id, title, name, date')
      .or(`submitted_by.eq.${uid},organizer_id.eq.${uid}`);
    (data || []).forEach(ev => {
      const opt = document.createElement('option');
      opt.value = ev.id;
      opt.textContent = ev.title || ev.name || 'Event';
      select.appendChild(opt);
    });
  }
  // Keep saved events selectable even when offline
  savedOfflineEventIds().forEach(id => {
    if (!select.querySelector(`option[value="${CSS.escape(id)}"]`)) {
      const opt = document.createElement('option');
      opt.value = id;
      opt.textContent = 'Saved event (offline)';
      select.appendChild(opt);
    }
  });
  if (current && select.querySelector(`option[value="${CSS.escape(current)}"]`)) select.value = current;
  renderOfflineCard();
}

async function syncAllOfflineScans() {
  if (!navigator.onLine) return;
  const statusEl = document.getElementById('offlineStatus');
  for (const id of savedOfflineEventIds()) {
    const r = await syncOfflineScans(id);
    if (r.synced || r.conflicts) {
      showToast('SYNCED', `${r.synced} offline scan${r.synced === 1 ? '' : 's'} sent.${r.conflicts ? ` ${r.conflicts} need a look.` : ''}`, r.conflicts ? '⚠️' : '✅');
    }
  }
  renderOfflineCard();
  if (statusEl && !navigator.onLine) statusEl.textContent = "You're offline.";
}

function handleOfflineScan(code, resultBox) {
  const eventId = document.getElementById('offlineEvent')?.value || '';
  if (!eventId) {
    resultBox.innerHTML = `<h2 class="result-status warn">⚠️ CHOOSE AN EVENT</h2><p class="result-msg">Offline, pick the event in "Offline check-in" first.</p>`;
    return;
  }
  const r = offlineCheckIn(eventId, code);
  resultBox.innerHTML = r.html;
  showToast(r.kind === 'valid' ? 'OFFLINE CHECK-IN' : 'CHECK-IN', code, r.kind === 'valid' ? '✅' : '⚠️');
  renderOfflineCard();
}

const offlineSaveBtn = document.getElementById('offlineSave');
if (offlineSaveBtn) {
  offlineSaveBtn.addEventListener('click', async () => {
    const eventId = document.getElementById('offlineEvent')?.value || '';
    if (!eventId) { showToast('CHOOSE AN EVENT', 'Pick an event to save its passes.', '⚠️'); return; }
    if (!navigator.onLine) { showToast('OFFLINE', 'Save the list while you have signal.', '📴'); return; }
    offlineSaveBtn.disabled = true;
    offlineSaveBtn.textContent = 'Saving…';
    try {
      const n = await saveOfflineList(eventId);
      showToast('PASSES SAVED', `${n} passes saved for offline check-in.`, '✅');
    } catch (err) {
      showToast('SAVE FAILED', err.message || 'Could not save the passes.', '⚠️');
    } finally {
      offlineSaveBtn.disabled = false;
      offlineSaveBtn.textContent = 'Save passes for offline';
      renderOfflineCard();
    }
  });
}

const offlineSyncBtn = document.getElementById('offlineSync');
if (offlineSyncBtn) {
  offlineSyncBtn.addEventListener('click', async () => {
    offlineSyncBtn.disabled = true;
    await syncAllOfflineScans();
    offlineSyncBtn.disabled = false;
  });
}

document.getElementById('offlineEvent')?.addEventListener('change', renderOfflineCard);
document.getElementById('offlineConflicts')?.addEventListener('click', (e) => {
  if (!e.target.matches('#offlineDismiss')) return;
  const eventId = document.getElementById('offlineEvent')?.value || '';
  const d = eventId ? readOffline(eventId) : null;
  if (d) { d.conflicts = []; writeOffline(eventId, d); }
  renderOfflineCard();
});

window.addEventListener('online', () => { syncAllOfflineScans(); loadOfflineEvents(); });
window.addEventListener('offline', renderOfflineCard);

const verifyForm = document.getElementById('verifyForm');
if (verifyForm) {
  verifyForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const codeInput = document.getElementById('ticketCode');
    const code = codeInput.value.trim().toUpperCase();
    const resultBox = document.getElementById('verifyResult');

    resultBox.style.display = 'block';

    if (!navigator.onLine) {
      handleOfflineScan(code, resultBox);
      codeInput.value = '';
      return;
    }

    resultBox.innerHTML = '<p class="result-loading">Searching ticket database...</p>';

    const { ticket, error } = await findTicketByCode(code);

    // Lost signal mid-lookup: use the saved list if this event has one
    if (error && document.getElementById('offlineEvent')?.value && readOffline(document.getElementById('offlineEvent').value)) {
      handleOfflineScan(code, resultBox);
      codeInput.value = '';
      return;
    }

    if (error) {
      console.error('Ticket lookup error:', error);
      resultBox.innerHTML = `
        <h2 class="result-status warn">⚠️ LOOKUP ERROR</h2>
        <p class="result-msg">${esc(error.message || 'Could not query ticket database.')}</p>
      `;
      showToast('LOOKUP ERROR', `Could not check ticket ${code}.`, '⚠️');
      return;
    }

    if (!ticket) {
      resultBox.innerHTML = `
        <h2 class="result-status warn">⚠️ INVALID / NOT FOUND</h2>
        <p class="result-msg">Reference code "${esc(code)}" does not exist.</p>
      `;
      showToast('INVALID PASS', `Ticket ${code} was not found.`, '⚠️');
      return;
    }

    const tierName = ticket.tier_name || 'Regular Pass';
    const priceText = money(ticket.price || 0);
    const eventName = ticket.events?.name || ticket.event_name || 'Event';

    if (ticket.status === 'cancelled' || ticket.status === 'refunded') {
      resultBox.innerHTML = `
        <h2 class="result-status warn">⚠️ NOT VALID FOR ENTRY</h2>
        <p class="result-msg">
          <strong>Event:</strong> ${esc(eventName)}<br>
          <strong>Status:</strong> ${ticket.status === 'cancelled' ? 'The event was cancelled.' : 'This pass was refunded.'}<br>
          Do not admit this person.
        </p>
      `;
      showToast('PASS NOT VALID', `Ticket ${code} is not valid for entry.`, '⚠️');
      return;
    }

    if (ticket.status === 'used') {
      resultBox.innerHTML = `
        <h2 class="result-status used">🛑 TICKET ALREADY USED</h2>
        <div class="tier-badge used-tier">🏷️ ${esc(tierName)} • ${priceText}</div>
        <p class="result-msg">
          <strong>Attendee:</strong> ${esc(ticket.user_name)}<br>
          <strong>Event:</strong> ${esc(eventName)}<br>
          <strong>Status:</strong> Already scanned at door.
        </p>
      `;
      showToast('DUPLICATE PASS', `Ticket ${code} has already been checked in!`, '🛑');
      return;
    }

    const { data: updated, error: updateError } = await supabaseClient
      .from('tickets')
      .update({ status: 'used' })
      .eq('id', code)
      .eq('status', 'valid')
      .select('id');

    if (updateError || !updated || !updated.length) {
      resultBox.innerHTML = `
        <h2 class="result-status warn">⚠️ CHECK-IN NOT SAVED</h2>
        <p class="result-msg">
          ${updateError ? esc(updateError.message) : 'Another scanner may have just used this pass, or this account is not allowed to check in passes.'}<br>
          Do not admit this person until it is resolved.
        </p>
      `;
      showToast('CHECK-IN FAILED', `Ticket ${code} was not marked as used.`, '⚠️');
      return;
    }

    let localTickets = JSON.parse(localStorage.getItem('cv_tickets') || '[]');
    localTickets = localTickets.map(t => t.id === code ? { ...t, status: 'used' } : t);
    localStorage.setItem('cv_tickets', JSON.stringify(localTickets));

    resultBox.innerHTML = `
      <h2 class="result-status valid">✅ VALID — CHECKED IN</h2>
      <div class="tier-badge">🏷️ ${esc(tierName)} • ${priceText}</div>
      <p class="result-msg checked-in">
        <strong>Attendee:</strong> ${esc(ticket.user_name)}<br>
        <strong>Event:</strong> ${esc(eventName)}<br>
        <strong>Status:</strong> Pass redeemed successfully.
      </p>
    `;

    showToast('ENTRY VERIFIED', `Pass ${code} (${tierName}) redeemed for ${ticket.user_name}!`, '✅');
    codeInput.value = '';
  });
}

// ---- QR camera scanner (html5-qrcode is loaded only when the button is tapped) ----
const SCAN_LIB_URL = 'https://cdn.jsdelivr.net/npm/html5-qrcode@2.3.8/html5-qrcode.min.js';
const SCAN_LABEL_IDLE = '📷 Scan QR code with camera';
const scanToggle = document.getElementById('scanToggle');
const qrReaderEl = document.getElementById('qrReader');
const scanMsg = document.getElementById('scanMsg');
let qrScanner = null;
let scanning = false;
let scannerBusy = false;
let lastBadScan = { text: '', at: 0 };

function setScanMsg(text) {
  if (scanMsg) scanMsg.textContent = text || '';
}

function loadScanLib() {
  if (window.Html5Qrcode) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = SCAN_LIB_URL;
    s.onload = () => (window.Html5Qrcode ? resolve() : reject(new Error('The scanner failed to start. Type the code instead.')));
    s.onerror = () => reject(new Error('Could not load the scanner. Check your connection, or type the code instead.'));
    document.head.appendChild(s);
  });
}

// Pass codes look like TL-ABCD2345 (older ones are shorter). Anything else is not ours.
function codeFromQrText(text) {
  const m = String(text || '').toUpperCase().match(/\bTL-[A-Z0-9]{4,12}\b/);
  return m ? m[0] : null;
}

async function stopScanner(label) {
  if (qrScanner && scanning) {
    try { await qrScanner.stop(); } catch (e) { /* already stopped */ }
  }
  if (qrScanner) {
    try { qrScanner.clear(); } catch (e) { /* nothing to clear */ }
  }
  scanning = false;
  qrReaderEl.hidden = true;
  scanToggle.textContent = label || SCAN_LABEL_IDLE;
}

function submitVerifyForm() {
  if (verifyForm.requestSubmit) verifyForm.requestSubmit();
  else verifyForm.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
}

let handlingScan = false;
async function onScanSuccess(text) {
  const code = codeFromQrText(text);
  if (!code) {
    const now = Date.now();
    if (text !== lastBadScan.text || now - lastBadScan.at > 3000) {
      lastBadScan = { text, at: now };
      setScanMsg('That QR code is not a Tag Line pass. Keep scanning, or type the code.');
    }
    return;
  }
  if (handlingScan) return;     // the camera reports the same code many times per second
  handlingScan = true;
  try {
    document.getElementById('ticketCode').value = code;
    setScanMsg('Scanned ' + code);
    await stopScanner('📷 Scan next pass');
    submitVerifyForm();
  } finally {
    handlingScan = false;
  }
}

async function startScanner() {
  if (!window.isSecureContext) {
    setScanMsg('The camera only works on a secure (https) page. Type the code instead.');
    return;
  }
  setScanMsg('Starting camera…');
  try {
    await loadScanLib();
  } catch (err) {
    setScanMsg(err.message);
    return;
  }
  document.getElementById('verifyResult').style.display = 'none';
  qrReaderEl.hidden = false;
  qrScanner = new Html5Qrcode('qrReader');
  try {
    await qrScanner.start(
      { facingMode: 'environment' },
      { fps: 10, qrbox: (w, h) => { const s = Math.floor(Math.min(w, h) * 0.7); return { width: s, height: s }; } },
      onScanSuccess,
      () => {}
    );
    scanning = true;
    scanToggle.textContent = '✕ Stop camera';
    setScanMsg('Point the camera at the ticket QR code.');
  } catch (err) {
    console.error('Camera start failed:', err);
    await stopScanner();
    setScanMsg('Could not open the camera. Allow camera access in your browser, or type the code instead.');
  }
}

if (scanToggle) {
  scanToggle.addEventListener('click', async () => {
    if (scannerBusy) return;
    scannerBusy = true;
    try {
      if (scanning) { await stopScanner(); setScanMsg(''); }
      else await startScanner();
    } finally {
      scannerBusy = false;
    }
  });
}

window.goToCategory = goToCategory;
window.logout = logout;

renderSidebarNav();

loadOfflineEvents();
syncAllOfflineScans();

// Show the Admin menu section to admins.
TagLineAdminNav.attach(supabaseClient);
