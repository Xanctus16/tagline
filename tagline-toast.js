// One shared toast for every page. Load it before the page's own script, because pages call showToast as they load.
// showToast(badgeText, title, icon): a short message in the corner that does not block the page.
// At most three toasts show at once, each closes itself after 4.5 seconds, and each can be closed by hand.
(function () {
  var MAX_TOASTS = 3;
  var LIFE_MS = 4500;

  function escapeText(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }

  function showToast(badgeText, title, icon) {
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

  window.showToast = showToast;
})();
