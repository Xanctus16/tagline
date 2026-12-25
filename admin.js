/* ==========================================================================
   Tag Line — Event approvals (admin only)
   Real access control is in Supabase: a trigger stops non-admins changing
   event status, and the events table only shows pending events to their
   owner and to admins. This page is a convenience on top of that.
   ========================================================================== */
const SUPABASE_URL = 'https://ylbqwgigsvdrglgjcpyu.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InlsYnF3Z2lnc3ZkcmdsZ2pjcHl1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTI2NDQ1OTUsImV4cCI6MjEwODIyMDU5NX0.VjhL9UjElDZTdyjM3tX7qnk-8U_Qgrehq6yxkeVLELw';
const supabaseClient = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

const state = {
  filter: 'pending', events: [], busyIds: new Set(),
  appFilter: 'pending', apps: [], appBusy: new Set(),
};

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
}

function showToast(tag, msg, icon = '✦') {
  let c = document.getElementById('toastContainer');
  if (!c) {
    c = document.createElement('div');
    c.id = 'toastContainer';
    c.className = 'cv-toast-container';
    c.setAttribute('aria-live', 'polite');
    document.body.appendChild(c);
  }
  const t = document.createElement('div');
  t.className = 'cv-toast';
  t.setAttribute('role', 'status');
  t.innerHTML = `<div class="cv-toast-icon" aria-hidden="true">${esc(icon)}</div>
    <div class="cv-toast-content"><div class="cv-toast-tag">${esc(tag)}</div><div class="cv-toast-title">${esc(msg)}</div></div>
    <button type="button" class="cv-toast-close" aria-label="Dismiss notification" onclick="this.parentElement.remove()">×</button>`;
  c.appendChild(t);
  setTimeout(() => { t.style.animation = 'slideOut 0.3s forwards'; setTimeout(() => t.remove(), 300); }, 5000);
}

function setMessage(text, isError = false, id = 'adminMessage') {
  const el = document.getElementById(id);
  el.textContent = text;
  el.classList.toggle('error', isError);
  el.hidden = !text;
}

function niceDate(d) {
  if (!d) return 'Date TBA';
  const dt = /^\d{4}-\d{2}-\d{2}$/.test(d) ? new Date(d + 'T12:00:00') : new Date(d);
  return Number.isNaN(dt.getTime()) ? esc(d) : dt.toLocaleDateString('en-NG', { day: 'numeric', month: 'short', year: 'numeric' });
}

function money(n) {
  const v = Number(n) || 0;
  return v === 0 ? 'Free' : '₦' + v.toLocaleString('en-NG');
}

function renderSidebar(profile) {
  const nav = document.getElementById('navLinks');
  const isOrganizer = profile.role === 'organizer';
  const cat = name => `index.html?category=${encodeURIComponent(name)}`;
  nav.innerHTML = `
    <div class="nav-group">
      <div class="nav-label">Explore</div>
      <a href="index.html">✦ Discover</a>
      <a href="ticket.html">🎟️ My Tickets</a>
      <a href="organizers.html">⭐ Organizers</a>
    </div>
    <div class="nav-group">
      <div class="nav-label">Vibes &amp; Categories</div>
      <a href="${cat('Music & Nightlife')}">🎵 Music &amp; Nightlife</a>
      <a href="${cat('Comedy')}">🎤 Comedy</a>
      <a href="${cat('Game Fest/Tournament')}">🎮 Gaming</a>
      <a href="${cat('Campus Carnival')}">🎪 Campus Carnival</a>
    </div>
    ${isOrganizer ? `
    <div class="nav-group">
      <div class="nav-label">Host Tools</div>
      <a href="organizer_dashboard.html">📊 My Dashboard</a>
      <a href="organizer.html">+ Create Event</a>
      <a href="verify.html">🔍 Scan Tickets</a>
    </div>` : ''}
    <div class="nav-group">
      <div class="nav-label">Admin</div>
      <a href="admin.html" class="active" aria-current="page">🛡️ Event Approvals</a>
    </div>
    <div class="nav-group">
      <div class="nav-label">Account</div>
      <button type="button" class="logout-btn" id="logoutBtn">Logout (${esc(profile.nickname || profile.name || 'Admin')})</button>
    </div>`;
  document.getElementById('logoutBtn').addEventListener('click', logout);
}

