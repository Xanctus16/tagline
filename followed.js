const SUPABASE_URL = 'https://ylbqwgigsvdrglgjcpyu.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InlsYnF3Z2lnc3ZkcmdsZ2pjcHl1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTI2NDQ1OTUsImV4cCI6MjEwODIyMDU5NX0.VjhL9UjElDZTdyjM3tX7qnk-8U_Qgrehq6yxkeVLELw';
const supabaseClient = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

// Followed organizers: the organizers this account follows, each opening its profile on the Organizers page.
const fpState = document.getElementById('followedApp');

function fpEsc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function fpInitials(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  return parts.slice(0, 2).map(p => p[0].toUpperCase()).join('');
}

function fpSetMessage(title, body, link) {
  fpState.innerHTML = '<div class="fp-empty"><p class="fp-empty-title">' + fpEsc(title) + '</p><p class="fp-empty-body">' + fpEsc(body) + '</p>' +
    (link ? '<a class="fp-btn" href="' + link.href + '">' + fpEsc(link.label) + '</a>' : '') + '</div>';
}

async function fpLoad() {
  let uid = null;
  try {
    const { data } = await supabaseClient.auth.getSession();
    uid = data && data.session && data.session.user ? data.session.user.id : null;
  } catch (_e) { uid = null; }
  if (!uid) {
    fpSetMessage('Sign in to see your followed organizers', 'Organizers you follow appear here.', { href: 'login.html', label: 'Sign in' });
    return;
  }
  const { data: rows, error } = await supabaseClient.from('follows').select('organizer_id').eq('user_id', uid);
  if (error) {
    fpSetMessage('Could not load your organizers', 'Check your connection and try again.');
    return;
  }
  const ids = (rows || []).map(r => String(r.organizer_id)).filter(Boolean);
  if (!ids.length) {
    fpSetMessage('You are not following any organizers yet', 'Follow an organizer on the Organizers page and they will show here.', { href: 'organizers.html', label: 'Find organizers' });
    return;
  }
  const { data: profs } = await supabaseClient.from('profiles').select('id, name, nickname').in('id', ids);
  const byId = new Map((profs || []).map(p => [String(p.id), p]));
  fpState.innerHTML = '<div class="fp-list">' + ids.map(id => {
    const p = byId.get(id) || {};
    const name = p.nickname || p.name || 'Organizer';
    return '<div class="fp-row">' +
      '<div class="fp-avatar" aria-hidden="true">' + fpEsc(fpInitials(name)) + '</div>' +
      '<div class="fp-name">' + fpEsc(name) + '</div>' +
      '<a class="fp-btn" href="organizers.html?org=' + encodeURIComponent(id) + '">View</a>' +
    '</div>';
  }).join('') + '</div>';
}

fpLoad();
