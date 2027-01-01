/* Tag Line app shell: top toolbar (notifications, theme, admin, profile) and the bottom menu.
   Button lists come from the signed-in user's role. Admins also get the organizer menu.
*/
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

  // ---- Launch intro: plays once per cold launch from the home-screen icon (standalone mode) ----
  // The page's head script adds html.tl-intro-on when the intro should show, and the markup is already on the page,
  // so it covers the first paint. The text waits for the fonts (at most 1.2 s), so it does not jump.
  function launchIntro() {
    var root = document.documentElement;
    var overlay = document.getElementById('tlIntro');
    if (!overlay || !root.classList.contains('tl-intro-on')) return;
    try { sessionStorage.setItem('tl_intro_done', '1'); } catch (e) {}

    var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var finished = false;
    function finish() {
      if (finished) return;
      finished = true;
      overlay.classList.add('tl-intro-out');
      setTimeout(function () {
        root.classList.remove('tl-intro-on');
        overlay.classList.remove('tl-intro-out');
      }, 450);
    }

    var fontsReady = (document.fonts && document.fonts.ready) ? document.fonts.ready : Promise.resolve();
    var cap = new Promise(function (resolve) { setTimeout(resolve, 1200); });
    Promise.race([fontsReady, cap]).then(function () {
      if (finished) return;
      overlay.classList.add('tl-intro-go');
      setTimeout(finish, reduce ? 900 : 2000);
    });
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
  // Pages without their own top bar get the same buttons in a row at the very top.
  else if (document.body) { toolbar.classList.add('tl-solo'); document.body.insertBefore(toolbar, document.body.firstChild); }

  // Look inside the toolbar, not the page: it is not on the page at all on pages without a top bar (e.g. voting).
  var bell = toolbar.querySelector('#tlBellBtn');
  var pop = toolbar.querySelector('#tlBellPop');
  bell.addEventListener('click', function (e) {
    e.stopPropagation();
    var open = pop.hidden;
    pop.hidden = !open;
    bell.setAttribute('aria-expanded', String(open));
    if (open) loadBell();
  });
  pop.addEventListener('click', function (e) { e.stopPropagation(); });
  document.addEventListener('click', function () { pop.hidden = true; bell.setAttribute('aria-expanded', 'false'); });
  toolbar.querySelector('#tlBellAll').addEventListener('click', markAllBellRead);
  toolbar.querySelector('#tlAvatarBtn').addEventListener('click', function () { window.location.href = 'profile.html'; });

  // ---- Notifications bell: reads the signed-in user's rows (RLS keeps them to their own) ----
  var BELL_SAFE_LINK = /^\/?[A-Za-z0-9_\-.\/]+(\?[A-Za-z0-9_\-.=&%]*)?(#[A-Za-z0-9_\-]*)?$/;
  var bellUid = null;
  var bellDbRows = [];

  // This session's pop-ups (tagline-toast.js) appear in the bell too, marked so a tap only clears them.
  function bellLocalRows() {
    try {
      return (typeof window.tlToastLog === 'function' ? window.tlToastLog() : []).map(function (n) {
        return { id: n.id, title: n.title, body: n.body, link: null, read_at: n.read_at, created_at: n.created_at, _local: true };
      });
    } catch (_e) { return []; }
  }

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
    a.addEventListener('click', function () { if (n._local) { if (window.tlToastMarkRead) window.tlToastMarkRead(n.id); loadBell(); return; } openBellItem(n); });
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

  function renderBell(dbRows) {
    bellDbRows = dbRows || bellDbRows;
    var rows = bellDbRows.concat(bellLocalRows()).sort(function (a, b) {
      return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    });
    var list = toolbar.querySelector('#tlBellList');
    var all = toolbar.querySelector('#tlBellAll');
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
    if (typeof supabaseClient === 'undefined' || !supabaseClient) { renderBell([]); return; }
    try {
      var s = await supabaseClient.auth.getSession();
      var uid = s && s.data && s.data.session && s.data.session.user && s.data.session.user.id;
      if (!uid) { bellUid = null; renderBell([]); return; }
      bellUid = uid;
      var r = await supabaseClient.from('notifications')
        .select('id,title,body,link,read_at,created_at')
        .eq('profile_id', uid)
        .order('created_at', { ascending: false })
        .limit(30);
      if (!r.error) renderBell(r.data || []);
    } catch (_e) { renderBell(bellDbRows); }
  }

  window.addEventListener('tl:toast', function () { renderBell(null); });

  async function markAllBellRead() {
    if (window.tlToastMarkRead) window.tlToastMarkRead();
    if (!bellUid || !supabaseClient) { loadBell(); return; }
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
  var modeBtn = toolbar.querySelector('#tlModeBtn');
  function paintMode() {
    var light = window.TLTheme ? window.TLTheme.isLight() : true;
    modeBtn.innerHTML = svg(light ? 'moon' : 'sun');
    modeBtn.setAttribute('aria-label', light ? 'Switch to dark mode' : 'Switch to light mode');
  }
  modeBtn.addEventListener('click', function () {
    if (!window.TLTheme) return;
    var toDark = window.TLTheme.isLight();
    // The new theme grows outward from the toggle, the same way as picking a theme.
    var r = modeBtn.getBoundingClientRect();
    window.TLTheme.reveal(r.left + r.width / 2, r.top + r.height / 2, function () { window.TLTheme.setDark(toDark); paintMode(); });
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
      return '<a class="' + cls + '" href="' + item.href + '"' + (isActive ? ' aria-current="page"' : '') + '>' + inner + '</a>';
    }).join('');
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
    var avatar = toolbar.querySelector('#tlAvatarBtn');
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

  // ---- TAL quick menu: tap an option, no typing. Not shown on Vibes or the scan pages. ----
  var TAL_SKIP = ['vibes.html', 'verify.html', 'verify_organizer.html'];
  var TAL_FIND = [
    { key: 'favorites', label: 'Favorite organizers' },
    { key: 'free', label: 'Free' },
    { key: 'under', label: 'Under ₦2K' },
    { key: 'today', label: 'Today' },
    { key: 'weekend', label: 'This weekend' }
  ];
  var TAL_GO = [
    { label: 'My settings', href: 'profile.html' },
    { label: 'Vibes', href: 'vibes.html' },
    { label: 'Saved event passes', href: 'ticket.html' },
    { label: 'Followed organizers', href: 'followed.html' },
    { label: 'Past events', href: 'profile.html#past' },
    { label: 'Coming events', href: 'profile.html#up' }
  ];
  var TAL_CSS = '' +
    '.tal-fab{position:fixed;right:max(16px,env(safe-area-inset-right,0px));bottom:92px;z-index:60;height:48px;padding:0 18px;border-radius:999px;border:0;background:var(--accent,#6a3df0);color:var(--accent-fg,#fff);font-weight:700;font-size:14px;font-family:system-ui,sans-serif;box-shadow:0 10px 24px rgba(0,0,0,.25);cursor:pointer}' +
    '.tal-panel{position:fixed;right:max(16px,env(safe-area-inset-right,0px));bottom:152px;z-index:60;width:min(300px,calc(100vw - 32px));max-height:min(60vh,420px);overflow:auto;scrollbar-width:none;-ms-overflow-style:none;background:var(--panel,#fff);color:var(--fg,#1d1c1a);border:1px solid var(--line,#e4e1da);border-radius:14px;padding:10px;display:grid;gap:6px;box-shadow:0 12px 30px rgba(0,0,0,.2)}' +
    '.tal-panel[hidden]{display:none}' + '.tal-panel::-webkit-scrollbar{display:none}' +
    '.tal-panel h3{font-size:12px;letter-spacing:.05em;text-transform:uppercase;color:var(--muted,#6b6760);margin:6px 6px 2px;font-weight:600}' +
    '.tal-opt{text-align:left;padding:8px 12px;border-radius:10px;border:0;background:var(--chip,#ecebe6);color:inherit;font:14px/1.3 system-ui,sans-serif;text-decoration:none;display:block;cursor:pointer}' +
    '.tal-opt.on{outline:2px solid var(--accent,#6a3df0)}';

  function talHere() { return (location.pathname.split('/').pop() || 'index.html'); }

  function initTal() {
    var here = talHere();
    if (TAL_SKIP.indexOf(here) >= 0 || document.getElementById('talFab')) return;

    var style = document.createElement('style');
    style.textContent = TAL_CSS;
    document.head.appendChild(style);

    var fab = document.createElement('button');
    fab.id = 'talFab';
    fab.type = 'button';
    fab.className = 'tal-fab';
    fab.textContent = 'TAL';
    fab.setAttribute('aria-label', 'Open TAL quick menu');
    fab.setAttribute('aria-expanded', 'false');
    fab.setAttribute('aria-controls', 'talPanel');

    var panel = document.createElement('div');
    panel.id = 'talPanel';
    panel.className = 'tal-panel';
    panel.hidden = true;
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', 'TAL quick menu');

    var html = '<h3>Find events</h3>';
    TAL_FIND.forEach(function (o) {
      html += '<button type="button" class="tal-opt" data-find="' + o.key + '">' + o.label + '</button>';
    });
    html += '<h3>Go to</h3>';
    TAL_GO.forEach(function (o) {
      html += '<a class="tal-opt" href="' + o.href + '">' + o.label + '</a>';
    });
    panel.innerHTML = html;

    function setOpen(open) {
      panel.hidden = !open;
      fab.setAttribute('aria-expanded', open ? 'true' : 'false');
    }

    fab.addEventListener('click', function () { setOpen(panel.hidden); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') setOpen(false); });
    document.addEventListener('click', function (e) {
      if (!panel.hidden && !panel.contains(e.target) && e.target !== fab) setOpen(false);
    });

    panel.addEventListener('click', function (e) {
      var find = e.target.closest('[data-find]');
      if (find) {
        var key = find.getAttribute('data-find');
        setOpen(false);
        if (here === 'index.html' && typeof window.toggleQuickFilter === 'function') {
          if (key === 'favorites') { window.toggleFavoritesFilter(); }
          else { window.toggleQuickFilter(key); }
          window.scrollTo({ top: 0, behavior: 'smooth' });
        } else {
          window.location.href = 'index.html?quick=' + encodeURIComponent(key);
        }
        return;
      }
      var link = e.target.closest('a.tal-opt');
      if (link && isGuest()) { e.preventDefault(); window.location.href = 'login.html'; }
    });

    document.body.append(panel, fab);
  }
  initTal();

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