async function logout() {
  try { await supabaseClient.auth.signOut({ scope: 'local' }); } catch (_e) {}
  try { await supabaseClient.auth.signOut(); } catch (_e) {}
  try { localStorage.removeItem('cv_user'); } catch (_e) {}
  window.location.href = 'login.html';
}

// An event is archived 5 days after its event date (any status).
const ARCHIVE_AFTER_MS = 5 * 24 * 60 * 60 * 1000;
function isArchived(ev) {
  const t = Date.parse(ev.date || ev.starts_at);
  return !isNaN(t) && Date.now() >= t + ARCHIVE_AFTER_MS;
}

function renderCards() {
  const list = document.getElementById('eventList');
  list.innerHTML = '';
  if (!state.events.length) {
    list.innerHTML = `<div class="empty">No ${esc(state.filter)} events.</div>`;
    return;
  }
  state.events.forEach(ev => {
    const title = ev.title || ev.name || 'Untitled event';
    const desc = ev.description || ev.desc || '';
    const tiers = Array.isArray(ev.tiers) && ev.tiers.length
      ? ev.tiers.map(t => `${esc(t?.name || 'Pass')}: ${money(t?.price)}`).join(' • ')
      : `From ${money(ev.price)}`;
    const busy = state.busyIds.has(ev.id);
    const buttons = [];
    const archived = state.filter === 'archive';
    if (!archived && state.filter !== 'approved') buttons.push(`<button type="button" data-action="approved" data-id="${esc(ev.id)}" ${busy ? 'disabled' : ''}>✓ Approve</button>`);
    if (!archived && state.filter !== 'rejected') buttons.push(`<button type="button" class="danger" data-action="rejected" data-id="${esc(ev.id)}" ${busy ? 'disabled' : ''}>✕ Reject</button>`);
    if (!archived && state.filter === 'approved') buttons.push(`<button type="button" class="secondary" data-action="pending" data-id="${esc(ev.id)}" ${busy ? 'disabled' : ''}>Hide (back to pending)</button>`);
    // A cancelled event cannot be put back on sale from here.
    if (state.filter === 'cancelled') buttons.length = 0;
    // While a cancellation is waiting, only the cancellation buttons apply.
    if (ev.cancel_requested_at && ev.status !== 'cancelled') buttons.length = 0;
    // Refunds for a cancelled event can be sent again if any did not go out.
    // A rejected free event paid a listing fee, which can be refunded here.
    if (ev.status === 'rejected' && ev.listing_fee_reference && !ev.listing_fee_refunded_at) buttons.push(`<button type="button" class="secondary" data-listing-refund="${esc(ev.id)}" ${busy ? 'disabled' : ''}>Refund listing fee</button>`);
    if (ev.status === 'cancelled') buttons.push(`<button type="button" class="secondary" data-cancel-action="send_refunds" data-id="${esc(ev.id)}" ${busy ? 'disabled' : ''}>Send refunds</button>`);

    // An organizer's cancellation request waiting for an admin decision.
    const cancelBox = ev.cancel_requested_at && ev.status !== 'cancelled'
      ? `<div class="admin-meta"><strong>Cancellation requested:</strong> ${esc(ev.cancel_reason || 'No reason given')}<br>
           <button type="button" class="danger tl-hold" data-cancel-action="approve" data-id="${esc(ev.id)}" ${busy ? 'disabled' : ''}>Approve cancellation</button>
           <button type="button" class="secondary" data-cancel-action="reject" data-id="${esc(ev.id)}" ${busy ? 'disabled' : ''}>Keep event live</button></div>`
      : '';

    const card = document.createElement('article');
    card.className = 'card admin-card';
    card.innerHTML = `
      <span class="admin-status ${esc(ev.status)}">${esc(String(ev.status || '').toUpperCase())}</span>
      <h3>${esc(title)}</h3>
      <div class="admin-meta">
        📅 ${niceDate(ev.date || ev.starts_at)} • 📍 ${esc(ev.venue || 'Venue TBA')}<br>
        🎓 ${esc(ev.campus_name || ev.campus || 'Campus TBA')} • 🏷️ ${esc(ev.category || 'Uncategorized')}<br>
        👤 Organizer: ${esc(ev.organizer || 'Unknown')} • Submitted ${niceDate(ev.created_at)}
      </div>
      ${desc ? `<p class="admin-desc">${esc(desc)}</p>` : ''}
      <p class="admin-tiers">🎟️ ${tiers}</p>
      ${cancelBox}
      <div class="admin-actions">${buttons.join('')}</div>`;
    list.appendChild(card);
  });
}

