/* Tag Line app shell: top toolbar (notifications, theme, admin, profile) and the bottom menu.
   Button lists come from the signed-in user's role. Admins also get the organizer menu.
   The profile and vibes buttons open the existing side drawer (#sidebar). */
(function () {
  if (window.TLShell) return;

  var ICON = {
    ticket: '<path d="M3 8a2 2 0 0 0 0 4v4h18v-4a2 2 0 0 0 0-4V6H3z"/>',
    star: '<polygon points="12 3 14.7 9 21 9.5 16.2 13.6 17.7 20 12 16.6 6.3 20 7.8 13.6 3 9.5 9.3 9"/>',
    compass: '<circle cx="12" cy="12" r="9"/><path d="M15.5 8.5 13 13l-4.5 2 2.5-4.5z"/>',
    vibes: '<path d="M9 18V6l10-2v12"/><circle cx="6" cy="18" r="3"/><circle cx="16" cy="16" r="3"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    chart: '<rect x="3" y="12" width="4" height="9"/><rect x="10" y="7" width="4" height="14"/><rect x="17" y="3" width="4" height="18"/>',
    scan: '<path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3"/>',
    bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 8 3 8H3s3-1 3-8"/><path d="M10 20a2 2 0 0 0 4 0"/>',
    palette: '<path d="M12 3a9 9 0 1 0 0 18c1 0 1.5-.7 1.5-1.5 0-.4-.2-.8-.4-1.1-.3-.3-.4-.6-.4-1 0-.8.7-1.4 1.5-1.4H16a5 5 0 0 0 5-5c0-4.4-4-8-9-8z"/><circle cx="7.5" cy="11" r="1"/><circle cx="10.5" cy="7.5" r="1"/><circle cx="15" cy="8" r="1"/>',
    person: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/>',
    moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    shield: '<path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z"/>'
  };
  function svg(name, extra) {
    return '<svg viewBox="0 0 24 24" aria-hidden="true" ' + (extra || '') + '>' + ICON[name] + '</svg>';
  }

  // Bottom menu per role. Regular users: Tickets, Organizers, Discover (centre), Vibes, Profile.
  // Organizers: Tickets, Create, Discover (centre), Dashboard, Scan.
  // Admins: Tickets, Dashboard, Discover (centre), Scan, Admin (the Admin button replaces the top-bar shield).
  var MENUS = {
    user: [
      { id: 'tickets', href: 'ticket.html', label: 'My Tickets', icon: 'ticket' },
      { id: 'organizers', href: 'organizers.html', label: 'Organizers', icon: 'star' },
      { id: 'discover', href: 'index.html', label: 'Discover', icon: 'compass', centre: true },
      { id: 'vibes', href: 'vibes.html', label: 'Vibes', icon: 'vibes' },
      { id: 'profile', href: 'profile.html', label: 'Profile', icon: 'user' }
    ],
    organizer: [
      { id: 'tickets', href: 'ticket.html', label: 'Tickets', icon: 'ticket' },
      { id: 'create', href: 'organizer.html', label: 'Create', icon: 'plus' },
      { id: 'discover', href: 'index.html', label: 'Discover', icon: 'compass', centre: true },
      { id: 'dashboard', href: 'organizer_dashboard.html', label: 'Dashboard', icon: 'chart' },
      { id: 'scan', href: 'verify.html', label: 'Scan', icon: 'scan' }
    ],
    admin: [
      { id: 'tickets', href: 'ticket.html', label: 'Tickets', icon: 'ticket' },
      { id: 'dashboard', href: 'organizer_dashboard.html', label: 'Dashboard', icon: 'chart' },
      { id: 'discover', href: 'index.html', label: 'Discover', icon: 'compass', centre: true },
      { id: 'scan', href: 'verify.html', label: 'Scan', icon: 'scan' },
      { id: 'admin', href: 'admin.html', label: 'Admin', icon: 'shield' }
    ]
  };
  var PAGE_TO_ID = {
    'ticket.html': 'tickets', 'organizers.html': 'organizers', 'index.html': 'discover',
    'organizer.html': 'create', 'organizer_dashboard.html': 'dashboard', 'verify.html': 'scan', 'profile.html': 'profile',
    'vibes.html': 'vibes', 'admin.html': 'admin'
  };

  var page = (location.pathname.split('/').pop() || 'index.html');
  var root = document.documentElement;
  root.classList.add('tl-on');

  // Vibes opens the category drawer where the page has one; otherwise it goes to Discover.
  function drawerToggle() {
    var t = document.getElementById('menuToggle');
    if (t) t.click(); else window.location.href = 'index.html';
  }

  // ---- Launch intro: plays once per cold launch from the home-screen icon (standalone mode) ----
  // A session flag stops it replaying when the user moves between pages in the same launch.
  function launchIntro() {
    var standalone = (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || window.navigator.standalone === true;
    if (!standalone || page !== 'index.html') return;
    try {
      if (sessionStorage.getItem('tl_intro_done')) return;
      sessionStorage.setItem('tl_intro_done', '1');
    } catch (e) {}

    var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var overlay = document.createElement('div');
    overlay.className = 'tl-intro';
    overlay.setAttribute('role', 'status');
    overlay.setAttribute('aria-label', 'Tag Line intro');
    overlay.innerHTML =
      '<div class="tl-intro-halo" aria-hidden="true"></div>' +
      '<span class="tl-intro-ring" aria-hidden="true"></span><span class="tl-intro-ring r2" aria-hidden="true"></span>' +
      '<div class="tl-intro-col">' +
        '<div class="tl-intro-mark" aria-hidden="true">✦</div>' +
        '<div class="tl-intro-word">TAG LINE</div>' +
        '<div class="tl-intro-tag">Seamless Access</div>' +
      '</div>' +
      '<button type="button" class="tl-intro-skip">Skip</button>';
    document.body.appendChild(overlay);

    var timer = null;
    function close() {
      clearTimeout(timer);
      overlay.classList.add('out');
      setTimeout(function () { if (overlay.parentNode) overlay.parentNode.removeChild(overlay); }, 550);
    }
    overlay.querySelector('.tl-intro-skip').addEventListener('click', close);
    timer = setTimeout(close, reduce ? 900 : 2000);
  }
  launchIntro();

  // ---- Top toolbar (built now, so the theme picker can attach to it) ----
  var toolbar = document.createElement('div');
  toolbar.className = 'tl-toolbar';
  toolbar.innerHTML =
    '<div class="tl-wrap-rel">' +
      '<button type="button" class="tl-tool" id="tlBellBtn" aria-label="Notifications" aria-expanded="false" aria-controls="tlBellPop">' + svg('bell') + '<span class="tl-dot" hidden></span></button>' +
      '<div class="tl-pop tl-bell-pop" id="tlBellPop" role="dialog" aria-label="Notifications" hidden>' +
        '<div class="tl-bell-head"><span class="tl-pop-title">Notifications</span><button type="button" class="tl-bell-all" id="tlBellAll" hidden>Mark all read</button></div>' +
        '<div class="tl-bell-list" id="tlBellList"><p class="tl-bell-empty">Sign in to see your notifications.</p></div>' +
      '</div>' +
    '</div>' +
    '<button type="button" class="tl-tool" id="tlThemeBtn" aria-label="Change theme" aria-haspopup="dialog" aria-expanded="false">' + svg('palette') + '</button>' +
    '<button type="button" class="tl-tool" id="tlModeBtn" aria-label="Switch to dark mode"></button>' +
    '<button type="button" class="tl-avatar" id="tlAvatarBtn" aria-label="Open profile menu">' + svg('person') + '</button>';

  var topbar = document.querySelector('.topbar') || document.querySelector('.top');
  if (topbar) topbar.appendChild(toolbar);

  var bell = document.getElementById('tlBellBtn');
  var pop = document.getElementById('tlBellPop');
  bell.addEventListener('click', function (e) {
    e.stopPropagation();
    var open = pop.hidden;
    pop.hidden = !open;
    bell.setAttribute('aria-expanded', String(open));
    if (open) loadBell();
  });
  pop.addEventListener('click', function (e) { e.stopPropagation(); });
  document.addEventListener('click', function () { pop.hidden = true; bell.setAttribute('aria-expanded', 'false'); });
  document.getElementById('tlBellAll').addEventListener('click', markAllBellRead);
  document.getElementById('tlAvatarBtn').addEventListener('click', function () { window.location.href = 'profile.html'; });

  // ---- Notifications bell: reads the signed-in user's rows (RLS keeps them to their own) ----
  var BELL_SAFE_LINK = /^\/?[A-Za-z0-9_\-.\/]+(\?[A-Za-z0-9_\-.=&%]*)?(#[A-Za-z0-9_\-]*)?$/;
  var bellUid = null;

  function bellTimeAgo(iso) {
    var mins = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
    if (mins < 1) return 'just now';
    if (mins < 60) return mins + ' min ago';
    var hrs = Math.round(mins / 60);
    if (hrs < 24) return hrs + ' h ago';
    return Math.round(hrs / 24) + ' d ago';
  }

  function bellItem(n) {
    var a = document.createElement('button');
    a.type = 'button';
    a.className = 'tl-bell-item' + (n.read_at ? '' : ' unread');
    var t = document.createElement('strong');
    t.textContent = n.title;
    a.appendChild(t);
    if (n.body) {
      var b = document.createElement('span');
      b.textContent = n.body;
      a.appendChild(b);
    }
    var w = document.createElement('small');
    w.textContent = bellTimeAgo(n.created_at);
    a.appendChild(w);
    a.addEventListener('click', function () { openBellItem(n); });
    return a;
  }

  function bellGroup(label, rows) {
    var wrap = document.createDocumentFragment();
    if (!rows.length) return wrap;
    var h = document.createElement('div');
    h.className = 'tl-bell-group';
    h.textContent = label;
    wrap.appendChild(h);
    rows.forEach(function (n) { wrap.appendChild(bellItem(n)); });
    return wrap;
  }

  function renderBell(rows) {
    var list = document.getElementById('tlBellList');
    var all = document.getElementById('tlBellAll');
    var dot = bell.querySelector('.tl-dot');
    list.innerHTML = '';
    if (!rows.length) {
      list.innerHTML = '<p class="tl-bell-empty">You are all caught up.</p>';
    } else {
      list.appendChild(bellGroup('New', rows.filter(function (n) { return !n.read_at; })));
      list.appendChild(bellGroup('Earlier', rows.filter(function (n) { return !!n.read_at; })));
    }
    var unread = rows.some(function (n) { return !n.read_at; });
    all.hidden = !unread;
    if (dot) dot.hidden = !unread;
  }

  async function loadBell() {
    if (typeof supabaseClient === 'undefined' || !supabaseClient) return;
    try {
      var s = await supabaseClient.auth.getSession();
      var uid = s && s.data && s.data.session && s.data.session.user && s.data.session.user.id;
      if (!uid) return;
      bellUid = uid;
      var r = await supabaseClient.from('notifications')
        .select('id,title,body,link,read_at,created_at')
        .eq('profile_id', uid)
        .order('created_at', { ascending: false })
        .limit(30);
      if (!r.error) renderBell(r.data || []);
    } catch (_e) {}
  }

  async function markAllBellRead() {
    if (!bellUid || !supabaseClient) return;
    try {
      await supabaseClient.from('notifications')
        .update({ read_at: new Date().toISOString() })
        .eq('profile_id', bellUid)
        .is('read_at', null);
    } catch (_e) {}
    loadBell();
  }

  async function openBellItem(n) {
    if (!n.read_at && bellUid && supabaseClient) {
      try {
        await supabaseClient.from('notifications').update({ read_at: new Date().toISOString() }).eq('id', n.id);
      } catch (_e) {}
    }
    if (n.link && BELL_SAFE_LINK.test(n.link)) { window.location.href = n.link; return; }
    loadBell();
  }

  loadBell();


  // Dark/light button: moon in light mode (tap for dark), sun in dark mode (tap for light).
  var modeBtn = document.getElementById('tlModeBtn');
  function paintMode() {
    var light = window.TLTheme ? window.TLTheme.isLight() : true;
    modeBtn.innerHTML = svg(light ? 'moon' : 'sun');
    modeBtn.setAttribute('aria-label', light ? 'Switch to dark mode' : 'Switch to light mode');
  }
  modeBtn.addEventListener('click', function () {
    if (!window.TLTheme) return;
    var toDark = window.TLTheme.isLight();
    var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!document.startViewTransition || reduce) { window.TLTheme.setDark(toDark); paintMode(); return; }
    // The new theme grows outward from the toggle, instead of flashing.
    var r = modeBtn.getBoundingClientRect();
    var x = r.left + r.width / 2, y = r.top + r.height / 2;
    var radius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
    var t = document.startViewTransition(function () { window.TLTheme.setDark(toDark); paintMode(); });
    t.ready.then(function () {
      document.documentElement.animate(
        { clipPath: ['circle(0px at ' + x + 'px ' + y + 'px)', 'circle(' + radius + 'px at ' + x + 'px ' + y + 'px)'] },
        { duration: 500, easing: 'ease-in-out', pseudoElement: '::view-transition-new(root)' }
      );
    }).catch(function () {});
  });
  paintMode();

  // ---- Bottom menu ----
  function buildBottom(variant, active) {
    // Sign-in screens keep only the top toolbar; the bottom menu appears on app pages.
    if (document.body && document.body.hasAttribute('data-tl-no-bottom')) return;
    var nav = document.createElement('nav');
    nav.className = 'tl-bottom';
    nav.setAttribute('aria-label', 'Main menu');
    nav.setAttribute('data-variant', variant);
    nav.innerHTML = MENUS[variant].map(function (item) {
      var isActive = item.id === active;
      var cls = 'tl-tab' + (item.centre ? ' centre' : ' pilled') + (isActive ? ' on' : '');
      var inner = item.centre
        ? '<span class="tl-fab">' + svg(item.icon) + '</span><span class="tl-label">' + item.label + '</span>'
        : svg(item.icon) + '<span class="tl-label">' + item.label + '</span>';
      if (item.action === 'drawer') {
        return '<button type="button" class="' + cls + '" data-drawer="1">' + inner + '</button>';
      }
      return '<a class="' + cls + '" href="' + item.href + '"' + (isActive ? ' aria-current="page"' : '') + '>' + inner + '</a>';
    }).join('');
    nav.querySelectorAll('[data-drawer]').forEach(function (b) {
      b.addEventListener('click', function () { if (isGuest()) window.location.href = 'login.html'; else drawerToggle(); });
    });

    // Tapped side tab: its icon and label glow orange until the next page is ready.
    nav.querySelectorAll('.tl-tab.pilled').forEach(function (tab) {
      tab.addEventListener('click', function (e) {
        // Signed-out visitors: every menu item except Discover goes to the login page.
        if (isGuest()) { e.preventDefault(); window.location.href = 'login.html'; return; }
        glowTab(nav, tab);
      });
    });
    document.body.appendChild(nav);
  }

  // A device with no saved user (cv_user is cleared on sign-out) is treated as a guest.
  function isGuest() {
    try { return !localStorage.getItem('cv_user'); } catch (e) { return false; }
  }

  function glowTab(nav, tab) {
    nav.querySelectorAll('.tl-tab.pilled').forEach(function (t) { t.classList.toggle('tl-glow', t === tab); });
  }

  // ---- Role: admins are organizers too ----
  function readCachedRole() {
    try { var u = JSON.parse(localStorage.getItem('cv_user') || 'null'); return u && u.role ? u.role : 'user'; } catch (e) { return 'user'; }
  }
  function fetchProfile() {
    if (typeof supabaseClient === 'undefined' || !supabaseClient) return Promise.resolve(null);
    return supabaseClient.auth.getSession().then(function (s) {
      var uid = s && s.data && s.data.session && s.data.session.user && s.data.session.user.id;
      if (!uid) return null;
      return supabaseClient.from('profiles').select('role, is_admin, name, nickname').eq('id', uid).maybeSingle()
        .then(function (r) { return r && r.data ? r.data : null; });
    }).catch(function () { return null; });
  }

  function applyProfile(profile) {
    var role = profile && profile.role ? profile.role : readCachedRole();
    var isAdmin = !!(profile && profile.is_admin === true);
    var variant = isAdmin ? 'admin' : (role === 'organizer' ? 'organizer' : 'user');

    var name = (profile && (profile.nickname || profile.name)) || '';
    if (!name) { try { var u = JSON.parse(localStorage.getItem('cv_user') || 'null'); name = u && (u.nickname || u.name) || ''; } catch (e) {} }
    var avatar = document.getElementById('tlAvatarBtn');
    if (avatar) {
      avatar.innerHTML = svg('person');
      avatar.setAttribute('aria-label', name ? 'Open profile menu for ' + name : 'Open profile menu');
    }

    try { localStorage.setItem(VARIANT_KEY, variant); } catch (e) {}
    var old = document.querySelector('.tl-bottom');
    if (old && old.getAttribute('data-variant') === variant && !old.classList.contains('tl-pending')) return;
    if (old) old.remove();
    buildBottom(variant, PAGE_TO_ID[page]);
  }

  // Build the bottom menu with the role seen last time on this device, so the wrong menu never flashes.
  // If this device has never seen a role, the menu stays hidden until the profile loads.
  var VARIANT_KEY = 'tl_bottom_variant';
  var savedVariant = null;
  try { savedVariant = localStorage.getItem(VARIANT_KEY); } catch (e) {}
  buildBottom(['admin', 'organizer'].indexOf(savedVariant) >= 0 ? savedVariant : 'user', PAGE_TO_ID[page]);
  if (!savedVariant) {
    var pendingNav = document.querySelector('.tl-bottom');
    if (pendingNav) pendingNav.classList.add('tl-pending');
  }

  var tries = 0;
  (function wait() {
    if (typeof supabaseClient !== 'undefined' && supabaseClient) {
      fetchProfile().then(function (p) { applyProfile(p); });
    } else if (tries++ < 40) {
      setTimeout(wait, 100);
    } else {
      applyProfile(null);
    }
  })();

  window.TLShell = { variantFor: function () { return null; } };
})();
