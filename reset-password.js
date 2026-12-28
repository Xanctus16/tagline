const SUPABASE_URL = 'https://ylbqwgigsvdrglgjcpyu.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InlsYnF3Z2lnc3ZkcmdsZ2pjcHl1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTI2NDQ1OTUsImV4cCI6MjEwODIyMDU5NX0.VjhL9UjElDZTdyjM3tX7qnk-8U_Qgrehq6yxkeVLELw';
const INVALID = 'This reset link has expired or was already used. Request a new one from the sign-in page.';

const token = new URLSearchParams(window.location.search).get('token') || '';

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
}

function setStatus(html) {
  document.getElementById('resetStatus').innerHTML = html;
}

if (token.length >= 20) {
  document.getElementById('resetForm').classList.remove('hidden');
} else {
  setStatus(`<div class="notice warning">${esc(INVALID)}</div>`);
}

document.getElementById('resetForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  // Trim like sign-up and sign-in do, so the saved password matches what the person types at login
  const pw = document.getElementById('newPassword').value.trim();
  const confirm = document.getElementById('confirmPassword').value.trim();

  const pwProblem = window.TaglinePassword ? TaglinePassword.check(pw) : (pw.length < 8 ? 'Use at least 8 characters.' : '');
  if (pwProblem) {
    setStatus(`<div class="notice warning">${pwProblem}</div>`);
    return;
  }
  if (pw !== confirm) {
    setStatus('<div class="notice warning">The two passwords do not match.</div>');
    return;
  }

  setStatus('<div class="notice">Saving...</div>');
  try {
    const res = await fetch(`${SUPABASE_URL}/functions/v1/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: SUPABASE_ANON_KEY },
      body: JSON.stringify({ token, password: pw })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Could not update your password. Please try again.');

    try {
      sessionStorage.removeItem('cv_user');
      sessionStorage.setItem('cv_flash_toast', JSON.stringify({ tag: 'PASSWORD', msg: 'Password updated. Sign in with your new password.', icon: '🔒' }));
    } catch (_err) {}
    window.location.href = 'login.html';
  } catch (err) {
    setStatus(`<div class="notice warning">${esc(err.message)}</div>`);
  }
});
