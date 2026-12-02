/* ==========================================================================
   TagLineQR: tiny, dependency-free QR code generator for pass codes.
   Byte mode, error-correction level M, versions 1-6 (up to 106 characters).
   Usage:  <div data-qr="TL-ABCD2345"></div>  then  TagLineQR.mount();
   Implements ISO/IEC 18004 (same algorithm as the public-domain reference
   encoders): Reed-Solomon over GF(256), 8 mask patterns, penalty scoring.
   ========================================================================== */
(function (global) {
  'use strict';

  // version -> [total codewords, ECC codewords per block, number of blocks] at level M
  var V = [null, [26, 10, 1], [44, 16, 1], [70, 26, 1], [100, 18, 2], [134, 24, 2], [172, 16, 4]];
  var ALIGN = [null, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34]];

  // ---- Reed-Solomon over GF(256), polynomial 0x11D -----------------------
  var EXP = new Array(512), LOG = new Array(256);
  (function () {
    var x = 1, i;
    for (i = 0; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 256) x ^= 0x11d; }
    for (i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
  })();
  function gmul(a, b) { return a && b ? EXP[LOG[a] + LOG[b]] : 0; }
  function rsGenerator(deg) {
    var p = [1], i, j;
    for (i = 0; i < deg; i++) {
      var q = new Array(p.length + 1).fill(0);
      for (j = 0; j < p.length; j++) { q[j] ^= p[j]; q[j + 1] ^= gmul(p[j], EXP[i]); }
      p = q;
    }
    return p; // highest-order coefficient first, leading 1
  }
  function rsRemainder(data, deg) {
    var gen = rsGenerator(deg), res = new Array(deg).fill(0);
    data.forEach(function (b) {
      var f = b ^ res.shift();
      res.push(0);
      for (var i = 0; i < deg; i++) res[i] ^= gmul(gen[i + 1], f);
    });
    return res;
  }

  function utf8(str) {
    var out = [], s = unescape(encodeURIComponent(String(str)));
    for (var i = 0; i < s.length; i++) out.push(s.charCodeAt(i));
    return out;
  }

  // ---- Encode text -> boolean matrix (true = dark module) -----------------
  function encode(text) {
    var bytes = utf8(text), ver = 0, v, i, j, b;
    for (v = 1; v <= 6; v++) { if (bytes.length <= V[v][0] - V[v][1] * V[v][2] - 2) { ver = v; break; } }
    if (!ver) throw new Error('QR text too long');
    var total = V[ver][0], ecc = V[ver][1], nb = V[ver][2], dataCw = total - ecc * nb;

    // data bits: mode 0100 (byte), 8-bit count, payload, terminator, padding
    var bits = [];
    function put(val, len) { for (var k = len - 1; k >= 0; k--) bits.push((val >>> k) & 1); }
    put(4, 4); put(bytes.length, 8);
    bytes.forEach(function (x) { put(x, 8); });
    put(0, Math.min(4, dataCw * 8 - bits.length));
    while (bits.length % 8) bits.push(0);
    var cw = [];
    for (i = 0; i < bits.length; i += 8) cw.push(parseInt(bits.slice(i, i + 8).join(''), 2));
    for (var pad = 0xEC; cw.length < dataCw; pad ^= 0xEC ^ 0x11) cw.push(pad);

    // split into blocks, add ECC, interleave
    var per = dataCw / nb, blocks = [], eccs = [];
    for (b = 0; b < nb; b++) {
      var d = cw.slice(b * per, (b + 1) * per);
      blocks.push(d); eccs.push(rsRemainder(d, ecc));
    }
    var out = [];
    for (i = 0; i < per; i++) blocks.forEach(function (blk) { out.push(blk[i]); });
    for (i = 0; i < ecc; i++) eccs.forEach(function (e) { out.push(e[i]); });

    // matrix + function-pattern map
    var n = 17 + 4 * ver, m = [], fn = [];
    for (i = 0; i < n; i++) { m.push(new Array(n).fill(false)); fn.push(new Array(n).fill(false)); }
    function setF(x, y, dark) { m[y][x] = dark; fn[y][x] = true; }

    for (i = 0; i < n; i++) { setF(6, i, i % 2 === 0); setF(i, 6, i % 2 === 0); }      // timing
    function finder(cx, cy) {
      for (var dy = -4; dy <= 4; dy++) for (var dx = -4; dx <= 4; dx++) {
        var x = cx + dx, y = cy + dy;
        if (x < 0 || y < 0 || x >= n || y >= n) continue;
        var dist = Math.max(Math.abs(dx), Math.abs(dy));
        setF(x, y, dist !== 2 && dist !== 4);
      }
    }
    finder(3, 3); finder(n - 4, 3); finder(3, n - 4);
    var al = ALIGN[ver], last = al[al.length - 1];
    al.forEach(function (a) { al.forEach(function (c) {
      if ((a === 6 && c === 6) || (a === 6 && c === last) || (a === last && c === 6)) return;
      for (var dy = -2; dy <= 2; dy++) for (var dx = -2; dx <= 2; dx++)
        setF(a + dx, c + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    }); });

    function drawFormat(mask) {            // error-correction level M = 0b00
      var data = mask, rem = data, k;
      for (k = 0; k < 10; k++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
      var fb = ((data << 10) | rem) ^ 0x5412;
      function bit(x) { return ((fb >>> x) & 1) !== 0; }
      for (k = 0; k <= 5; k++) setF(8, k, bit(k));
      setF(8, 7, bit(6)); setF(8, 8, bit(7)); setF(7, 8, bit(8));
      for (k = 9; k < 15; k++) setF(14 - k, 8, bit(k));
      for (k = 0; k < 8; k++) setF(n - 1 - k, 8, bit(k));
      for (k = 8; k < 15; k++) setF(8, n - 15 + k, bit(k));
      setF(8, n - 8, true);                // always-dark module
    }
    drawFormat(0);                          // reserve the format areas

    // place codewords in the zigzag order
    var all = [], k = 0;
    out.forEach(function (c) { for (var s = 7; s >= 0; s--) all.push((c >>> s) & 1); });
    for (var right = n - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (var vert = 0; vert < n; vert++) for (j = 0; j < 2; j++) {
        var x = right - j, upward = ((right + 1) & 2) === 0, y = upward ? n - 1 - vert : vert;
        if (!fn[y][x] && k < all.length) { m[y][x] = all[k] === 1; k++; }
      }
    }

    function applyMask(mask) {
      for (var y = 0; y < n; y++) for (var x = 0; x < n; x++) {
        if (fn[y][x]) continue;
        var inv;
        switch (mask) {
          case 0: inv = (x + y) % 2 === 0; break;
          case 1: inv = y % 2 === 0; break;
          case 2: inv = x % 3 === 0; break;
          case 3: inv = (x + y) % 3 === 0; break;
          case 4: inv = (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0; break;
          case 5: inv = (x * y) % 2 + (x * y) % 3 === 0; break;
          case 6: inv = ((x * y) % 2 + (x * y) % 3) % 2 === 0; break;
          default: inv = ((x + y) % 2 + (x * y) % 3) % 2 === 0;
        }
        if (inv) m[y][x] = !m[y][x];
      }
    }

    function penalty() {
      var score = 0, x, y, run, dark = 0;
      var P1 = [1,0,1,1,1,0,1,0,0,0,0], P2 = [0,0,0,0,1,0,1,1,1,0,1];
      function line(get) {                 // runs of 5+ and finder-like patterns
        var seq = [], t;
        for (t = 0; t < n; t++) seq.push(get(t) ? 1 : 0);
        run = 1;
        for (t = 1; t <= n; t++) {
          if (t < n && seq[t] === seq[t - 1]) run++;
          else { if (run >= 5) score += 3 + (run - 5); run = 1; }
        }
        for (t = 0; t + 11 <= n; t++) {
          var a = true, c = true;
          for (var q = 0; q < 11; q++) { if (seq[t + q] !== P1[q]) a = false; if (seq[t + q] !== P2[q]) c = false; }
          if (a || c) score += 40;
        }
      }
      for (y = 0; y < n; y++) line(function (t) { return m[y][t]; });
      for (x = 0; x < n; x++) line(function (t) { return m[t][x]; });
      for (y = 0; y < n - 1; y++) for (x = 0; x < n - 1; x++)
        if (m[y][x] === m[y][x + 1] && m[y][x] === m[y + 1][x] && m[y][x] === m[y + 1][x + 1]) score += 3;
      for (y = 0; y < n; y++) for (x = 0; x < n; x++) if (m[y][x]) dark++;
      var tot = n * n;
      score += (Math.ceil(Math.abs(dark * 20 - tot * 10) / tot) - 1) * 10;
      return score;
    }

    var best = 0, bestScore = Infinity, mask;
    for (mask = 0; mask < 8; mask++) {
      applyMask(mask); drawFormat(mask);
      var sc = penalty();
      if (sc < bestScore) { bestScore = sc; best = mask; }
      applyMask(mask);                      // undo
    }
    applyMask(best); drawFormat(best);
    return m;
  }

  // ---- Drawing ----------------------------------------------------------
  function toCanvas(text, px, opts) {
    opts = opts || {};
    var q = encode(text), n = q.length, margin = opts.margin == null ? 4 : opts.margin;
    var scale = Math.max(2, Math.floor(px / (n + 2 * margin))), size = (n + 2 * margin) * scale;
    var c = document.createElement('canvas');
    c.width = c.height = size;
    c.style.width = c.style.height = size + 'px';
    c.style.imageRendering = 'pixelated';
    var g = c.getContext('2d');
    g.fillStyle = opts.light || '#ffffff'; g.fillRect(0, 0, size, size);
    g.fillStyle = opts.dark || '#14213D';
    for (var y = 0; y < n; y++) for (var x = 0; x < n; x++)
      if (q[y][x]) g.fillRect((x + margin) * scale, (y + margin) * scale, scale, scale);
    return c;
  }

  // Fill every <div data-qr="CODE"> under root with its QR canvas.
  function mount(root, px) {
    (root || document).querySelectorAll('[data-qr]').forEach(function (el) {
      if (el.getAttribute('data-qr-done')) return;
      var text = el.getAttribute('data-qr');
      try {
        var c = toCanvas(text, px || 176);
        c.setAttribute('role', 'img');
        c.setAttribute('aria-label', 'QR code for pass ' + text);
        el.appendChild(c);
        el.setAttribute('data-qr-done', '1');
      } catch (e) { el.textContent = text; }
    });
  }

  global.TagLineQR = { encode: encode, toCanvas: toCanvas, mount: mount };
})(window);
