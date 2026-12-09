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
    const statusClass = t.status === 'used' ? 'used' : '';

    card.innerHTML = `
      <div class="ticket-id">🎟️ ${esc(t.id)}</div>
      <h3>${esc(eventName)}</h3>
      <div class="meta">
        <span>📅 Date: ${esc(t.events?.date || t.date || 'Date not specified')}</span>
        <span>📍 Venue: ${esc(eventVenue)}</span>
        <span>🎓 Campus: ${esc(eventCampus)}</span>
      </div>
      <div class="tag ${statusClass}">${t.status === 'used' ? 'USED / CHECKED IN' : t.status === 'refunded' ? 'REFUNDED' : t.status === 'cancelled' ? 'EVENT CANCELLED' : 'VALID ENTRY PASS'}</div>
      ${['used', 'refunded', 'cancelled'].includes(t.status) ? '' : `<div class="qr-wrap"><div class="qr-box" data-qr="${esc(t.id)}"></div><p class="qr-hint">Show this QR code at the entrance</p></div>`}
      <button type="button" class="download-btn" onclick="downloadTicketImage('${esc(escAttr(t.id))}')">📥 Download Pass Image</button>
      ${['used', 'refunded', 'cancelled'].includes(t.status) ? '' : `<button type="button" class="download-btn" onclick="resendPassEmail('${esc(escAttr(t.id))}', this)">✉️ Email me this pass</button>`}
      ${t.status === 'valid' ? `<button type="button" class="download-btn" onclick="requestRefund('${esc(escAttr(t.id))}', this)">Request refund (97%)</button>` : ''}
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

// Event alerts: email opt-in and browser push. Push needs the VAPID public key below.
// Leave it empty until the key is set; the button then says alerts are not available yet.
const VAPID_PUBLIC_KEY = 'BGzctxdsudIjZN6YycOVeoTeXEgCMtfHHjBxeB8NuvdGBpUn5Wr8fyX9xIoQr8buKUjB4AogzQNdSM2NyQYBceo';

function setAlertStatus(text) {
  const el = document.getElementById('alertStatus');
  if (el) el.textContent = text;
}

function urlBase64ToUint8Array(b64) {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

async function initEventAlerts() {
  let user = null;
  try { user = JSON.parse(localStorage.getItem('cv_user') || 'null'); } catch (e) { user = null; }
  if (!user || !document.getElementById('alerts')) return;

  const emailBox = document.getElementById('alertEmail');
  const pushBtn = document.getElementById('alertPushBtn');

  const { data: prefs } = await supabaseClient
    .from('notification_prefs')
    .select('email_enabled')
    .eq('profile_id', user.id)
    .maybeSingle();
  emailBox.checked = !!(prefs && prefs.email_enabled);

  emailBox.addEventListener('change', async () => {
    const { error } = await supabaseClient
      .from('notification_prefs')
      .upsert({ profile_id: user.id, email_enabled: emailBox.checked, updated_at: new Date().toISOString() }, { onConflict: 'profile_id' });
    setAlertStatus(error ? 'Could not save your email choice. Try again.' : (emailBox.checked ? 'You will get event emails.' : 'Event emails are off.'));
  });

  const pushSupported = 'Notification' in window && 'serviceWorker' in navigator && 'PushManager' in window;
  if (!pushSupported) {
    pushBtn.disabled = true;
    pushBtn.textContent = 'Pop-up alerts are not supported on this browser';
    return;
  }
  if (!VAPID_PUBLIC_KEY) {
    pushBtn.disabled = true;
    pushBtn.textContent = 'Pop-up alerts are not available yet';
    return;
  }

  const reg = await navigator.serviceWorker.ready;
  const existing = await reg.pushManager.getSubscription();
  pushBtn.textContent = existing ? 'Turn off pop-up alerts' : 'Turn on pop-up alerts';

  pushBtn.addEventListener('click', async () => {
    pushBtn.disabled = true;
    try {
      const current = await reg.pushManager.getSubscription();
      if (current) {
        await supabaseClient.from('push_subscriptions').delete().eq('endpoint', current.endpoint);
        await current.unsubscribe();
        pushBtn.textContent = 'Turn on pop-up alerts';
        setAlertStatus('Pop-up alerts are off on this device.');
        return;
      }
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        setAlertStatus('Pop-up alerts stay off until you allow notifications in your browser.');
        return;
      }
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY),
      });
      const json = sub.toJSON();
      const { error } = await supabaseClient
        .from('push_subscriptions')
        .upsert({ endpoint: json.endpoint, profile_id: user.id, p256dh: json.keys.p256dh, auth: json.keys.auth }, { onConflict: 'endpoint' });
      if (error) throw error;
      pushBtn.textContent = 'Turn off pop-up alerts';
      setAlertStatus('Pop-up alerts are on for this device.');
    } catch (err) {
      setAlertStatus('Could not turn on pop-up alerts: ' + (err.message || err));
    } finally {
      pushBtn.disabled = false;
    }
  });
}

initEventAlerts();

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
