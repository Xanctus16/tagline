const SUPABASE_URL = 'https://ylbqwgigsvdrglgjcpyu.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InlsYnF3Z2lnc3ZkcmdsZ2pjcHl1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTI2NDQ1OTUsImV4cCI6MjEwODIyMDU5NX0.VjhL9UjElDZTdyjM3tX7qnk-8U_Qgrehq6yxkeVLELw';
const supabaseClient = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

// Mobile Menu Toggle Script
const menuToggle = document.getElementById('menuToggle');
const navLinksEl = document.getElementById('navLinks');
if (menuToggle && navLinksEl) {
  menuToggle.addEventListener('click', () => {
    navLinksEl.classList.toggle('active');
    menuToggle.textContent = navLinksEl.classList.contains('active') ? '✕' : '☰';
  });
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

// Check for pending redirects
const pendingToast = JSON.parse(sessionStorage.getItem('cv_flash_toast') || 'null');
if (pendingToast) {
  showToast(pendingToast.tag, pendingToast.msg, pendingToast.icon);
  sessionStorage.removeItem('cv_flash_toast');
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

  if (!user) {
    nav.innerHTML = `<a href="index.html">Discover</a><a href="login.html" class="active">Login</a>`;
    return;
  }

  const isOrganizer = user.role === 'organizer' || user.is_organizer === true;

  if (isOrganizer) {
    nav.innerHTML = `
      <a href="index.html">Discover</a>
      <a href="organizer_dashboard.html">My Dashboard</a>
      <a href="organizer.html">+ Create Event</a>
      <a href="verify.html">Scan Tickets</a>
      <a href="#" onclick="logout()" class="logout-btn">Logout (${esc(user.nickname || user.name)})</a>
    `;
  } else {
    nav.innerHTML = `
      <a href="index.html">Discover</a>
      <a href="ticket.html">My Tickets</a>
      <a href="organizers.html">Organizers</a>
      <a href="#" onclick="logout()" class="logout-btn">Logout (${esc(user.nickname || user.name)})</a>
    `;
  }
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

// One screen at a time: start, email sign-in, sign-up, or forgot password.
const AUTH_VIEWS = { start: 'authStart', login: 'loginForm', signup: 'signupForm', forgot: 'forgotForm' };
function showView(view) {
  Object.values(AUTH_VIEWS).forEach(id => document.getElementById(id).classList.add('hidden'));
  document.getElementById(AUTH_VIEWS[view]).classList.remove('hidden');
  document.getElementById('authStatus').innerHTML = '';
  if (view === 'login') document.getElementById('loginIdentifier').focus();
}
function switchForm(type) {
  showView(type === 'login' ? 'login' : 'signup');
}

// Last sign-in method, remembered on this device only, for the "Last used" badge.
const LAST_AUTH_KEY = 'lastUsedAuth';
function rememberAuthMethod(method) {
  try { localStorage.setItem(LAST_AUTH_KEY, method); } catch (e) { /* private browsing: skip */ }
}
function showLastUsedBadge() {
  let last = null;
  try { last = localStorage.getItem(LAST_AUTH_KEY); } catch (e) { last = null; }
  document.querySelectorAll('.auth-badge[data-method]').forEach(b => {
    b.classList.toggle('hidden', b.dataset.method !== last);
  });
}

// Google and Apple sign-in are placeholders until the providers are set up.
// TODO (owner): in the Supabase dashboard, enable Google and Apple under Authentication → Sign In / Providers,
// add the Google client ID and secret and the Apple service ID and key, then set OAUTH_ENABLED to true.
// TODO (developer): after the OAuth redirect, build cv_user from the Supabase session (same shape as the email login) before redirecting.
const OAUTH_ENABLED = false;
function startOAuth(provider) {
  const statusBox = document.getElementById('authStatus');
  if (!OAUTH_ENABLED) {
    statusBox.innerHTML = '<div class="notice">This sign-in method is coming soon. Use email for now.</div>';
    return;
  }
  supabaseClient.auth.signInWithOAuth({
    provider,
    options: { redirectTo: window.location.origin + '/login.html' }
  }).then(({ error }) => {
    if (error) statusBox.innerHTML = `<div class="notice warning">Error: ${esc(error.message)}</div>`;
    else rememberAuthMethod(provider);
  });
}

document.querySelectorAll('[data-view]').forEach(btn => {
  btn.addEventListener('click', () => showView(btn.dataset.view));
});
document.getElementById('emailBtn').addEventListener('click', () => showView('login'));
document.getElementById('googleBtn').addEventListener('click', () => startOAuth('google'));
document.getElementById('appleBtn').addEventListener('click', () => startOAuth('apple'));
showLastUsedBadge();

// Forgot password: show the email form, and back again
document.getElementById('forgotLink').addEventListener('click', (e) => { e.preventDefault(); showView('forgot'); });
document.getElementById('backToLoginLink').addEventListener('click', (e) => { e.preventDefault(); showView('login'); });

document.getElementById('forgotForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const statusBox = document.getElementById('authStatus');
  const email = document.getElementById('forgotEmail').value.trim();

  if (!email.includes('@')) {
    statusBox.innerHTML = '<div class="notice warning">Password reset works with an email address. If you signed up with only a phone number, please contact the Tag Line team.</div>';
    return;
  }

  statusBox.innerHTML = '<div class="notice">Sending reset link...</div>';
  try {
    // Our own function checks the account and sends the email through Brevo
    const res = await fetch(`${SUPABASE_URL}/functions/v1/request-password-reset`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: SUPABASE_ANON_KEY },
      body: JSON.stringify({ email })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Could not send the reset link. Please try again.');
    statusBox.innerHTML = `<div class="notice">${esc(data.message || 'If an account exists for that email, a reset link is on its way.')}</div>`;
  } catch (err) {
    statusBox.innerHTML = `<div class="notice warning">Error: ${esc(err.message)}</div>`;
  }
});

// Handle Login
document.getElementById('loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const statusBox = document.getElementById('authStatus');
  statusBox.innerHTML = '<div class="notice">Signing in...</div>';

  const identifier = document.getElementById('loginIdentifier').value.trim();
  const password = document.getElementById('loginPassword').value.trim();

  let loginEmail = identifier;
  if (!identifier.includes('@')) {
    const cleanPhone = identifier.replace(/\D/g, '');
    loginEmail = `phone_${cleanPhone}@tagline.local`;
  }

  const { data, error } = await supabaseClient.auth.signInWithPassword({
    email: loginEmail,
    password
  });

  if (error) {
    statusBox.innerHTML = `<div class="notice warning">Error: ${esc(error.message)}</div>`;
    return;
  }

  const userId = data.user.id;
  rememberAuthMethod('email');
  const meta = data.user.user_metadata || {};

  const userData = {
    id: userId,
    name: meta.name || 'User',
    nickname: meta.nickname || 'Member',
    campus: meta.campus || 'SDU, Ozoro',
    role: meta.role || 'user'
  };

  localStorage.setItem('cv_user', JSON.stringify(userData));

  // Set Toast Banner for destination
  sessionStorage.setItem('cv_flash_toast', JSON.stringify({
    tag: 'AUTHENTICATION',
    msg: 'Login successful. Welcome back!',
    icon: '🔐'
  }));

  if (userData.role === 'organizer') {
    window.location.href = 'organizer_dashboard.html';
  } else {
    window.location.href = 'index.html';
  }
});

