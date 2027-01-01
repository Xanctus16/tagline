/* Scan page: the event is chosen automatically (today's, else the next one), then people are checked in with the camera or the code box.
   Organizers and approved scanners see the same screen. Everything goes through the
   scan_* database functions, which check permission on the server. */
(function () {
  const $ = (id) => document.getElementById(id);
  const state = { active: null, timer: null, events: [], picked: false };

  function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  }

  function showOnly(id) {
    ['scanEmpty', 'scanView'].forEach(s => { const el = $(s); if (el) el.hidden = s !== id; });
  }

  function timeLabel(iso) {
    try { return new Date(iso).toLocaleTimeString('en-NG', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Lagos' }); }
    catch (e) { return ''; }
  }

  async function requireSignIn() {
    const { data } = await supabaseClient.auth.getUser();
    if (!data || !data.user) {
      sessionStorage.setItem('cv_flash_toast', JSON.stringify({ tag: 'SIGN IN', msg: 'Sign in to scan tickets.', icon: '🔐' }));
      window.location.href = 'login.html';
      return false;
    }
    return true;
  }

  // Opens the event to scan: today's, else the next upcoming one. Runs again every few minutes.
  async function loadEvents() {
    if (!navigator.onLine) return;   // keep the event already open; offline scans use the saved list
    if (!(await requireSignIn())) return;
    await supabaseClient.rpc('claim_scanner_invites');
    const { data, error } = await supabaseClient.rpc('my_scan_events');
    if (error) {
      showOnly('scanEmpty');
      $('scanEmpty').querySelector('.scan-sub').textContent = `Could not load events: ${error.message}`;
      return;
    }
    const list = (data || []).filter(e => e && e.id && !(typeof isEventPast === 'function' && isEventPast(e.date)));
    state.events = list;
    fillPicker();
    // Keep the event the person chose, while it is still on their list.
    if (state.picked && state.active && list.some(e => e.id === state.active.id)) return;
    const ev = window.chooseScanEvent ? window.chooseScanEvent(data || []) : null;
    if (!ev) {
      state.active = null;
      state.picked = false;
      clearInterval(state.timer);
      showOnly('scanEmpty');
      return;
    }
    if (state.active && state.active.id === ev.id) return;
    await openEvent(ev.id, ev.name || 'Event');
  }

  // The event picker at the bottom of the scan page. Shown only when the person has more than one event.
  function fillPicker() {
    const wrap = $('scanPickWrap');
    const sel = $('scanEventPick');
    if (!wrap || !sel) return;
    wrap.hidden = state.events.length < 2;
    sel.textContent = '';
    state.events.forEach(e => {
      const opt = document.createElement('option');
      opt.value = e.id;
      opt.textContent = (e.name || 'Event') + (e.date ? ' · ' + e.date : '');
      sel.appendChild(opt);
    });
    if (state.active) sel.value = state.active.id;
  }

  function wirePicker() {
    const sel = $('scanEventPick');
    if (!sel) return;
    sel.addEventListener('change', async () => {
      const ev = state.events.find(e => e.id === sel.value);
      if (!ev) return;
      state.picked = true;
      await openEvent(ev.id, ev.name || 'Event');
    });
  }
  wirePicker();

  function renderGraph(timeline, total) {
    const el = $('scanGraph');
    if (!timeline || !timeline.length) {
      el.innerHTML = '<p class="scan-sub">No check-ins yet. The line appears after the first scan.</p>';
      return;
    }
    let running = 0;
    const pts = timeline.map(p => ({ at: p.at, n: (running += Number(p.count) || 0) }));
    const W = 340, H = 150, padL = 30, padB = 22;
    const max = Math.max(total, running, 1);
    const x = (i) => padL + (pts.length === 1 ? (W - padL - 10) / 2 : i * ((W - padL - 10) / (pts.length - 1)));
    const y = (v) => (H - padB) - (v / max) * (H - padB - 10);
    const poly = pts.map((p, i) => `${x(i).toFixed(1)},${y(p.n).toFixed(1)}`).join(' ');
    const dots = pts.map((p, i) => `<circle cx="${x(i).toFixed(1)}" cy="${y(p.n).toFixed(1)}" r="3.5" fill="var(--accent)"></circle>`).join('');
    const labels = pts.map((p, i) => `<text x="${x(i).toFixed(1)}" y="${H - 6}" text-anchor="middle" font-size="10" fill="var(--muted)">${esc(timeLabel(p.at))}</text>`).join('');
    el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Checked in over time: ${running} so far">
      <line x1="${padL}" y1="${H - padB}" x2="${W - 6}" y2="${H - padB}" stroke="var(--line)"></line>
      <polyline points="${poly}" fill="none" stroke="var(--accent)" stroke-width="3" stroke-linejoin="round"></polyline>
      ${dots}${labels}</svg>`;
  }

  function renderStats(s) {
    $('statTotal').textContent = s.total ?? 0;
    $('statIn').textContent = s.checked_in ?? 0;
    $('statOut').textContent = s.not_checked_in ?? 0;
    renderGraph(s.timeline || [], s.total || 0);
    const tiers = s.tiers || [];
    $('scanTiers').innerHTML = tiers.map(t => `
      <div class="scan-tier">
        <span class="scan-tier-name">${esc(t.name)}</span>
        <span class="scan-tier-count"><b class="scan-tier-in">${t.checked_in}</b><span class="scan-tier-of">of ${t.total}</span></span>
        <span class="scan-tier-sub">checked in · ${t.total - t.checked_in} left</span>
      </div>`).join('') || '<p class="scan-sub">No tickets yet.</p>';
  }

  async function refreshStats() {
    if (!state.active) return;
    const { data, error } = await supabaseClient.rpc('scan_event_stats', { p_event_id: state.active.id });
    if (error) { console.error('Stats failed', error); return; }
    renderStats(data || {});
  }

  async function openEvent(id, name) {
    state.active = { id, name };
    $('scanEventName').textContent = name;
    showOnly('scanView');
    $('verifyResult').style.display = 'none';
    // Offline scans use the same event as this page, so remember it on the device.
    if (typeof writeChosenOffline === 'function') writeChosenOffline(id);
    if (typeof renderOfflineCard === 'function') renderOfflineCard();
    await refreshStats();
    clearInterval(state.timer);
    state.timer = setInterval(refreshStats, 20 * 1000);
  }

  const MESSAGES = {
    ok: ['valid', '✅ VALID — CHECKED IN', 'Pass redeemed successfully.'],
    already_used: ['used', '🛑 ALREADY CHECKED IN', 'This pass was already scanned. Do not admit again.'],
    not_valid: ['warn', '⚠️ NOT VALID FOR ENTRY', 'This pass is not paid or confirmed. Do not admit this person.'],
    not_found: ['warn', '⚠️ NOT FOUND', 'No pass with this code. Check the code and try again.'],
    forbidden: ['warn', '⚠️ NOT ALLOWED', 'This account cannot check in passes for this event.'],
  };

  async function checkInCode(code, resultBox) {
    if (!state.active) return;
    resultBox.style.display = 'block';
    resultBox.innerHTML = '<p class="result-loading">Checking the pass…</p>';
    const { data, error } = await supabaseClient.rpc('scan_check_in', { p_ticket_id: code });
    if (error) {
      resultBox.innerHTML = `<h2 class="result-status warn">⚠️ CHECK-IN NOT SAVED</h2><p class="result-msg">${esc(error.message)}<br>Do not admit this person until it is resolved.</p>`;
      return;
    }
    const [kind, title, msg] = MESSAGES[data] || MESSAGES.not_found;
    const cls = kind === 'valid' ? 'valid' : kind === 'used' ? 'used' : 'warn';
    resultBox.innerHTML = `<h2 class="result-status ${cls}">${title}</h2><p class="result-msg"><strong>Pass:</strong> ${esc(code)}<br>${msg}</p>`;
    if (data === 'ok') refreshStats();
  }

  window.TLScan = {
    get active() { return state.active; },
    checkInCode,
  };

  loadEvents();
  setInterval(() => { if (navigator.onLine) loadEvents(); }, 5 * 60 * 1000);
})();
