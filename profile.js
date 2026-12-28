const SUPABASE_URL = 'https://ylbqwgigsvdrglgjcpyu.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InlsYnF3Z2lnc3ZkcmdsZ2pjcHl1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTI2NDQ1OTUsImV4cCI6MjEwODIyMDU5NX0.VjhL9UjElDZTdyjM3tX7qnk-8U_Qgrehq6yxkeVLELw';
const supabaseClient = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

/* Profile: upcoming and past events, and the passes bought for each. */
const PROFILE_KEY = 'cv_profile_tab';
const esc = s => String(s ?? '').replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));

const STATUS = {
  valid: { label: 'Going', cls: 'going' },
  used: { label: 'Checked in', cls: 'used' },
  refunded: { label: 'Refunded', cls: 'muted' },
  cancelled: { label: 'Cancelled', cls: 'cancelled' },
  pending_payment: { label: 'Payment pending', cls: 'muted' }
};

function eventTime(ev) {
  if (ev?.starts_at) return new Date(ev.starts_at);
  if (ev?.date) { const d = new Date(ev.date); if (!isNaN(d)) return d; }
  return null;
}

function dayParts(d) {
  if (!d) return { day: '—', month: 'TBA' };
  return {
    day: d.toLocaleDateString('en-GB', { day: '2-digit' }),
    month: d.toLocaleDateString('en-GB', { month: 'short' }).toUpperCase()
  };
}

function fullDate(d, fallback) {
  if (!d) return fallback || 'Date to be announced';
  return d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) +
    ' · ' + d.toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit' });
}

function groupByEvent(tickets) {
  const map = new Map();
  tickets.forEach(t => {
    const ev = t.events || {};
    const key = t.event_id || ev.id || t.id;
    if (!map.has(key)) map.set(key, { id: key, ev, passes: [] });
    map.get(key).passes.push(t);
  });
  return [...map.values()];
}

function artFor(ev) {
  if (ev.image_url) {
    const small = window.TLMotion ? TLMotion.resizedUrl(ev.image_url, 480) : ev.image_url;
    return `<img class="pf-art-img" src="${esc(small)}" data-orig="${esc(ev.image_url)}" alt="${esc(ev.name || 'Event')} poster" loading="lazy" onload="this.classList.add('is-loaded')" onerror="TLMotion.imgFallback(this)">`;
  }
  const letter = esc((ev.name || 'T').trim().charAt(0).toUpperCase());
  return `<div class="pf-art-fallback" aria-hidden="true"><span>${letter}</span></div>`;
}

function renderSignedOut(app) {
  app.innerHTML = `
    <section class="pf-empty pf-empty-big">
      <div class="pf-empty-mark" aria-hidden="true">🎟️</div>
      <h2>Sign in to see your events</h2>
      <p>Your upcoming events, past nights and passes live here.</p>
      <a class="pf-btn" href="login.html">Sign in</a>
    </section>`;
}

