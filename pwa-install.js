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
    showFirstCard();
    showBanner();
  });
  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    writeFlag(INSTALLED_KEY, '1');
    removeCard();
    removeBanner();
    refreshSideButton();
  });

  document.addEventListener('DOMContentLoaded', () => {
    const btn = document.getElementById('installAppBtn');
    if (btn) btn.addEventListener('click', installNow);
    refreshSideButton();
  });

  // ---- Visit-based prompts on the home page ----
  // Visit 1: a card. Visits 2 to 5: a banner while the app is still not installed.
  // Installing ends both. The pass-claim card above is unchanged.
  const VISIT_KEY = 'tl_visit_count';
  const INSTALLED_KEY = 'tl_installed';
  const BANNER_LAST_VISIT = 5;

  function isHome() {
    return (location.pathname.split('/').pop() || 'index.html') === 'index.html';
  }
  function readNum(key) {
    try { return Number(localStorage.getItem(key) || 0); } catch (e) { return 0; }
  }
  function writeFlag(key, value) {
    try { localStorage.setItem(key, value); } catch (e) { /* storage blocked: fine */ }
  }
  function isInstalled() {
    try { return localStorage.getItem(INSTALLED_KEY) === '1' || isStandalone; } catch (e) { return isStandalone; }
  }
  function sessionFlag(key) {
    try { return sessionStorage.getItem(key) === '1'; } catch (e) { return false; }
  }
  function setSessionFlag(key) {
    try { sessionStorage.setItem(key, '1'); } catch (e) { /* storage blocked: fine */ }
  }
  // A visit is counted once per browser session, on the home page only.
  function countVisit() {
    if (!isHome()) return readNum(VISIT_KEY);
    if (sessionFlag('tl_visit_counted')) return readNum(VISIT_KEY);
    setSessionFlag('tl_visit_counted');
    const n = readNum(VISIT_KEY) + 1;
    writeFlag(VISIT_KEY, String(n));
    return n;
  }
  function canInstallNow() {
    return !!deferredPrompt || isIOS;
  }

  const visitNo = countVisit();

  function showFirstCard() {
    if (!isHome() || visitNo !== 1 || isInstalled() || !canInstallNow()) return;
    if (sessionFlag('tl_first_card')) return;
    setSessionFlag('tl_first_card');
    showCard(
      'Add Tag Line to your Home Screen',
      'Open Tag Line like an app, one tap away. Install takes a few seconds.',
      [
        { label: 'Not now', onClick: removeCard },
        { label: 'Install', primary: true, onClick: installNow },
      ]
    );
  }

  function removeBanner() {
    const el = document.getElementById('pwaBanner');
    if (el) el.remove();
  }

  function showBanner() {
    if (!isHome() || visitNo < 2 || visitNo > BANNER_LAST_VISIT) return;
    if (isInstalled() || !canInstallNow() || sessionFlag('tl_banner')) return;
    if (document.getElementById('pwaBanner')) return;
    setSessionFlag('tl_banner');
    const banner = el('div', 'pwa-banner');
    banner.id = 'pwaBanner';
    banner.setAttribute('role', 'region');
    banner.setAttribute('aria-label', 'Install Tag Line');
    banner.appendChild(el('span', 'pwa-banner-text', 'Install Tag Line for one-tap access'));
    const install = el('button', 'pwa-primary', 'Install');
    install.type = 'button';
    install.addEventListener('click', () => { removeBanner(); installNow(); });
    banner.appendChild(install);
    const close = el('button', 'pwa-banner-close', '\u00d7');
    close.type = 'button';
    close.setAttribute('aria-label', 'Close');
    close.addEventListener('click', removeBanner);
    banner.appendChild(close);
    document.body.appendChild(banner);
  }

  document.addEventListener('DOMContentLoaded', () => {
    // Give the page a moment to settle, then show whichever prompt applies.
    setTimeout(() => { showFirstCard(); showBanner(); }, 2500);
  });

  window.TaglinePWA = { offerAfterClaim, installNow };
})();
