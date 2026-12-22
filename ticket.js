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

function goToCategory(categoryName) {
  setDrawerOpen(false);
  window.location.href = `index.html?category=${encodeURIComponent(categoryName)}`;
}

function renderNavbar() {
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
      <a href="index.html">✦ Discover</a>
      <a href="ticket.html" class="active">🎟️ My Tickets</a>
      <a href="organizers.html">⭐ Organizers</a>
    </div>
    ${categoryShortcuts}
    ${hostSection}
    <div class="nav-group">
      <div class="nav-label">Account</div>
      <a href="#" onclick="logout()" class="logout-btn">Logout (${esc(user.nickname)})</a>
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

async function loadUserTickets() {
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

  const grid = document.getElementById('ticketGrid');
  if (!grid) return;
  grid.innerHTML = '<div class="empty">Loading your tickets...</div>';

  // Query Supabase tickets strictly for current user ID
  const { data: remoteTickets, error } = await supabaseClient
    .from('tickets')
    .select('*, events(*)')
    .eq('user_id', user.id);

  // Strict filter on localStorage backup
  let localTickets = [];
  try {
    localTickets = JSON.parse(localStorage.getItem('cv_tickets') || '[]');
  } catch (e) {
    localTickets = [];
  }
  const userLocalTickets = localTickets.filter(t => String(t.user_id) === String(user.id));

  const allTickets = (!error && remoteTickets && remoteTickets.length > 0)
    ? remoteTickets
    : userLocalTickets;

  grid.innerHTML = '';

  if (!allTickets.length) {
    grid.innerHTML = `<div class="empty">You have not booked any event passes yet.<br><br><a href="index.html"><button type="button">Explore Events</button></a></div>`;
    return;
  }

  allTickets.forEach(t => {
    const card = document.createElement('div');
    card.className = 'card';
    card.id = `ticketCard-${esc(t.id)}`;
    const eventName = t.events?.name || t.name || 'Campus Event';
    const eventCampus = t.events?.campus || t.campus || 'Main Campus';
    const eventVenue = t.events?.venue || t.venue || 'Campus Center';
    const ended = ['used', 'refunded', 'cancelled'].includes(t.status);
    const statusLabel = t.status === 'used' ? 'USED · CHECKED IN'
      : t.status === 'refunded' ? 'REFUNDED'
      : t.status === 'cancelled' ? 'EVENT CANCELLED'
      : 'VALID ENTRY PASS';
    const endedMsg = t.status === 'used' ? 'Thanks for coming. This pass was used for entry.'
      : t.status === 'refunded' ? 'This pass no longer works. Your refund arrives within 2 working days.'
      : t.status === 'cancelled' ? 'This event was cancelled. Your refund is on its way.'
      : '';
    card.className = `card ticket-pass${ended ? ' is-ended' : ''}`;

    card.innerHTML = `
      <div class="tp-head"><span class="tp-brand"><span class="tp-star">✦</span> TAG LINE</span><span class="tp-pill">DIGITAL PASS</span></div>
      <div class="tp-center">
        <span class="tp-status">${statusLabel}</span>
        <div class="tp-id">PASS ID ${esc(t.id)}</div>
        <h3>${esc(eventName)}</h3>
      </div>
      <dl class="pass-facts tp-facts">
        <div><dt>Date</dt><dd>${esc(t.events?.date || t.date || 'Date not specified')}</dd></div>
        <div><dt>Campus</dt><dd>${esc(eventCampus)}</dd></div>
        <div><dt>Venue</dt><dd>${esc(eventVenue)}</dd></div>
      </dl>
      <div class="tp-perf"></div>
      ${ended
        ? `<div class="tp-ended"><p>${endedMsg}</p><span class="tp-stamp">${esc(statusLabel.split(' · ')[0])}</span></div>`
        : `<div class="qr-wrap"><div class="qr-box" data-qr="${esc(t.id)}"></div><p class="qr-hint">Show this QR code at the entrance</p></div>`}
      <div class="tp-actions">
        ${ended ? '' : `<button type="button" class="download-btn" onclick="downloadTicketImage('${esc(escAttr(t.id))}')">Download pass image</button>`}
        ${ended ? '' : `<button type="button" class="download-btn" onclick="resendPassEmail('${esc(escAttr(t.id))}', this)">Email me this pass</button>`}
        ${t.status === 'valid' && Number(t.price) > 0 ? `<button type="button" class="download-btn" onclick="requestRefund('${esc(escAttr(t.id))}', this)">Request refund (97%)</button>` : ''}
      </div>
    `;
    grid.appendChild(card);
    if (window.TagLineQR) TagLineQR.mount(card);
  });
}

function downloadTicketImage(ticketId) {
  const cardEl = document.getElementById(`ticketCard-${ticketId}`);
  if (!cardEl) return;

  showToast('PREPARING DOWNLOAD', 'Generating pass image...', '📥');

  const downloadBtn = cardEl.querySelector('.download-btn');
  if (downloadBtn) downloadBtn.style.display = 'none';

  html2canvas(cardEl, { scale: 3, backgroundColor: '#FFFBF3' }).then(canvas => {
    if (downloadBtn) downloadBtn.style.display = 'block';

    const link = document.createElement('a');
    link.download = `TagLine-Pass-${ticketId}.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();

    showToast('DOWNLOAD COMPLETE', 'Pass image saved to your device!', '✅');
  }).catch(() => {
    if (downloadBtn) downloadBtn.style.display = 'block';
    showToast('DOWNLOAD ERROR', 'Failed to generate image.', '⚠️');
  });
}

window.goToCategory = goToCategory;
window.logout = logout;
async function resendPassEmail(ticketId, btn) {
  const original = btn.textContent;
  btn.disabled = true;
  btn.textContent = 'Sending...';
  try {
    const { data: sessionData } = await supabaseClient.auth.getSession();
    const token = sessionData?.session?.access_token;
    if (!token) throw new Error('Please sign in first.');
    const resp = await fetch(`${SUPABASE_URL}/functions/v1/send-ticket-email`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'apikey': SUPABASE_ANON_KEY, 'Authorization': `Bearer ${token}` },
      body: JSON.stringify({ ticket_id: ticketId, resend: true })
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) throw new Error(data.error || 'Could not send the email.');
    if (data.emailed) showToast('EMAIL SENT', 'Your pass has been emailed to you.', '✉️');
    else if (data.reason === 'sent recently') showToast('ALREADY SENT', 'Please wait a few minutes before asking again.', '⚠️');
    else showToast('NOT SENT', data.reason || 'The email could not be sent.', '⚠️');
  } catch (err) {
    showToast('EMAIL ERROR', err.message, '⚠️');
  } finally {
    btn.disabled = false;
    btn.textContent = original;
  }
}
// Buyer asks for 97% back. Allowed only up to the event's refund cutoff (the server checks that).
async function requestRefund(ticketId, btn) {
  if (!window.confirm('Request a refund of 97% of what you paid? Your pass will stop working.')) return;
  const original = btn.textContent;
  btn.disabled = true;
  btn.textContent = 'Requesting...';
  try {
    const { data: sessionData } = await supabaseClient.auth.getSession();
    const token = sessionData?.session?.access_token;
    if (!token) throw new Error('Please sign in first.');
    const resp = await fetch(`${SUPABASE_URL}/functions/v1/request-refund`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'apikey': SUPABASE_ANON_KEY, 'Authorization': `Bearer ${token}` },
      body: JSON.stringify({ ticket_id: ticketId })
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) throw new Error(data.error || 'Could not request the refund.');
    showToast('REFUND REQUESTED', 'Your refund reaches your account within 2 working days.', '✅');
    setTimeout(() => window.location.reload(), 1500);
  } catch (err) {
    showToast('REFUND ERROR', err.message, '⚠️');
    btn.disabled = false;
    btn.textContent = original;
  }
}
window.requestRefund = requestRefund;
window.resendPassEmail = resendPassEmail;
window.downloadTicketImage = downloadTicketImage;

renderNavbar();
loadUserTickets();

// Returning from Paystack: the webhook may take a few seconds to create the ticket, so refresh until it appears.
(function waitForPaidTicket() {
  const ref = new URLSearchParams(window.location.search).get('paid');
  if (!ref) return;
  showToast('PAYMENT RECEIVED', 'Confirming your payment. Your pass will appear here shortly.', '🎟️');
  let tries = 0;
  const timer = setInterval(() => {
    tries += 1;
    loadUserTickets();
    if (tries >= 10) clearInterval(timer);
  }, 3000);
})();

// Show the Admin menu section to admins.
TagLineAdminNav.attach(supabaseClient);