function renderProfile(app, profile, groups) {
  const now = new Date();
  const upcoming = [], past = [];
  groups.forEach(g => {
    const when = eventTime(g.ev);
    const entry = { ...g, when };
    if (when && when < now) past.push(entry); else upcoming.push(entry);
  });
  upcoming.sort((a, b) => (a.when || 0) - (b.when || 0));
  past.sort((a, b) => (b.when || 0) - (a.when || 0));

  const passes = groups.reduce((n, g) => n + g.passes.filter(p => p.status === 'valid' || p.status === 'used').length, 0);
  const attended = groups.reduce((n, g) => n + g.passes.filter(p => p.status === 'used').length, 0);
  const organizer = !!profile && (profile.is_admin || profile.role === 'organizer' || profile.organizer_status === 'approved');

  const name = profile?.nickname || profile?.name || 'Member';
  const initial = esc(name.trim().charAt(0).toUpperCase() || 'T');
  const campus = profile?.campus || groups[0]?.ev?.campus || 'Your campus';
  const role = profile?.is_admin ? 'Admin' : profile?.role === 'organizer' ? 'Organizer' : 'Attendee';

  app.innerHTML = `
    <section class="pf-hero">
      <div class="pf-avatar" aria-hidden="true"><span>${initial}</span></div>
      <h1 class="pf-name">${esc(name)}</h1>
      <div class="pf-meta">
        <span class="pf-chip">${esc(campus)}</span>
        <span class="pf-chip pf-chip-accent">${esc(role)}</span>
      </div>
      <div class="pf-stats" role="list">
        <div class="pf-stat" role="listitem"><b>${upcoming.length}</b><span>Coming up</span></div>
        <div class="pf-stat" role="listitem"><b>${attended}</b><span>Checked in</span></div>
        <div class="pf-stat" role="listitem"><b>${passes}</b><span>Passes</span></div>
      </div>
    </section>

    <div class="pf-tabs" role="tablist" aria-label="Events">
      <button type="button" role="tab" id="tabUp" aria-controls="pfList" aria-selected="true" data-tab="up">Coming up <span>${upcoming.length}</span></button>
      <button type="button" role="tab" id="tabPast" aria-controls="pfList" aria-selected="false" data-tab="past">Past events <span>${past.length}</span></button>
    </div>

    <section id="pfList" role="tabpanel" class="pf-list"></section>

    <nav class="pf-menu" aria-label="Settings">
      <a class="pf-menu-row" href="ticket.html">
        <span class="pf-menu-label">Saved Event Passes</span>
        <span class="pf-menu-chev" aria-hidden="true">›</span>
      </a>
      <button type="button" class="pf-menu-row" disabled>
        <span class="pf-menu-label">My Campus Hub Settings<span class="pf-menu-sub">Coming soon</span></span>
        <span class="pf-menu-chev" aria-hidden="true">›</span>
      </button>
      ${organizer ? `<a class="pf-menu-row" href="organizer_dashboard.html">
        <span class="pf-menu-label">Organizer Dashboard Access<span class="pf-menu-sub">Organizers only</span></span>
        <span class="pf-menu-chev" aria-hidden="true">›</span>
      </a>` : ''}
      <button type="button" class="pf-menu-row" id="pfAccountBtn">
        <span class="pf-menu-label">Account &amp; Security</span>
        <span class="pf-menu-chev" aria-hidden="true">›</span>
      </button>
    </nav>`;

  const list = document.getElementById('pfList');
  let current = sessionStorage.getItem(PROFILE_KEY) === 'past' ? 'past' : 'up';

  function paint() {
    const items = current === 'past' ? past : upcoming;
    document.getElementById('tabUp').setAttribute('aria-selected', String(current === 'up'));
    document.getElementById('tabPast').setAttribute('aria-selected', String(current === 'past'));
    if (!items.length) {
      list.innerHTML = current === 'past'
        ? `<div class="pf-empty"><h3>No past events yet</h3><p>Nights you attend will appear here.</p></div>`
        : `<div class="pf-empty"><h3>Nothing coming up</h3><p>Find your next night and your passes will show here.</p><a class="pf-btn" href="index.html">Discover events</a></div>`;
      return;
    }
    list.innerHTML = items.map(item => {
      const { day, month } = dayParts(item.when);
      const ev = item.ev || {};
      const count = item.passes.length;
      const statuses = [...new Set(item.passes.map(p => p.status))];
      const chips = statuses.map(s => {
        const st = STATUS[s] || { label: s || 'Pass', cls: 'muted' };
        return `<span class="pf-status pf-status-${st.cls}">${esc(st.label)}</span>`;
      }).join('');
      return `
        <button type="button" class="pf-event" data-event="${esc(item.id)}">
          <div class="pf-art">${artFor(ev)}<div class="pf-date"><b>${day}</b><span>${month}</span></div></div>
          <div class="pf-event-body">
            <h3>${esc(ev.name || 'Campus event')}</h3>
            <p class="pf-where">${esc(ev.venue || 'Venue to be announced')} · ${esc(ev.campus || '')}</p>
            <p class="pf-when">${esc(fullDate(item.when, ev.date))}</p>
            <div class="pf-event-foot">
              <span class="pf-count">${count} pass${count === 1 ? '' : 'es'}</span>
              ${chips}
              <span class="pf-go" aria-hidden="true">View ›</span>
            </div>
          </div>
        </button>`;
    }).join('');
    list.querySelectorAll('[data-event]').forEach(btn => {
      btn.addEventListener('click', () => openSheet(item => String(item.id) === btn.dataset.event, [...upcoming, ...past]));
    });
  }

  document.querySelectorAll('[data-tab]').forEach(btn => {
    btn.addEventListener('click', () => {
      current = btn.dataset.tab;
      try { sessionStorage.setItem(PROFILE_KEY, current); } catch (e) {}
      paint();
    });
  });
  paint();

  app.insertAdjacentHTML('beforeend', `<button type="button" class="pf-logout" id="pfLogout">Log out</button>`);
  document.getElementById('pfLogout').addEventListener('click', logout);
  document.getElementById('pfAccountBtn').addEventListener('click', () => {
    document.getElementById('pfLogout')?.scrollIntoView({ block: 'center' });
  });
  renderDeleteSection(app, profile);
}

// Account deletion. Regular accounts get a hold-to-delete button. Organizer and admin
// accounts are refused by the database, so they get a note instead.
let deleteHoldRegistered = false;