async function loadEvents() {
  setMessage('');
  document.getElementById('eventList').innerHTML = '<div class="empty">Loading events…</div>';
  // Archive shows every archived event. The status tabs show only events that are not archived yet.
  let query = supabaseClient.from('events').select('*');
  if (state.filter !== 'archive') query = query.eq('status', state.filter);
  const { data, error } = await query.order('created_at', { ascending: true });
  if (error) {
    setMessage('Could not load events: ' + error.message, true);
    document.getElementById('eventList').innerHTML = '';
    return;
  }
  const rows = data || [];
  state.events = state.filter === 'archive'
    ? rows.filter(isArchived)
    : rows.filter(ev => !isArchived(ev));
  renderCards();
}

async function setStatus(id, status, button) {
  if (state.busyIds.has(id)) return;
  state.busyIds.add(id);
  if (button) button.disabled = true;
  try {
    const { data, error } = await supabaseClient
      .from('events')
      .update({ status })
      .eq('id', id)
      .select('id');
    if (error) {
      showToast('UPDATE FAILED', error.message, '⚠️');
      return;
    }
    // RLS can make an update silently touch 0 rows, so check for a real change
    if (!data || data.length === 0) {
      showToast('UPDATE FAILED', 'No change was saved. Check that you are signed in as an admin.', '⚠️');
      return;
    }
    const labels = { approved: 'Event approved and live on Discover.', rejected: 'Event rejected.', pending: 'Event moved back to pending.' };
    showToast('EVENT UPDATED', labels[status] || 'Saved.', status === 'approved' ? '✅' : '🛡️');
  } finally {
    state.busyIds.delete(id);
    await loadEvents();
  }
}

// Summary of the refunds sent for a cancelled event.
function refundMessage(res, cancelled) {
  const r = res?.refunds;
  const prefix = cancelled ? 'Event cancelled. ' : '';
  if (!r) return prefix + 'Done.';
  if (r.sent === 0 && r.failed === 0) return prefix + 'No refunds were due.';
  if (r.failed) return `${prefix}${r.sent} refunds sent, ${r.failed} not sent: ${r.reason || 'try again'}`;
  return `${prefix}${r.sent} refunds sent.`;
}

// Admin verifies an organizer's cancellation request. Approving cancels the event for good.
// Refunds the NGN 5,000 listing fee for a rejected free event.
async function refundListingFee(id, button) {
  if (state.busyIds.has(id)) return;
  if (!window.confirm('Refund the ₦5,000 listing fee for this rejected event?')) return;
  state.busyIds.add(id);
  if (button) button.disabled = true;
  try {
    await invokeFn('refund-listing-fee', { event_id: id });
    showToast('LISTING FEE', 'Refund sent to Paystack.', '🛡️');
  } catch (err) {
    showToast('REFUND FAILED', err.message, '⚠️');
  } finally {
    state.busyIds.delete(id);
    await loadEvents();
  }
}

async function reviewCancellation(id, action, button) {
  if (state.busyIds.has(id)) return;
  state.busyIds.add(id);
  if (button) button.disabled = true;
  try {
    const res = await invokeFn('admin-review-cancellation', { event_id: id, action });
    if (action === 'reject') showToast('CANCELLATION', 'Event stays live.', '✅');
    else showToast('REFUNDS', refundMessage(res, action === 'approve'), '🛡️');
  } catch (err) {
    showToast('CANCELLATION FAILED', err.message, '⚠️');
  } finally {
    state.busyIds.delete(id);
    await loadEvents();
  }
}

/* ---------- Organizer applications ---------- */

// Calls a Supabase Edge Function as the signed-in admin and returns its JSON.
async function invokeFn(name, body) {
  const { data, error } = await supabaseClient.functions.invoke(name, { body });
  if (error) {
    let msg = 'Something went wrong. Try again.';
    try {
      const j = await error.context.json();
      if (j?.error) msg = j.error;
    } catch (_e) {}
    throw new Error(msg);
  }
  return data;
}

