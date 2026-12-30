/* Scan page: pick an event, then check people in with the camera, the code box or Find a ticket.
   Organizers and approved scanners see the same screen. Everything goes through the
   scan_* database functions, which check permission on the server. */
(function () {
  const $ = (id) => document.getElementById(id);
  const state = { active: null, timer: null };

  function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  }

  function showOnly(id) {
    ['scanPicker', 'scanView'].forEach(s => { const el = $(s); if (el) el.hidden = s !== id; });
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

  async function loadPicker() {
    showOnly('scanPicker');
    if (!(await requireSignIn())) return;
    const list = $('scanEventList');
    const empty = $('scanPickerEmpty');
    list.innerHTML = '<p class="scan-sub">Loading your events…</p>';
    await supabaseClient.rpc('claim_scanner_invites');
    const { data, error } = await supabaseClient.rpc('my_scan_events');
    if (error) {
      list.innerHTML = `<p class="scan-sub">Could not load events: ${esc(error.message)}</p>`;
      return;
    }
    if (!data || !data.length) {
      list.innerHTML = '';
      empty.hidden = false;
      return;
    }
    empty.hidden = true;
    list.innerHTML = data.map(ev => `
      <button type="button" class="scan-event-card" data-event-id="${esc(ev.id)}" data-event-name="${esc(ev.name || 'Event')}">
        <span class="scan-event-title">${esc(ev.name || 'Event')}</span>
        <span class="scan-event-meta">${esc(ev.date || '')} · ${ev.role === 'organizer' ? 'Organizer' : 'Scanner'}</span>
      </button>`).join('');
    list.querySelectorAll('.scan-event-card').forEach(btn => {
      btn.addEventListener('click', () => openEvent(btn.dataset.eventId, btn.dataset.eventName));
    });
  }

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
        <span><b class="scan-tier-in">${t.checked_in}</b> in</span>
        <span><b>${t.total - t.checked_in}</b> not yet</span>
        <span class="scan-tier-of">of ${t.total}</span>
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
    $('scanFind').value = '';
    $('scanFindResults').innerHTML = '';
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

  async function runFind(query) {
    const box = $('scanFindResults');
    if (!state.active) return;
    if (!query || query.trim().length < 2) { box.innerHTML = ''; return; }
    const { data, error } = await supabaseClient.rpc('scan_find_tickets', { p_event_id: state.active.id, p_query: query.trim() });
    if (error) { box.innerHTML = `<p class="scan-sub">Search failed: ${esc(error.message)}</p>`; return; }
    if (!data || !data.length) { box.innerHTML = '<p class="scan-sub">No matching passes.</p>'; return; }
    box.innerHTML = data.map(r => {
      const used = r.status === 'used';
      const nick = r.nickname ? ` · “${esc(r.nickname)}”` : '';
      return `<div class="scan-find-row">
        <div class="scan-find-who"><b>${esc(r.user_name || r.username || 'Attendee')}</b>${nick}
          <span class="scan-find-meta">${esc(r.id)} · ${esc(r.tier_name)}</span></div>
        ${used
          ? '<span class="scan-find-done">Checked in</span>'
          : `<button type="button" class="scan-find-btn" data-code="${esc(r.id)}">Check in</button>`}
      </div>`;
    }).join('');
    box.querySelectorAll('.scan-find-btn').forEach(btn => {
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        await checkInCode(btn.dataset.code, $('verifyResult'));
        runFind($('scanFind').value);
      });
    });
  }

  function wire() {
    $('scanChangeEvent').addEventListener('click', () => { clearInterval(state.timer); state.active = null; loadPicker(); });
    let t = null;
    $('scanFind').addEventListener('input', (e) => { clearTimeout(t); t = setTimeout(() => runFind(e.target.value), 300); });
  }

  window.TLScan = {
    get active() { return state.active; },
    checkInCode,
  };

  wire();
  loadPicker();
})();
