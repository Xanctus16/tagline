const SUPABASE_URL = 'https://ylbqwgigsvdrglgjcpyu.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InlsYnF3Z2lnc3ZkcmdsZ2pjcHl1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTI2NDQ1OTUsImV4cCI6MjEwODIyMDU5NX0.VjhL9UjElDZTdyjM3tX7qnk-8U_Qgrehq6yxkeVLELw';
// The client reads the recovery token from the link (URL hash) automatically
const supabaseClient = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
}

function setStatus(html) {
  document.getElementById('resetStatus').innerHTML = html;
}

(async function init() {
  setStatus('<div class="notice">Checking your reset link...</div>');
  const { data } = await supabaseClient.auth.getSession();
  if (!data?.session) {
    setStatus('<div class="notice warning">This reset link has expired or was already used. Request a new one from the sign-in page.</div>');
    return;
  }
  setStatus('');
  document.getElementById('resetForm').classList.remove('hidden');
})();

document.getElementById('resetForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const pw = document.getElementById('newPassword').value;
  const confirm = document.getElementById('confirmPassword').value;

  if (pw.length < 6) {
    setStatus('<div class="notice warning">Password must be at least 6 characters.</div>');
    return;
  }
  if (pw !== confirm) {
    setStatus('<div class="notice warning">The two passwords do not match.</div>');
    return;
  }

  setStatus('<div class="notice">Saving...</div>');
  const { error } = await supabaseClient.auth.updateUser({ password: pw });
  if (error) {
    setStatus(`<div class="notice warning">Error: ${esc(error.message)}</div>`);
    return;
  }

  // Sign out the recovery session, then send them to sign in with the new password
  await supabaseClient.auth.signOut();
  try {
    localStorage.removeItem('cv_user');
    sessionStorage.setItem('cv_flash_toast', JSON.stringify({ tag: 'PASSWORD', msg: 'Password updated. Sign in with your new password.', icon: '🔒' }));
  } catch (_err) {}
  window.location.href = 'login.html';
});
