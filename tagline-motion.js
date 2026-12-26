/* Tag Line motion helpers. Loaded before a page's own scripts.
   - TLMotion.holdToConfirm(selector, onConfirm): the button runs onConfirm only after it is held
     for 1.2 seconds. Letting go early cancels. A quick tap does nothing.
   - TLMotion.skeletonCards(n): grey placeholder cards the same size as real cards.
   Visuals and reduced-motion handling live in tagline-shell.css. */
(function () {
  'use strict';
  var HOLD_MS = 1200;
  var holds = [];
  var active = null;

  function match(target) {
    if (!target || !target.closest) return null;
    for (var i = 0; i < holds.length; i++) {
      var el = target.closest(holds[i].selector);
      if (el) return { el: el, def: holds[i] };
    }
    return null;
  }

  function cancel() {
    if (!active) return;
    clearTimeout(active.timer);
    active.el.classList.remove('tl-holding');
    active = null;
  }

  function begin(hit) {
    if (active || hit.el.disabled) return;
    var el = hit.el;
    el.classList.add('tl-holding');
    el.style.setProperty('--tl-hold-ms', HOLD_MS + 'ms');
    var timer = setTimeout(function () {
      cancel();
      hit.def.onConfirm(el);
    }, HOLD_MS);
    active = { el: el, timer: timer };
  }

  document.addEventListener('pointerdown', function (e) {
    if (e.button !== 0) return;
    var hit = match(e.target);
    if (hit) begin(hit);
  }, true);
  document.addEventListener('pointerup', cancel, true);
  document.addEventListener('pointercancel', cancel, true);
  document.addEventListener('pointermove', function (e) {
    if (active && !active.el.contains(e.target)) cancel();
  }, true);
  document.addEventListener('keydown', function (e) {
    if (e.repeat || (e.key !== 'Enter' && e.key !== ' ')) return;
    var hit = match(e.target);
    if (hit) { e.preventDefault(); begin(hit); }
  }, true);
  document.addEventListener('keyup', function (e) {
    if (e.key === 'Enter' || e.key === ' ') cancel();
  }, true);
  window.addEventListener('blur', cancel);
  // Held buttons never run their normal click, so only the full hold does anything.
  window.addEventListener('click', function (e) {
    if (match(e.target)) { e.preventDefault(); e.stopPropagation(); }
  }, true);

  function holdToConfirm(selector, onConfirm) {
    holds.push({ selector: selector, onConfirm: onConfirm });
  }

  function skeletonCards(n) {
    var html = '<span class="tl-sr">Loading</span>';
    for (var i = 0; i < n; i++) {
      html += '<div class="tl-skel-card" aria-hidden="true"><div class="tl-skel-img"></div><div class="tl-skel-line"></div><div class="tl-skel-line short"></div></div>';
    }
    return html;
  }

  // Counts a number up or down to its new value. A new value during a count starts from
  // the number on screen, so the animation never jumps back.
  function countTo(el, to, format) {
    var fmt = format || function (n) { return String(Math.round(n)); };
    var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var from = typeof el._shown === 'number' ? el._shown : NaN;
    if (el._countRaf) { cancelAnimationFrame(el._countRaf); el._countRaf = null; }
    if (reduce || isNaN(from) || from === to) { el._shown = to; el.textContent = fmt(to); return; }
    var start = performance.now(), dur = 600;
    var begin = from;
    function step(now) {
      var t = Math.min(1, (now - start) / dur);
      var eased = 1 - Math.pow(1 - t, 3);
      el._shown = begin + (to - begin) * eased;
      el.textContent = fmt(el._shown);
      el._countRaf = t < 1 ? requestAnimationFrame(step) : null;
    }
    el._countRaf = requestAnimationFrame(step);
  }

  // Instant button feedback. Disables the button and shows busyText straight away.
  // success() shows a tick briefly, then restores the label. After 15 seconds the label is
  // restored anyway, so a button never stays stuck on "Saving…".
  // disabledAfter() (optional) says whether the button should stay disabled once restored.
  function busy(btn, busyText, disabledAfter) {
    var prev = btn.textContent;
    var timer = setTimeout(restore, 15000);
    btn.disabled = true;
    btn.setAttribute('aria-busy', 'true');
    btn.textContent = busyText;
    function restore() {
      clearTimeout(timer);
      btn.disabled = disabledAfter ? !!disabledAfter() : false;
      btn.removeAttribute('aria-busy');
      btn.textContent = prev;
    }
    return {
      success: function (text) {
        clearTimeout(timer);
        btn.textContent = text || '\u2713 Saved';
        setTimeout(restore, 900);
      },
      fail: restore
    };
  }

  // Rejects if the promise has not settled within ms. The request may still finish later,
  // so callers re-read the data rather than assuming it failed.
  function timeout(promise, ms, message) {
    var t;
    return Promise.race([
      Promise.resolve(promise),
      new Promise(function (_, reject) {
        t = setTimeout(function () { reject(new Error(message || 'Timed out')); }, ms);
      })
    ]).then(function (v) { clearTimeout(t); return v; }, function (e) { clearTimeout(t); throw e; });
  }

  function skeletonRows(n) {
    var html = '<span class="tl-sr">Loading</span>';
    for (var i = 0; i < n; i++) {
      html += '<div class="tl-skel-row" aria-hidden="true"><div class="tl-skel-dot"></div><div class="tl-skel-stack"><div class="tl-skel-line"></div><div class="tl-skel-line short"></div></div></div>';
    }
    return html;
  }

  function errorState(el, message, retry) {
    el.innerHTML = '';
    var box = document.createElement('div');
    box.className = 'tl-error';
    box.setAttribute('role', 'alert');
    var p = document.createElement('p');
    p.textContent = message;
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'tl-retry';
    b.textContent = 'Retry';
    b.addEventListener('click', function () { if (retry) retry(); });
    box.appendChild(p);
    box.appendChild(b);
    el.appendChild(box);
  }

  // Shows skeleton markup in el. If the load has not finished after 10 seconds, shows an
  // error with a Retry button. Returns stop(), which the caller runs when the load ends.
  function loadingGuard(el, skeletonHtml, retry, message) {
    el.innerHTML = skeletonHtml;
    var t = setTimeout(function () {
      errorState(el, message || 'This is taking too long. Check your connection and try again.', retry);
    }, 10000);
    return function stop() { clearTimeout(t); };
  }

  // Inline onerror for images: first try the full-size original, then give up quietly.
  // Pages pass onGiveUp to tidy up, for example to drop a "has image" class.
  function imgFallback(img, onGiveUp) {
    if (img.dataset.orig && !img.dataset.fb) {
      img.dataset.fb = '1';
      img.src = img.dataset.orig;
      return;
    }
    if (onGiveUp) onGiveUp.call(img);
    img.remove();
  }

  // Asks Supabase Storage for a smaller copy of a public image. Other URLs are returned unchanged.
  function resizedUrl(url, width) {
    if (!url || url.indexOf('/storage/v1/object/public/') === -1) return url;
    var sep = url.indexOf('?') === -1 ? '?' : '&';
    return url.replace('/storage/v1/object/public/', '/storage/v1/render/image/public/') + sep + 'width=' + width + '&quality=70&resize=cover';
  }

  // Keeps Tab and Shift+Tab inside a dialog or bottom sheet, and sends focus back where it came from on close.
  // onEscape (optional) runs when Escape is pressed. Returns a function that releases the trap.
  function trapFocus(container, onEscape) {
    var previous = document.activeElement;
    var FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
    function items() {
      return Array.prototype.slice.call(container.querySelectorAll(FOCUSABLE)).filter(function (el) {
        return el.offsetParent !== null || el === document.activeElement;
      });
    }
    function onKey(e) {
      if (e.key === 'Escape' && onEscape) { e.preventDefault(); onEscape(); return; }
      if (e.key !== 'Tab') return;
      var list = items();
      if (!list.length) { e.preventDefault(); return; }
      var first = list[0], last = list[list.length - 1];
      var inside = container.contains(document.activeElement);
      if (e.shiftKey && (!inside || document.activeElement === first)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && (!inside || document.activeElement === last)) { e.preventDefault(); first.focus(); }
    }
    document.addEventListener('keydown', onKey, true);
    var start = items()[0];
    if (start) start.focus();
    return function release() {
      document.removeEventListener('keydown', onKey, true);
      if (previous && previous.isConnected && typeof previous.focus === 'function') previous.focus();
    };
  }

  window.TLMotion = {
    holdToConfirm: holdToConfirm, skeletonCards: skeletonCards, countTo: countTo,
    busy: busy, timeout: timeout, skeletonRows: skeletonRows, errorState: errorState,
    loadingGuard: loadingGuard, imgFallback: imgFallback, resizedUrl: resizedUrl, trapFocus: trapFocus
  };
})();