async function loadApplications() {
  setMessage('', false, 'appMessage');
  document.getElementById('applicationList').innerHTML = '<div class="empty">Loading applications…</div>';
  const { data, error } = await supabaseClient
    .from('organizer_applications')
    .select('id, host_type, credential_type, org_name, applicant_phone, documents, status, review_note, created_at')
    .eq('status', state.appFilter)
    .order('created_at', { ascending: true });
  if (error) {
    setMessage('Could not load applications: ' + error.message, true, 'appMessage');
    document.getElementById('applicationList').innerHTML = '';
    return;
  }
  state.apps = data || [];
  renderApplications();
}

function renderApplications() {
  const list = document.getElementById('applicationList');
  list.innerHTML = '';
  if (!state.apps.length) {
    list.innerHTML = `<div class="empty">No ${esc(state.appFilter)} applications.</div>`;
    return;
  }
  state.apps.forEach(app => {
    const busy = state.appBusy.has(app.id);
    const id = esc(app.id);
    const docCount = Array.isArray(app.documents) ? app.documents.length : 0;
    const isPending = state.appFilter === 'pending';
    const actions = isPending
      ? `<button type="button" class="secondary" data-app-action="docs" data-id="${id}" ${busy ? 'disabled' : ''}>📄 View documents</button>
         <button type="button" data-app-action="approve" data-id="${id}" ${busy ? 'disabled' : ''}>✓ Approve</button>
         <button type="button" class="danger" data-app-action="reject" data-id="${id}" ${busy ? 'disabled' : ''}>✕ Reject</button>`
      : `<button type="button" class="secondary" data-app-action="docs" data-id="${id}">📄 View documents</button>`;

    const card = document.createElement('article');
    card.className = 'card admin-card';
    card.innerHTML = `
      <span class="admin-status ${esc(app.status)}">${esc(String(app.status || '').toUpperCase())}</span>
      <h3>${esc(app.org_name || 'Unnamed organizer')}</h3>
      <div class="admin-meta">
        🏷️ ${esc(app.host_type || 'Host type not set')} • 🪪 ${esc(app.credential_type || 'Credential not set')}<br>
        📞 ${esc(app.applicant_phone || 'No phone')} • 📄 ${docCount} document${docCount === 1 ? '' : 's'} • Submitted ${niceDate(app.created_at)}
      </div>
      ${app.review_note ? `<p class="admin-desc">Note: ${esc(app.review_note)}</p>` : ''}
      <div class="app-docs" id="docs-${id}"></div>
      ${isPending ? `
        <label class="app-note-label" for="note-${id}">Note to applicant (required to reject)</label>
        <textarea id="note-${id}" rows="2" maxlength="1000" placeholder="e.g. The CAC certificate is blurry. Please upload a clear copy."></textarea>` : ''}
      <div class="admin-actions">${actions}</div>`;
    list.appendChild(card);
  });
}

async function showDocuments(id, button) {
  const box = document.getElementById('docs-' + id);
  if (!box) return;
  button.disabled = true;
  try {
    const res = await invokeFn('admin-document-links', { application_id: id });
    const links = (res.documents || []).map(d =>
      `<a class="app-doc-link" href="${esc(d.url)}" target="_blank" rel="noopener">📄 ${esc(d.name)}</a>`).join('');
    box.innerHTML = `<p class="app-docs-note">Links open for 5 minutes. This view is logged.</p>${links}`;
  } catch (err) {
    box.innerHTML = `<p class="app-docs-note error">${esc(err.message)}</p>`;
  } finally {
    button.disabled = false;
  }
}

async function reviewApplication(id, action) {
  if (state.appBusy.has(id)) return;
  const note = (document.getElementById('note-' + id)?.value || '').trim();
  if (action === 'reject' && note.length < 5) {
    showToast('NOTE NEEDED', 'Write a reason of at least 5 characters before rejecting.', '⚠️');
    return;
  }
  const question = action === 'approve'
    ? 'Approve this organizer? They get event, ticket and payout tools straight away.'
    : 'Reject this application? The applicant will be emailed your note.';
  if (!window.confirm(question)) return;

  state.appBusy.add(id);
  renderApplications();
  try {
    const res = await invokeFn('admin-review-application', { application_id: id, action, note });
    const done = action === 'approve' ? 'APPROVED' : 'REJECTED';
    showToast('APPLICATION ' + done, res.emailed ? 'Decision saved and the applicant was emailed.' : 'Decision saved. No email was sent.', action === 'approve' ? '✅' : '🛡️');
  } catch (err) {
    showToast('UPDATE FAILED', err.message, '⚠️');
  } finally {
    state.appBusy.delete(id);
    await loadApplications();
  }
}

