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

const authCard = document.getElementById('authCard');
const authStatus = document.getElementById('authStatus');
let switching = false;

// Inline errors: highlight each field that fails and say why
function fieldProblem(input) {
  if (input.type === 'checkbox') return input.checked ? '' : 'Please tick this box to continue.';
  const value = input.value.trim();
  if (!value) return 'This field is required.';
  if (input.type === 'email' && input.validity.typeMismatch) return 'Enter a valid email address.';
  if (input.id === 'signupPassword' && window.TaglinePassword) return TaglinePassword.check(value);
  return '';
}

function setFieldError(input, message) {
  const field = input.closest('.field');
  const id = `${input.id}-error`;
  let note = document.getElementById(id);
  field.classList.toggle('has-error', !!message);
  if (!message) {
    if (note) note.remove();
    input.removeAttribute('aria-invalid');
    input.removeAttribute('aria-describedby');
    return;
  }
  if (!note) {
    note = document.createElement('p');
    note.id = id;
    note.className = 'field-error';
    field.appendChild(note);
  }
  note.textContent = message;
  input.setAttribute('aria-invalid', 'true');
  input.setAttribute('aria-describedby', id);
}

function validateForm(form) {
  const invalid = [...form.querySelectorAll('input[required]')].filter(input => {
    const message = fieldProblem(input);
    setFieldError(input, message);
    return message;
  });
  authStatus.innerHTML = invalid.length ? '<div class="notice warning">Please check the highlighted fields.</div>' : '';
  if (invalid.length) invalid[0].focus();
  return !invalid.length;
}

function clearErrors() {
  authCard.querySelectorAll('input[aria-invalid]').forEach(input => setFieldError(input, ''));
  authStatus.innerHTML = '';
}

authCard.addEventListener('input', (e) => {
  if (!e.target.hasAttribute('aria-invalid')) return;
  setFieldError(e.target, '');
  if (!authCard.querySelector('input[aria-invalid]')) authStatus.innerHTML = '';
});

// Feedback when leaving a field, so the user sees the problem before submitting.
authCard.addEventListener('focusout', (e) => {
  const input = e.target;
  if (!input.matches || !input.matches('input[required]') || input.type === 'checkbox' || !input.value.trim()) return;
  setFieldError(input, fieldProblem(input));
});

// Slide the panel across, swapping the forms while it covers the card
function switchForm(type) {
  if (switching || authCard.dataset.mode === type) return;

  const swap = () => {
    clearErrors();
    document.getElementById('loginForm').classList.remove('hidden');
    document.getElementById('forgotForm').classList.add('hidden');
    authCard.dataset.mode = type;
    const pane = document.getElementById(type === 'login' ? 'loginPane' : 'signupPane');
    pane.appendChild(authStatus);
    pane.querySelector('form:not(.hidden) h2').focus();
  };

  const animate = window.matchMedia('(min-width: 851px) and (prefers-reduced-motion: no-preference)').matches;
  if (!animate) { swap(); return; }

  switching = true;
  authCard.classList.add('sweeping');
  setTimeout(() => {
    swap();
    authCard.classList.remove('sweeping');
    switching = false;
  }, 320);
}

authCard.querySelectorAll('[data-switch]').forEach(btn => {
  btn.addEventListener('click', () => switchForm(btn.dataset.switch));
});

// Show / hide password
authCard.querySelectorAll('.pw-toggle').forEach(btn => {
  btn.addEventListener('click', () => {
    const input = document.getElementById(btn.dataset.target);
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    input.classList.toggle('revealed', show);
    btn.setAttribute('aria-pressed', String(show));
    btn.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
  });
});

// Forgot password: show the email form, and back again
function showForgotView(show) {
  clearErrors();
  document.getElementById('loginForm').classList.toggle('hidden', show);
  document.getElementById('forgotForm').classList.toggle('hidden', !show);
}
document.getElementById('forgotLink').addEventListener('click', (e) => { e.preventDefault(); showForgotView(true); });
document.getElementById('backToLoginLink').addEventListener('click', () => showForgotView(false));

document.getElementById('forgotForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!validateForm(e.currentTarget)) return;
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
  if (!validateForm(e.currentTarget)) return;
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
  if (!validateForm(e.currentTarget)) return;
  const statusBox = document.getElementById('authStatus');
  statusBox.innerHTML = '<div class="notice">Creating account...</div>';

  const name = document.getElementById('signupName').value.trim();
  const nickname = document.getElementById('signupNickname').value.trim();
  const phone = document.getElementById('signupPhone').value.trim();
  const campus = document.getElementById('signupCampus').value;
  const role = document.getElementById('signupRole').value;
  const optionalEmail = document.getElementById('signupEmail').value.trim();
  const password = document.getElementById('signupPassword').value.trim();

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

// Draw the menu from saved state straight away, then check it against the real Supabase session.
// If there is no session, the saved user is stale (for example after logging out elsewhere or a Back-button snapshot).
async function syncSessionState() {
  try {
    const { data } = await supabaseClient.auth.getSession();
    if (!data || !data.session) {
      localStorage.removeItem('cv_user');
    }
  } catch (e) {
    // If the check itself fails, keep the saved state rather than signing the user out by mistake.
  }
  renderNavbar();
}

renderNavbar();
syncSessionState();

// Pages restored from the browser's Back/Forward cache keep their old menu, so re-check them.
window.addEventListener('pageshow', (e) => {
  if (e.persisted) syncSessionState();
});
