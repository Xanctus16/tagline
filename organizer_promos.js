/* Organizer: promo codes for one event. Uses list / create / switch-on-off functions.
   Codes are checked at checkout by check_promo_code; using one is recorded when the payment succeeds. */
(function () {
  const $ = (id) => document.getElementById(id);
  let eventId = null;

  function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  }
  function say(text, bad) {
    const el = $('promoMsg');
    el.textContent = text || '';
    el.style.color = bad ? '#b3261e' : '';
  }
  function offer(p) {
    return p.kind === 'percent' ? `${p.amount}% off` : `₦${Number(p.amount).toLocaleString('en-NG')} off`;
  }

  async function loadEvents() {
    const { data: authData } = await supabaseClient.auth.getUser();
    const uid = authData?.user?.id;
    if (!uid) return false;
    const { data } = await supabaseClient
      .from('events')
      .select('id, name, title, date, ticket_price_ngn, tiers')
      .or(`submitted_by.eq.${uid},organizer_id.eq.${uid}`)
      .order('created_at', { ascending: false });
    const paid = (data || []).filter(ev => Number(ev.ticket_price_ngn) > 0 || (Array.isArray(ev.tiers) && ev.tiers.some(t => Number(t.price) > 0)));
    if (!paid.length) {
      $('promoEvent').innerHTML = '<option value="">No paid events yet</option>';
      return true;
    }
    $('promoEvent').innerHTML = paid.map(ev =>
      `<option value="${esc(ev.id)}">${esc(ev.name || ev.title || 'Event')}${ev.date ? ' · ' + esc(ev.date) : ''}</option>`).join('');
    return true;
  }

  async function loadList() {
    eventId = $('promoEvent').value || null;
    const list = $('promoList');
    if (!eventId) { list.innerHTML = ''; return; }
    const { data, error } = await supabaseClient.rpc('list_promo_codes', { p_event_id: eventId });
    if (error) { list.innerHTML = `<p class="scanner-sub">Could not load codes: ${esc(error.message)}</p>`; return; }
    if (!data || !data.length) { list.innerHTML = '<p class="scanner-sub">No codes for this event yet.</p>'; return; }
    list.innerHTML = data.map(p => {
      const cap = p.max_uses ? `${p.used_count} of ${p.max_uses} used` : `${p.used_count} used`;
      const ends = p.ends_at ? ` · ends ${new Date(p.ends_at).toLocaleDateString('en-NG', { day: 'numeric', month: 'short', timeZone: 'Africa/Lagos' })}` : '';
      return `<div class="scanner-row-item">
        <div class="scanner-who"><b>${esc(p.code)}</b><span>${esc(offer(p))} · ${esc(cap)}${esc(ends)} · ${p.active ? 'Active' : 'Paused'}</span></div>
        <div class="scanner-actions">
          <button type="button" class="scanner-remove" data-id="${esc(p.id)}" data-active="${p.active ? 'false' : 'true'}">${p.active ? 'Pause' : 'Turn on'}</button>
        </div>
      </div>`;
    }).join('');
    list.querySelectorAll('button[data-id]').forEach(btn => {
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        const { data: result, error: err } = await supabaseClient.rpc('set_promo_code_active', { p_promo_id: btn.dataset.id, p_active: btn.dataset.active === 'true' });
        if (err || (result && result !== 'ok')) say(err ? err.message : 'That could not be changed.', true);
        else say('Updated.');
        loadList();
      });
    });
  }

  function wire() {
    $('promoEvent').addEventListener('change', () => { say(''); loadList(); });
    $('promoForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!eventId) { say('Choose an event first.', true); return; }
      const kind = $('promoKind').value;
      const amount = parseInt($('promoAmount').value, 10);
      const maxRaw = $('promoMax').value;
      const endsRaw = $('promoEnds').value;
      if (kind === 'percent' && (amount < 1 || amount > 100)) { say('A percentage must be between 1 and 100.', true); return; }
      const { error } = await supabaseClient.rpc('create_promo_code', {
        p_event_id: eventId,
        p_code: $('promoCode').value,
        p_kind: kind,
        p_amount: amount,
        p_max_uses: maxRaw ? parseInt(maxRaw, 10) : null,
        p_ends_at: endsRaw ? new Date(endsRaw + 'T23:59:59+01:00').toISOString() : null,
      });
      if (error) { say(error.message, true); return; }
      $('promoForm').reset();
      say('Code saved.');
      loadList();
    });
  }

  async function init() {
    const ok = await loadEvents();
    if (!ok) return;
    $('promoCard').hidden = false;
    wire();
    loadList();
  }

  init();
})();
