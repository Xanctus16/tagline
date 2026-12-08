// Tag Line install prompt: shown after a pass is claimed, and as a sidebar button.
// Android/Chrome: uses the browser's install prompt. iPhone Safari: a three-step guide.
(function () {
  const DISMISS_KEY = 'cv_install_dismissed_until';
  const HIDE_DAYS = 30;
  let deferredPrompt = null;

  const ua = navigator.userAgent || '';
  const isIOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isStandalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  const isIOSSafari = isIOS && /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS/.test(ua);

  function dismissedRecently() {
    try { return Date.now() < Number(localStorage.getItem(DISMISS_KEY) || 0); } catch (e) { return false; }
  }
  function rememberDismiss() {
    try { localStorage.setItem(DISMISS_KEY, String(Date.now() + HIDE_DAYS * 864e5)); } catch (e) { /* storage blocked: fine */ }
  }

  function removeCard() {
    const el = document.getElementById('pwaInstallCard');
    if (el) el.remove();
  }

  function el(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text) node.textContent = text;
    return node;
  }

  function showCard(title, text, actions) {
    removeCard();
    const card = el('section', 'pwa-card');
    card.id = 'pwaInstallCard';
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-label', 'Install Tag Line');
    card.appendChild(el('strong', 'pwa-title', title));
    card.appendChild(el('p', 'pwa-text', text));
    const row = el('div', 'pwa-actions');
    actions.forEach((a) => {
      const b = el('button', a.primary ? 'pwa-primary' : 'pwa-secondary', a.label);
      b.type = 'button';
      b.addEventListener('click', a.onClick);
      row.appendChild(b);
    });
    card.appendChild(row);
    document.body.appendChild(card);
  }

  function showIOSGuide() {
    showCard(
      'Add Tag Line to your Home Screen',
      '1. Tap the Share button at the bottom of Safari.  2. Tap "Add to Home Screen".  3. Tap "Add".',
      [{ label: 'Got it', primary: true, onClick: () => { rememberDismiss(); removeCard(); } }]
    );
  }

  function showNotSafariNote() {
    showCard(
      'Open this page in Safari',
      'To add Tag Line to your Home Screen on iPhone, open this page in Safari, then tap Share and "Add to Home Screen".',
      [{ label: 'Got it', primary: true, onClick: () => { rememberDismiss(); removeCard(); } }]
    );
  }

  async function installNow() {
    if (deferredPrompt) {
      const prompt = deferredPrompt;
      deferredPrompt = null;
      prompt.prompt();
      const choice = await prompt.userChoice.catch(() => null);
      if (!choice || choice.outcome !== 'accepted') rememberDismiss();
      removeCard();
      refreshSideButton();
    } else if (isIOS) {
      if (isIOSSafari) showIOSGuide(); else showNotSafariNote();
    }
  }

  // Shown after a successful claim, unless already installed or dismissed recently.
  function offerAfterClaim() {
    if (isStandalone || dismissedRecently()) return;
    if (!deferredPrompt && !isIOS) return;
    showCard(
      'Keep your pass one tap away',
      'Add Tag Line to your Home Screen so your passes open in one tap.',
      [
        { label: 'Install', primary: true, onClick: installNow },
        { label: 'Not now', onClick: () => { rememberDismiss(); removeCard(); } },
      ]
    );
  }

  function refreshSideButton() {
    const btn = document.getElementById('installAppBtn');
    if (!btn) return;
    btn.hidden = isStandalone || !(deferredPrompt || isIOS);
  }

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    refreshSideButton();
  });
  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    removeCard();
    refreshSideButton();
  });

  document.addEventListener('DOMContentLoaded', () => {
    const btn = document.getElementById('installAppBtn');
    if (btn) btn.addEventListener('click', installNow);
    refreshSideButton();
  });

  window.TaglinePWA = { offerAfterClaim, installNow };
})();
