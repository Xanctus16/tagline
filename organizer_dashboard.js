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

function isPastEvent(eventDateStr) {
  if (!eventDateStr) return false;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const eventDate = new Date(eventDateStr + 'T23:59:59');
  return eventDate < today;
}

function goToCategory(catValue) {
  setDrawerOpen(false);
  window.location.href = `index.html?category=${encodeURIComponent(catValue)}#discover`;
}

async function renderSidebarAndProfile() {
  let user = null;
  try {
    user = JSON.parse(localStorage.getItem('cv_user') || 'null');
  } catch (e) {
    user = null;
  }

  const isOrganizer = user && (user.role === 'organizer' || user.is_organizer === true);
  if (!user || !isOrganizer) {
    sessionStorage.setItem('cv_flash_toast', JSON.stringify({
      tag: 'ACCESS RESTRICTED',
      msg: 'Organizer account required to access dashboard.',
      icon: '🔐'
    }));
    window.location.href = 'login.html';
    return;
  }

  const nav = document.getElementById('navLinks');
  if (nav) {
    const categoryShortcuts = `
      <div class="nav-group">
        <div class="nav-label">Vibes &amp; Categories</div>
        <button type="button" class="side-link" onclick="goToCategory('Music & Nightlife')">🎵 Music &amp; Nightlife</button>
        <button type="button" class="side-link" onclick="goToCategory('Comedy')">🎤 Comedy</button>
        <button type="button" class="side-link" onclick="goToCategory('Game Fest/Tournament')">🎮 Gaming</button>
        <button type="button" class="side-link" onclick="goToCategory('Campus Carnival')">🎪 Campus Carnival</button>
      </div>
    `;

    nav.innerHTML = `
      <div class="nav-group">
        <div class="nav-label">Explore</div>
        <a href="index.html">✦ Discover</a>
        <a href="ticket.html">🎟️ My Tickets</a>
        <a href="organizers.html">⭐ Organizers</a>
      </div>
      ${categoryShortcuts}
      <div class="nav-group">
        <div class="nav-label">Host Tools</div>
        <a href="organizer_dashboard.html" class="active">📊 My Dashboard</a>
        <a href="organizer.html">+ Create Event</a>
        <a href="verify.html">🔍 Scan Tickets</a>
      </div>
      <div class="nav-group">
        <div class="nav-label">Account</div>
        <a href="#" onclick="logout()" class="logout-btn">Logout (${esc(user.nickname || user.name || 'Organizer')})</a>
      </div>
    `;
  }

  // Populate Profile Card Details
  const nickname = user.nickname || user.name || 'Organizer Host';
  const initial = nickname.charAt(0).toUpperCase();

  let dynamicEmail = user.email || '';
  if (!dynamicEmail || dynamicEmail.includes('@campusvibe.local') || dynamicEmail.includes('@tagline.local')) {
    const { data: authData } = await supabaseClient.auth.getUser();
    if (authData?.user?.email) {
      dynamicEmail = authData.user.email;
      user.email = dynamicEmail;
      localStorage.setItem('cv_user', JSON.stringify(user));
    }
  }

  if (!dynamicEmail || dynamicEmail.includes('@campusvibe.local') || dynamicEmail.includes('@tagline.local')) {
    dynamicEmail = user.phone ? `Phone: ${user.phone}` : `${nickname.toLowerCase()}@tagline.com`;
  }

  document.getElementById('profAvatar').textContent = initial;
  document.getElementById('profNickname').textContent = nickname;
  document.getElementById('profEmail').textContent = dynamicEmail;
  document.getElementById('profCampusText').textContent = user.campus || 'SDU, Ozoro';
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

async function loadDashboard() {
  let user = null;
  try {
    user = JSON.parse(localStorage.getItem('cv_user') || 'null');
  } catch (e) {}

  const isOrganizer = user && (user.role === 'organizer' || user.is_organizer === true);
  if (!user || !isOrganizer) return;

  const grid = document.getElementById('myEventsGrid');
  grid.innerHTML = '<div class="empty">Loading your managed events...</div>';

  const orgIdentifier = (user.nickname || user.name || '').toLowerCase();

  // Only the fields this page reads, so the download is smaller.
  const { data: allEvents, error } = await supabaseClient
    .from('events')
    .select('id, name, title, organizer, organizer_name, venue, campus, campus_name, category, date, starts_at, price, ticket_price_ngn, tiers, status');

  if (error) {
    grid.innerHTML = `<div class="empty">Error fetching events: ${esc(error.message)}</div>`;
    return;
  }

  const myEvents = (allEvents || []).filter(e => String(e.organizer || '').toLowerCase() === orgIdentifier);

  grid.innerHTML = '';

  if (!myEvents.length) {
    grid.innerHTML = `<div class="empty">You have not created any events yet.<br><br><a href="organizer.html"><button type="button">＋ Host Your First Event</button></a></div>`;
    document.getElementById('statEvents').textContent = '0';
    document.getElementById('statTickets').textContent = '0';
    document.getElementById('statRevenue').textContent = '₦0';
    return;
  }

  const eventIds = myEvents.map(e => String(e.id));
  const { data: allTickets } = await supabaseClient
    .from('tickets')
    .select('id, event_id, price, status, tier_name')
    .in('event_id', eventIds);

  const myTickets = (allTickets || []).filter(t => eventIds.includes(String(t.event_id)));

  let totalRevenue = 0;
  myTickets.forEach(t => {
    const matchEv = myEvents.find(e => String(e.id) === String(t.event_id));
    if (matchEv) {
      totalRevenue += Number(t.price ?? matchEv.price ?? 0);
    }
  });

  document.getElementById('statEvents').textContent = myEvents.length;
  document.getElementById('statTickets').textContent = myTickets.length;
  document.getElementById('statRevenue').textContent = money(totalRevenue);

  myEvents.forEach(e => {
    const ticketCount = myTickets.filter(t => String(t.event_id) === String(e.id)).length;
    const isPast = isPastEvent(e.date);
    const card = document.createElement('div');
    card.className = 'card';

    card.innerHTML = `
      <h3>${esc(e.name)}</h3>
      <div class="meta">
        <span>📍 Venue: ${esc(e.venue)}</span>
        <span>🎓 Campus: ${esc(e.campus)}</span>
        <span>📅 Date: ${esc(e.date)}</span>
        <span>🏷️ Category: ${esc(e.category)}</span>
        <span>🎟️ Price: ${money(e.price)}</span>
        <span>👥 Passes Booked: <strong>${esc(ticketCount)}</strong></span>
      </div>
      <div class="tag ${isPast ? 'past-tag' : 'active-tag'}">${isPast ? 'PAST EVENT' : 'LIVE EVENT'}</div>
      <div class="card-actions">
        <a href="verify.html"><button type="button">${isPast ? 'Check Past Passes' : 'Scan Pass Codes'}</button></a>
      </div>
    `;
    grid.appendChild(card);
  });
}

window.goToCategory = goToCategory;
window.logout = logout;

// Nigerian banks with Paystack bank codes. The server verifies the account with Paystack, so a wrong code shows as an error.
const PAYOUT_BANKS = [
  ['Access Bank', '044'], ['Fidelity Bank', '070'], ['First Bank of Nigeria', '011'],
  ['Guaranty Trust Bank (GTBank)', '058'], ['Opay', '999992'], ['Kuda Bank', '50211'],
  ['Moniepoint', '50515'], ['Polaris Bank', '076'], ['Providus Bank', '101'],
  ['Stanbic IBTC Bank', '221'], ['Sterling Bank', '232'], ['UBA', '033'],
  ['Union Bank', '032'], ['Unity Bank', '215'], ['Wema Bank', '035'], ['Zenith Bank', '057']
];

// Replaces the phone's native bank list with a styled picker. The hidden select still holds the value.
function buildBankPicker(select) {
  select.hidden = true;
  const wrap = document.createElement('div');
  wrap.className = 'bank-picker';
  wrap.innerHTML = `
    <button type="button" class="bank-trigger" aria-haspopup="listbox" aria-expanded="false">
      <span class="bank-trigger-text">Choose your bank</span>
      <span class="bank-chevron" aria-hidden="true"></span>
    </button>
    <div class="bank-panel" hidden>
      <input type="search" class="bank-search" placeholder="Search banks" aria-label="Search banks">
      <ul class="bank-list" role="listbox"></ul>
    </div>`;
  select.insertAdjacentElement('afterend', wrap);
  const trigger = wrap.querySelector('.bank-trigger');
  const text = wrap.querySelector('.bank-trigger-text');
  const panel = wrap.querySelector('.bank-panel');
  const search = wrap.querySelector('.bank-search');
  const list = wrap.querySelector('.bank-list');

  const close = () => {
    panel.hidden = true;
    trigger.setAttribute('aria-expanded', 'false');
  };
  const choose = (code) => {
    select.value = code;
    select.dispatchEvent(new Event('change'));
    const opt = select.options[select.selectedIndex];
    text.textContent = opt && opt.value ? opt.textContent : 'Choose your bank';
    trigger.classList.toggle('has-value', !!(opt && opt.value));
    close();
  };
  const render = (query = '') => {
    const term = query.trim().toLowerCase();
    list.innerHTML = '';
    Array.from(select.options).filter(o => o.value).forEach(o => {
      if (term && !o.textContent.toLowerCase().includes(term)) return;
      const li = document.createElement('li');
      li.setAttribute('role', 'option');
      li.className = 'bank-option' + (o.value === select.value ? ' is-selected' : '');
      const label = document.createElement('span');
      label.textContent = o.textContent;
      li.appendChild(label);
      li.addEventListener('click', () => choose(o.value));
      list.appendChild(li);
    });
    if (!list.children.length) {
      const empty = document.createElement('li');
      empty.className = 'bank-empty';
      empty.textContent = 'No bank found';
      list.appendChild(empty);
    }
  };
  const open = () => {
    panel.hidden = false;
    trigger.setAttribute('aria-expanded', 'true');
    search.value = '';
    render();
    search.focus();
  };
  trigger.addEventListener('click', () => (panel.hidden ? open() : close()));
  search.addEventListener('input', () => render(search.value));
  document.addEventListener('click', (e) => { if (!wrap.contains(e.target)) close(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
}

async function loadPayoutSettings() {
  const bankSelect = document.getElementById('payoutBank');
  const status = document.getElementById('payoutStatus');
  const form = document.getElementById('payoutForm');
  if (!bankSelect || !status || !form) return;

  PAYOUT_BANKS.forEach(([name, code]) => {
    const opt = document.createElement('option');
    opt.value = code;
    opt.dataset.name = name;
    opt.textContent = name;
    bankSelect.appendChild(opt);
  });
  buildBankPicker(bankSelect);

  const { data: sessionData } = await supabaseClient.auth.getSession();
  const userId = sessionData?.session?.user?.id;
  if (!userId) {
    status.textContent = 'Sign in to set up your payout account.';
    form.style.display = 'none';
    return;
  }

  const { data: payout } = await supabaseClient
    .from('organizer_payouts')
    .select('bank_name, account_number, account_name')
    .eq('profile_id', userId)
    .maybeSingle();

  status.textContent = payout
    ? `Paid into ${payout.account_name} · ${payout.bank_name} ····${String(payout.account_number).slice(-4)}`
    : 'No payout account yet. Add one before your paid events can sell tickets.';

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!bankSelect.value) {
      showToast('PAYOUT ERROR', 'Choose your bank first.', '⚠️');
      return;
    }
    const btn = document.getElementById('payoutSubmit');
    const selected = bankSelect.options[bankSelect.selectedIndex];
    const payload = {
      bank_code: bankSelect.value,
      bank_name: selected?.dataset.name || selected?.textContent || '',
      account_number: document.getElementById('payoutAccount').value.trim()
    };
    btn.disabled = true;
    btn.textContent = 'Checking account...';
    try {
      const { data: fresh } = await supabaseClient.auth.getSession();
      const resp = await fetch(`${SUPABASE_URL}/functions/v1/paystack-save-payout`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'apikey': SUPABASE_ANON_KEY,
          'Authorization': `Bearer ${fresh?.session?.access_token || SUPABASE_ANON_KEY}`
        },
        body: JSON.stringify(payload)
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) throw new Error(data.error || 'Could not save payout account.');
      status.textContent = `Paid into ${data.account_name} · ${payload.bank_name} ····${payload.account_number.slice(-4)}`;
      document.getElementById('payoutAccount').value = '';
      showToast('PAYOUT SAVED', `Account verified: ${data.account_name}`, '✅');
    } catch (err) {
      showToast('PAYOUT ERROR', err.message, '⚠️');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Save payout account';
    }
  });
}

renderSidebarAndProfile();
loadDashboard();
loadPayoutSettings();

// Show the Admin menu section to admins.
TagLineAdminNav.attach(supabaseClient);