// Handle Signup
document.getElementById('signupForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const statusBox = document.getElementById('authStatus');
  statusBox.innerHTML = '<div class="notice">Creating account...</div>';

  const name = document.getElementById('signupName').value.trim();
  const nickname = document.getElementById('signupNickname').value.trim();
  const phone = document.getElementById('signupPhone').value.trim();
  const campus = document.getElementById('signupCampus').value;
  const role = document.getElementById('signupRole').value;
  const optionalEmail = document.getElementById('signupEmail').value.trim();
  const password = document.getElementById('signupPassword').value.trim();
  const passwordProblem = window.TaglinePassword ? TaglinePassword.check(password) : '';
  if (passwordProblem) {
    statusBox.innerHTML = `<div class="notice warning">${esc(passwordProblem)}</div>`;
    return;
  }

  const cleanPhone = phone.replace(/\D/g, '');
  const authEmail = optionalEmail || `phone_${cleanPhone}@tagline.local`;

  const { data, error } = await supabaseClient.auth.signUp({
    email: authEmail,
    password,
    options: {
      data: { name, nickname, phone, campus, role: 'user' }
    }
  });

  if (error) {
    statusBox.innerHTML = `<div class="notice warning">Error: ${esc(error.message)}</div>`;
    return;
  }

  const userId = data.user?.id;
  rememberAuthMethod('email');

  const userData = {
    id: userId,
    name,
    nickname,
    phone,
    campus,
    role: 'user'
  };

  localStorage.setItem('cv_user', JSON.stringify(userData));

  // Set Toast Banner for destination
  sessionStorage.setItem('cv_flash_toast', JSON.stringify({
    tag: 'ACCOUNT CREATED',
    msg: role === 'organizer'
      ? 'Account created. Organizer access is granted after review.'
      : 'Account created successfully. Welcome to TagLine!',
    icon: '🎉'
  }));

  window.location.href = role === 'organizer' ? 'verify_organizer.html' : 'index.html';
});

window.switchForm = switchForm;
window.logout = logout;

renderNavbar();