function bindEvents() {
  // Switch between the events and organizer application sections.
  document.querySelectorAll('[data-view]').forEach(tab => {
    tab.addEventListener('click', () => {
      const view = tab.dataset.view;
      document.querySelectorAll('[data-view]').forEach(t => t.setAttribute('aria-selected', String(t === tab)));
      document.getElementById('eventsView').hidden = view !== 'events';
      document.getElementById('organizersView').hidden = view !== 'organizers';
      if (view === 'organizers') loadApplications();
      else loadEvents();
    });
  });

  document.querySelectorAll('[data-app-filter]').forEach(tab => {
    tab.addEventListener('click', () => {
      state.appFilter = tab.dataset.appFilter;
      document.querySelectorAll('[data-app-filter]').forEach(t => t.setAttribute('aria-selected', String(t === tab)));
      loadApplications();
    });
  });

  document.getElementById('applicationList').addEventListener('click', e => {
    const btn = e.target.closest('button[data-app-action]');
    if (!btn) return;
    const id = btn.dataset.id;
    if (btn.dataset.appAction === 'docs') showDocuments(id, btn);
    else reviewApplication(id, btn.dataset.appAction);
  });

  document.querySelectorAll('#eventsView .admin-tab[data-filter]').forEach(tab => {
    tab.addEventListener('click', () => {
      state.filter = tab.dataset.filter;
      document.querySelectorAll('#eventsView .admin-tab[data-filter]').forEach(t => t.setAttribute('aria-selected', String(t === tab)));
      loadEvents();
    });
  });

  if (window.TLMotion) TLMotion.holdToConfirm('button.tl-hold[data-cancel-action="approve"]', function (el) { reviewCancellation(el.dataset.id, 'approve', el); });
  document.getElementById('eventList').addEventListener('click', e => {
    const cancelBtn = e.target.closest('button[data-cancel-action]');
    if (cancelBtn) {
      reviewCancellation(cancelBtn.dataset.id, cancelBtn.dataset.cancelAction, cancelBtn);
      return;
    }
    const listingBtn = e.target.closest('button[data-listing-refund]');
    if (listingBtn) {
      refundListingFee(listingBtn.dataset.listingRefund, listingBtn);
      return;
    }
    const btn = e.target.closest('button[data-action]');
    if (!btn) return;
    setStatus(btn.dataset.id, btn.dataset.action, btn);
  });

  const toggle = document.getElementById('menuToggle');
  const sidebar = document.getElementById('sidebar');
  const backdrop = document.getElementById('drawerBackdrop');
  const setDrawer = open => {
    sidebar.classList.toggle('active', open);
    backdrop.classList.toggle('active', open);
    document.body.classList.toggle('drawer-open', open);
  };
  toggle.addEventListener('click', () => setDrawer(!sidebar.classList.contains('active')));
  backdrop.addEventListener('click', () => setDrawer(false));
}

(async function init() {
  bindEvents();
  const { data: sessionData } = await supabaseClient.auth.getSession();
  const user = sessionData?.session?.user;
  if (!user) {
    window.location.href = 'login.html';
    return;
  }

  const { data: profile, error } = await supabaseClient
    .from('profiles')
    .select('id, role, nickname, name, is_admin')
    .eq('id', user.id)
    .maybeSingle();

  renderSidebar(profile || { nickname: user.email });

  if (error || !profile || profile.is_admin !== true) {
    document.querySelectorAll('.admin-tabs').forEach(el => { el.hidden = true; });
    document.getElementById('organizersView').hidden = true;
    document.getElementById('eventList').innerHTML =
      '<div class="empty admin-denied">This page is for Tag Line admins only.</div>';
    return;
  }
  // Opened from another admin page with #organizers: show the applications tab.
  if (location.hash === '#organizers') {
    const orgTab = document.querySelector('[data-view="organizers"]');
    if (orgTab) orgTab.click();
    return;
  }
  await loadEvents();
})();
