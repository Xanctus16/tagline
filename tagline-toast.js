// One shared toast for every page. Load it before the page's own script, because pages call showToast as they load.
// showToast(badgeText, title, icon): a short pop-up in the corner that does not block the page.
// At most three pop-ups show at once, each closes itself after 4.5 seconds, and each can be closed by hand.
// Every pop-up is also kept in a short log (this tab's session) so the notifications bell can list it.
(function () {
  var MAX_TOASTS = 3;
  var LIFE_MS = 4500;
  var LOG_KEY = 'tl_toast_log';
  var LOG_MAX = 30;

  function escapeText(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }

  function readLog() {
    try {
      var parsed = JSON.parse(window.sessionStorage.getItem(LOG_KEY) || '[]');
      return Array.isArray(parsed) ? parsed : [];
    } catch (_e) { return []; }
  }

  function writeLog(list) {
    try { window.sessionStorage.setItem(LOG_KEY, JSON.stringify(list.slice(-LOG_MAX))); } catch (_e) {}
  }

  function logToast(badgeText, title, icon) {
    var list = readLog();
    list.push({
      id: 'local-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7),
      title: String(title == null ? '' : title),
      body: String(badgeText == null ? '' : badgeText),
      icon: String(icon || ''),
      created_at: new Date().toISOString(),
      read_at: null
    });
    writeLog(list);
    window.dispatchEvent(new CustomEvent('tl:toast'));
  }

  function showToast(badgeText, title, icon) {
    logToast(badgeText, title, icon);

    var container = document.getElementById('toastContainer');
    if (!container) {
      container = document.createElement('div');
      container.id = 'toastContainer';
      container.className = 'cv-toast-container';
      container.setAttribute('aria-live', 'polite');
      document.body.appendChild(container);
    }

    while (container.children.length >= MAX_TOASTS) {
      container.firstElementChild.remove();
    }

    var now = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    var toast = document.createElement('div');
    toast.className = 'cv-toast';
    toast.setAttribute('role', 'status');
    toast.innerHTML =
      '<div class="cv-toast-icon" aria-hidden="true">' + escapeText(icon || '✦') + '</div>' +
      '<div class="cv-toast-content">' +
        '<div class="cv-toast-tag">' + escapeText(badgeText) + '</div>' +
        '<div class="cv-toast-title">' + escapeText(title) + '</div>' +
        '<div class="cv-toast-time">' + escapeText(now) + '</div>' +
      '</div>' +
      '<button type="button" class="cv-toast-close" aria-label="Dismiss notification">×</button>';

    toast.querySelector('.cv-toast-close').addEventListener('click', function () { toast.remove(); });
    container.appendChild(toast);

    setTimeout(function () {
      if (!toast.isConnected) return;
      toast.style.animation = 'slideOut 0.3s forwards';
      setTimeout(function () { toast.remove(); }, 300);
    }, LIFE_MS);
  }

  // The bell reads these: this session's pop-ups, newest last.
  window.tlToastLog = readLog;
  window.tlToastMarkRead = function (id) {
    var list = readLog();
    var now = new Date().toISOString();
    list.forEach(function (n) { if (!id || n.id === id) n.read_at = n.read_at || now; });
    writeLog(list);
    window.dispatchEvent(new CustomEvent('tl:toast'));
  };

  window.showToast = showToast;
})();
