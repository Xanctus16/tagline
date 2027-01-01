/* Organizer: add volunteers to an event (username or email, plus the organizer password as the
   verification PIN, checked on the server by add-volunteer), and remove their access. Approved
   volunteers get the scan page for the events they are approved for. */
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
      const who = r.nickname ? `${esc(r.nickname)} · ${esc(r.email)}` : esc(r.email);
      return `<div class="scanner-row-item">
        <div class="scanner-who"><b>${who}</b><span>${esc(STATUS[r.status] || r.status)}</span></div>
        <div class="scanner-actions">
          ${canApprove ? `<button type="button" class="payout-btn" data-act="approve" data-id="${esc(r.id)}">Approve</button>` : ''}
          ${canRemove ? `<button type="button" class="scanner-remove" data-act="revoke" data-id="${esc(r.id)}">Cancel volunteer</button>` : ''}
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
      const who = $('scannerEmail').value.trim().replace(/^@/, '');
      const pin = $('scannerPin').value;
      if (!eventId) { say('Choose an event first.', true); return; }
      const submit = e.submitter || $('scannerInviteForm').querySelector('button[type="submit"]');
      if (submit) submit.disabled = true;
      try {
        const { data: sessionData } = await supabaseClient.auth.getSession();
        const token = sessionData?.session?.access_token || '';
        const resp = await fetch(`${SUPABASE_URL}/functions/v1/add-volunteer`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'apikey': SUPABASE_ANON_KEY, 'Authorization': `Bearer ${token}` },
          body: JSON.stringify({ event_id: eventId, volunteer: who, organizer_pin: pin }),
        });
        const result = await resp.json().catch(() => ({}));
        if (!resp.ok || !result.ok) { say(result.error || 'Could not approve this volunteer. Try again.', true); return; }
        $('scannerEmail').value = '';
        $('scannerPin').value = '';
        say(`${who} is approved. They can scan this event's tickets from their scan page.`);
        loadList();
      } catch (_err) {
        say('Could not reach the server. Check your connection and try again.', true);
      } finally {
        if (submit) submit.disabled = false;
      }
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
