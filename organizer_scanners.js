/* Organizer: invite scanners to an event, approve those who accepted, remove access.
   Uses the invite / approve / revoke / list functions. Approved scanners get the scan page. */
(function () {
  const $ = (id) => document.getElementById(id);
  const STATUS = {
    invited: 'Invite sent · waiting for them to sign in',
    accepted: 'Accepted · waiting for your approval',
    approved: 'Approved · can scan',
    revoked: 'Access removed',
  };
  let eventId = null;

  function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  }

  function say(text, bad) {
    const el = $('scannerMsg');
    el.textContent = text || '';
    el.style.color = bad ? '#b3261e' : '';
  }

  async function loadEvents() {
    const { data: authData } = await supabaseClient.auth.getUser();
    const uid = authData?.user?.id;
    if (!uid) return false;
    const { data, error } = await supabaseClient
      .from('events')
      .select('id, name, title, date')
      .or(`submitted_by.eq.${uid},organizer_id.eq.${uid}`)
      .order('created_at', { ascending: false });
    if (error || !data || !data.length) {
      $('scannerEvent').innerHTML = '<option value="">No events yet</option>';
      return true;
    }
    $('scannerEvent').innerHTML = data.map(ev =>
      `<option value="${esc(ev.id)}">${esc(ev.name || ev.title || 'Event')}${ev.date ? ' · ' + esc(ev.date) : ''}</option>`).join('');
    return true;
  }

  async function loadList() {
    eventId = $('scannerEvent').value || null;
    const list = $('scannerList');
    if (!eventId) { list.innerHTML = ''; return; }
    const { data, error } = await supabaseClient.rpc('list_event_scanners', { p_event_id: eventId });
    if (error) { list.innerHTML = `<p class="scanner-sub">Could not load scanners: ${esc(error.message)}</p>`; return; }
    if (!data || !data.length) { list.innerHTML = '<p class="scanner-sub">No scanners yet.</p>'; return; }
    list.innerHTML = data.map(r => {
      const canApprove = r.status === 'accepted';
      const canRemove = r.status !== 'revoked';
      const who = r.nickname ? `${esc(r.email)} · “${esc(r.nickname)}”` : esc(r.email);
      return `<div class="scanner-row-item">
        <div class="scanner-who"><b>${who}</b><span>${esc(STATUS[r.status] || r.status)}</span></div>
        <div class="scanner-actions">
          ${canApprove ? `<button type="button" class="payout-btn" data-act="approve" data-id="${esc(r.id)}">Approve</button>` : ''}
          ${canRemove ? `<button type="button" class="scanner-remove" data-act="revoke" data-id="${esc(r.id)}">Remove</button>` : ''}
        </div>
      </div>`;
    }).join('');
    list.querySelectorAll('button[data-act]').forEach(btn => {
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        const fn = btn.dataset.act === 'approve' ? 'approve_event_scanner' : 'revoke_event_scanner';
        const { data: result, error: err } = await supabaseClient.rpc(fn, { p_scanner_id: btn.dataset.id });
        if (err || (result && result !== 'ok')) say(err ? err.message : 'That could not be done. Refresh and try again.', true);
        else say(btn.dataset.act === 'approve' ? 'Approved.' : 'Access removed.');
        loadList();
      });
    });
  }

  function wire() {
    $('scannerEvent').addEventListener('change', () => { say(''); loadList(); });
    $('scannerInviteForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const email = $('scannerEmail').value.trim();
      if (!eventId) { say('Choose an event first.', true); return; }
      const { error } = await supabaseClient.rpc('invite_event_scanner', { p_event_id: eventId, p_email: email });
      if (error) { say(error.message, true); return; }
      $('scannerEmail').value = '';
      say('Invite sent to ' + email + '. They sign in with that email, then you approve them.');
      loadList();
    });
  }

  async function init() {
    const ok = await loadEvents();
    if (!ok) return;
    $('scannerCard').hidden = false;
    wire();
    loadList();
  }

  init();
})();
