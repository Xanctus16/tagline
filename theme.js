/* Tag Line theme picker: presets, remembered choice, and the "Make it yours" sheet.
   Loads in <head> so the saved theme applies before the page paints. */
(function () {
  var KEY = "tl_theme";
  var PRESETS = [
    {
      "id": "tagline",
      "name": "Tag Line",
      "group": "Tag Line",
      "vars": {
        "bg": "#151210",
        "panel": "#1f1b19",
        "panel2": "#2a2420",
        "text": "#f5f0eb",
        "muted": "#a8a29e",
        "line": "#3a322d",
        "accent": "#f26a21",
        "accent-text": "#ff8a4c",
        "green": "#7bd9a5",
        "glow": "#3a1c0c",
        "accent2": "#ff8a4c"
      }
    },
    {
      "id": "daylight",
      "name": "Daylight",
      "group": "Basics",
      "vars": {
        "bg": "#f5f1ea",
        "panel": "#fffdf9",
        "panel2": "#f0ebe2",
        "text": "#1b1d2a",
        "muted": "#5a6078",
        "line": "#dfd7ca",
        "accent": "#e8590c",
        "accent-text": "#b8430a",
        "green": "#117a55",
        "glow": "#fbe3d0",
        "accent2": "#b8430a"
      }
    },
    {
      "id": "nightfall",
      "name": "Nightfall",
      "group": "Basics",
      "vars": {
        "bg": "#0c1020",
        "panel": "#151b30",
        "panel2": "#1c2440",
        "text": "#f4f6ff",
        "muted": "#aeb8d4",
        "line": "#2b3454",
        "accent": "#ff7b36",
        "accent-text": "#ff7b36",
        "green": "#61d6a4",
        "glow": "#25204d",
        "accent2": "#ff7b36"
      }
    },
    {
      "id": "onyx-gold",
      "name": "Onyx Gold",
      "group": "Club & lounge",
      "vars": {
        "bg": "#0b0b0c",
        "panel": "#161618",
        "panel2": "#202024",
        "text": "#f7f3e8",
        "muted": "#b8b1a0",
        "line": "#34333a",
        "accent": "#d4a84b",
        "accent-text": "#d4a84b",
        "green": "#61d6a4",
        "glow": "#1f1a0e",
        "accent2": "#d4a84b"
      }
    },
    {
      "id": "velvet-wine",
      "name": "Velvet Wine",
      "group": "Club & lounge",
      "vars": {
        "bg": "#160a12",
        "panel": "#22111b",
        "panel2": "#2e1823",
        "text": "#fbeef4",
        "muted": "#cdb0bf",
        "line": "#4a2a3a",
        "accent": "#e0557f",
        "accent-text": "#ff8fb1",
        "green": "#61d6a4",
        "glow": "#2a0f20",
        "accent2": "#ff8fb1"
      }
    },
    {
      "id": "midnight-neon",
      "name": "Midnight Neon",
      "group": "Club & lounge",
      "vars": {
        "bg": "#0a0d1c",
        "panel": "#121830",
        "panel2": "#1a2242",
        "text": "#eef2ff",
        "muted": "#a9b3d9",
        "line": "#2a3560",
        "accent": "#3f7fd9",
        "accent-text": "#8fbcf2",
        "green": "#61d6a4",
        "glow": "#14204a",
        "accent2": "#7fb4ff"
      }
    },
    {
      "id": "aurora",
      "name": "Aurora",
      "group": "Mood",
      "vars": {
        "bg": "#061a1b",
        "panel": "#0d2a2b",
        "panel2": "#143a3b",
        "text": "#ecfffb",
        "muted": "#a3d4cc",
        "line": "#1f4a4b",
        "accent": "#2dd4b0",
        "accent-text": "#5ee6c6",
        "green": "#61d6a4",
        "glow": "#0c3a37",
        "accent2": "#5ee6c6"
      }
    },
    {
      "id": "vaporwave",
      "name": "Vaporwave",
      "group": "Mood",
      "vars": {
        "bg": "#130b22",
        "panel": "#1e1433",
        "panel2": "#281c45",
        "text": "#fbeaff",
        "muted": "#c7aadf",
        "line": "#3a2a5c",
        "accent": "#c98bd6",
        "accent-text": "#d8a6e6",
        "green": "#61d6a4",
        "glow": "#2a1442",
        "accent2": "#f59ad9"
      }
    },
    {
      "id": "festive",
      "name": "Festive",
      "group": "Mood",
      "vars": {
        "bg": "#1a0f0a",
        "panel": "#26170f",
        "panel2": "#33201a",
        "text": "#fff4e6",
        "muted": "#e3c3a8",
        "line": "#4a2e22",
        "accent": "#f5a623",
        "accent-text": "#ffb94d",
        "green": "#61d6a4",
        "glow": "#2e1a0c",
        "accent2": "#ffb94d"
      }
    },
    {
      "id": "naija-pride",
      "name": "Naija Pride",
      "group": "Mood",
      "vars": {
        "bg": "#04150c",
        "panel": "#0b2216",
        "panel2": "#123020",
        "text": "#effff5",
        "muted": "#a9d6bc",
        "line": "#1e4a31",
        "accent": "#f5c242",
        "accent-text": "#ffd166",
        "green": "#1fa463",
        "glow": "#0b3a20",
        "accent2": "#ffd166"
      }
    }
  ];
  var CHOICES = [{ id: "auto", name: "Auto", group: "Basics", note: "Follows your device" }].concat(PRESETS);
  var DEFAULT = "tagline";
  var root = document.documentElement;
  var lightQuery = window.matchMedia ? window.matchMedia("(prefers-color-scheme: light)") : null;

  function readChoice() {
    try { var v = localStorage.getItem(KEY); if (v === "auto" || PRESETS.some(function (p) { return p.id === v; })) return v; } catch (e) {}
    return DEFAULT;
  }
  function saveChoice(id) {
    try { localStorage.setItem(KEY, id); } catch (e) {}
  }
  function presetFor(choice) {
    if (choice === "auto") return lightQuery && lightQuery.matches ? "daylight" : "nightfall";
    return choice;
  }
  // Dark text on light accents, white text on dark accents (WCAG luminance).
  function onAccent(hex) {
    var m = /^#?([0-9a-f]{6})$/i.exec(hex || "");
    if (!m) return "#14121a";
    var n = parseInt(m[1], 16), c = [n >> 16, (n >> 8) & 255, n & 255].map(function (v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
    var L = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    var dark = 0.0060;
    return (L + 0.05) / (dark + 0.05) > 1.05 / (L + 0.05) ? "#14121a" : "#ffffff";
  }
  function apply(choice) {
    var id = presetFor(choice);
    var preset = PRESETS.filter(function (p) { return p.id === id; })[0] || PRESETS[1];
    Object.keys(preset.vars).forEach(function (k) { root.style.setProperty("--" + k, preset.vars[k]); });
    root.style.setProperty("--on-accent", onAccent(preset.vars.accent));
    root.setAttribute("data-theme", preset.id);
    root.setAttribute("data-theme-choice", choice);
    var meta = document.querySelector("meta[name=\"theme-color\"]");
    if (meta) meta.setAttribute("content", preset.vars.bg);
  }

  var current = readChoice();
  apply(current);

  // The new look grows outward from a point on screen (the button that was pressed), like the light/dark switch.
  // Falls back to an instant change when the browser has no view transitions or the viewer asks for reduced motion.
  function reveal(x, y, change) {
    var reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!document.startViewTransition || reduce) { change(); return; }
    var radius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
    var t = document.startViewTransition(change);
    t.ready.then(function () {
      root.animate(
        { clipPath: ["circle(0px at " + x + "px " + y + "px)", "circle(" + radius + "px at " + x + "px " + y + "px)"] },
        { duration: 500, easing: "ease-in-out", pseudoElement: "::view-transition-new(root)" }
      );
    }).catch(function () {});
  }

  // Lets the top bar's dark/light button switch the theme without reloading the page.
  window.TLTheme = {
    isLight: function () { return root.getAttribute("data-theme") === "daylight"; },
    setDark: function (dark) { current = dark ? "nightfall" : "daylight"; saveChoice(current); apply(current); markPressed(); },
    choose: function (id) { current = id; saveChoice(current); apply(current); markPressed(); },
    reveal: reveal
  };
  if (lightQuery && lightQuery.addEventListener) {
    lightQuery.addEventListener("change", function () { if (current === "auto") apply("auto"); });
  }

  var ICON = "<svg viewBox=\"0 0 24 24\" width=\"22\" height=\"22\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M12 3a9 9 0 0 0 0 18c1.2 0 1.8-.9 1.8-1.8 0-1.2-1-1.6-1-2.8 0-1 .8-1.8 1.8-1.8H17a4 4 0 0 0 4-4C21 6.6 17 3 12 3z\"/><circle cx=\"7.5\" cy=\"11\" r=\"1\"/><circle cx=\"10\" cy=\"7\" r=\"1\"/><circle cx=\"15\" cy=\"7.5\" r=\"1\"/></svg>";

  function swatch(p) {
    var v = p.vars || PRESETS[0].vars;
    if (p.id === "auto") { v = { bg: 'linear-gradient(135deg, #f6f3ee 50%, #0c1020 50%)', panel: '#8a8fa3', accent: '#ff7b36' }; }
    return "<span class=\"tl-swatch\" style=\"--sw-bg:" + v.bg + ";--sw-panel:" + v.panel + ";--sw-accent:" + v.accent + "\" aria-hidden=\"true\"><i></i><i></i><i></i></span>";
  }

  function buildSheet(fab, sheet, onPick) {
    var mainGroup = "Tag Line";
    function optionsFor(list) {
      return "<div class=\"tl-theme-grid\">" + list.map(function (c) {
        return "<button type=\"button\" class=\"tl-theme-opt\" data-choice=\"" + c.id + "\" aria-pressed=\"false\">" +
          swatch(c) + "<span class=\"tl-theme-name\">" + c.name + "</span></button>";
      }).join("") + "</div>";
    }
    var main = CHOICES.filter(function (c) { return c.group === mainGroup; });
    var others = CHOICES.filter(function (c) { return c.group !== mainGroup; });
    var groups = [];
    others.forEach(function (c) {
      var g = c.group || "Basics";
      if (groups.indexOf(g) < 0) groups.push(g);
    });
    var more = "";
    groups.forEach(function (g) {
      more += "<h3 class=\"tl-theme-group\">" + g + "</h3>" +
        optionsFor(others.filter(function (c) { return (c.group || "Basics") === g; }));
    });
    // Open the "More themes" list when the viewer's current look is in it, so the selection is visible.
    var openMore = others.some(function (c) { return c.id === current; });
    var html = "<h3 class=\"tl-theme-group\">" + mainGroup + "</h3>" + optionsFor(main) +
      "<details class=\"tl-theme-more\"" + (openMore ? " open" : "") + "><summary>More themes</summary>" + more + "</details>";
    sheet.querySelector(".tl-theme-body").innerHTML = html;
    sheet.querySelectorAll(".tl-theme-opt").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var r = btn.getBoundingClientRect();
        onPick(btn.getAttribute("data-choice"), r.left + r.width / 2, r.top + r.height / 2);
      });
    });
  }

  function markPressed() {
    document.querySelectorAll(".tl-theme-opt").forEach(function (b) {
      b.setAttribute("aria-pressed", b.getAttribute("data-choice") === current ? "true" : "false");
    });
  }

  function init() {
    var fab = document.createElement("button");
    fab.type = "button";
    fab.className = "tl-theme-fab";
    fab.setAttribute("aria-label", "Change theme");
    fab.setAttribute("aria-haspopup", "dialog");
    fab.setAttribute("aria-expanded", "false");
    fab.setAttribute("aria-controls", "tlThemeSheet");
    fab.innerHTML = ICON;

    var sheet = document.createElement("div");
    sheet.id = "tlThemeSheet";
    sheet.className = "tl-theme-sheet";
    sheet.hidden = true;
    sheet.innerHTML = "<div class=\"tl-theme-card\" role=\"dialog\" aria-modal=\"true\" aria-labelledby=\"tlThemeTitle\">" +
      "<div class=\"tl-theme-head\"><div><h2 id=\"tlThemeTitle\">Make it yours</h2>" +
      "<p>Pick a look. It applies instantly.</p></div>" +
      "<button type=\"button\" class=\"tl-theme-close\" aria-label=\"Close theme picker\">&times;</button></div>" +
      "<div class=\"tl-theme-body\"></div></div>";

    var shellBtn = document.getElementById("tlThemeBtn");
    if (shellBtn) { fab = shellBtn; } else { document.body.appendChild(fab); }
    document.body.appendChild(sheet);

    function open() {
      sheet.hidden = false;
      fab.setAttribute("aria-expanded", "true");
      sheet.querySelector(".tl-theme-close").focus();
    }
    function close() {
      sheet.hidden = true;
      fab.setAttribute("aria-expanded", "false");
      fab.focus();
    }
    // Choosing a look closes the picker at once, so the page is what the viewer sees while the new look grows out.
    function pick(choice, x, y) {
      close();
      reveal(x, y, function () { window.TLTheme.choose(choice); });
    }
    buildSheet(fab, sheet, pick);
    markPressed();
    fab.addEventListener("click", open);
    sheet.querySelector(".tl-theme-close").addEventListener("click", close);
    sheet.addEventListener("click", function (e) { if (e.target === sheet) close(); });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && !sheet.hidden) close();
    });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
