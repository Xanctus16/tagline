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

  window.TLMotion = { holdToConfirm: holdToConfirm, skeletonCards: skeletonCards, countTo: countTo };
})();