function renderDeleteSection(app, profile) {
  const organizer = !!profile && (profile.is_admin || profile.role === 'organizer' || profile.organizer_status === 'approved');
  const wrap = document.createElement('section');
  wrap.className = 'pf-danger';
  wrap.setAttribute('aria-label', 'Delete account');
  if (organizer) {
    wrap.innerHTML = '<p class="pf-danger-note">Organizer and admin accounts cannot be deleted here. Contact support to close your account.</p>';
  } else {
    wrap.innerHTML =
      '<p class="pf-danger-note">Deleting your account removes your profile, follows and login. Your passes and payment records stay on file, without your name. This cannot be undone.</p>' +
      '<button type="button" class="tl-hold pf-danger-btn" data-delete-account>Hold to delete account</button>' +
      '<p class="pf-danger-error" id="pfDeleteError" role="alert" hidden></p>';
  }
  app.appendChild(wrap);
  if (!organizer && window.TLMotion && !deleteHoldRegistered) {
    deleteHoldRegistered = true;
    TLMotion.holdToConfirm('button.tl-hold[data-delete-account]', deleteAccount);
  }
}

async function deleteAccount(btn) {
  const errorEl = document.getElementById('pfDeleteError');
  if (errorEl) errorEl.hidden = true;
  const busy = window.TLMotion ? TLMotion.busy(btn, 'Deleting…') : null;
  try {
    const { data, error } = await TLMotion.timeout(
      supabaseClient.rpc('delete_my_account'), 15000, 'The server took too long to answer.');
    if (error) throw error;
    if (!data || data.ok !== true) throw new Error((data && data.error) || 'Could not delete your account. Please try again.');
  } catch (err) {
    if (busy) busy.fail();
    if (errorEl) {
      errorEl.textContent = err.message || 'Could not delete your account. Please try again.';
      errorEl.hidden = false;
    }
    return;
  }
  await endSession('Your account has been deleted.');
}

async function logout() {
  await endSession('Logged out successfully.');
}

async function endSession(message) {
  try { await supabaseClient.auth.signOut({ scope: 'local' }); } catch (e) {}
  try { await supabaseClient.auth.signOut(); } catch (e) {}
  try { localStorage.removeItem('cv_user'); } catch (e) {}
  try { sessionStorage.setItem('cv_flash_toast', JSON.stringify({ tag: 'AUTHENTICATION', msg: message, icon: '🔒' })); } catch (e) {}
  window.location.href = 'login.html';
}

function openSheet(match, entries) {
  const entry = entries.find(match);
  if (!entry) return;
  const sheet = document.getElementById('passSheet');
  document.getElementById('passSheetTitle').textContent = entry.ev?.name || 'Your passes';
  document.getElementById('passSheetBody').innerHTML = entry.passes.map(p => {
    const st = STATUS[p.status] || { label: p.status || 'Pass', cls: 'muted' };
    return `
      <a class="pf-pass" href="ticket.html#ticketCard-${esc(p.id)}">
        <div>
          <span class="pf-pass-kicker">Pass ID</span>
          <b>${esc(p.id)}</b>
        </div>
        <div class="pf-pass-right">
          <span class="pf-status pf-status-${st.cls}">${esc(st.label)}</span>
          <span class="pf-go">Open ›</span>
        </div>
      </a>`;
  }).join('');
  sheet.hidden = false;
  if (window.TLMotion && TLMotion.trapFocus) {
    releasePassSheet = TLMotion.trapFocus(sheet.querySelector('.pf-sheet-card'));
  }
  document.getElementById('passSheetClose').focus();
}

let releasePassSheet = null;
function closeSheet() {
  if (releasePassSheet) { releasePassSheet(); releasePassSheet = null; }
  document.getElementById('passSheet').hidden = true;
}
document.getElementById('passSheetClose').addEventListener('click', closeSheet);
document.getElementById('passSheet').addEventListener('click', e => { if (e.target.id === 'passSheet') closeSheet(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeSheet(); });

async function loadProfile() {
  const app = document.getElementById('profileApp');
  const { data: sessionData } = await supabaseClient.auth.getSession();
  const uid = sessionData?.session?.user?.id;
  if (!uid) { renderSignedOut(app); return; }

  const [profileRes, ticketsRes] = await Promise.all([
    supabaseClient.from('profiles').select('name, nickname, campus, role, is_admin, organizer_status').eq('id', uid).maybeSingle(),
    supabaseClient.from('tickets')
      .select('id, status, event_id, events(id, name, starts_at, date, venue, campus, image_url, category, organizer_name)')
      .eq('user_id', uid)
      .order('created_at', { ascending: false })
  ]);

  if (ticketsRes.error) {
    app.innerHTML = `<div class="pf-empty"><h3>We could not load your events</h3><p>Check your connection and try again.</p></div>`;
    return;
  }
  const tickets = (ticketsRes.data || []).filter(t => t.status !== 'pending_payment');
  renderProfile(app, profileRes.data, groupByEvent(tickets));
}

// Skeleton rows while the profile loads; a slow load gets an error with Retry.
function startProfile() {
  const app = document.getElementById('profileApp');
  const stop = TLMotion.loadingGuard(app, TLMotion.skeletonRows(3), startProfile);
  loadProfile()
    .catch(() => {
      app.innerHTML = `<div class="pf-empty"><h3>Something went wrong</h3><p>Please refresh the page.</p></div>`;
    })
    .finally(stop);
}

startProfile();
