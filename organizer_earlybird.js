/* Organizer: early bird price for one event. Reads early_bird_status, saves with set_early_bird.
   Checkout applies the price on the server (paystack-initialize). */
(function () {
  const $ = (id) => document.getElementById(id);
  let events = [];

  function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  }
  function say(text, bad) {
    $('ebMsg').textContent = text || '';
    $('ebMsg').style.color = bad ? '#b3261e' : '';
  }
  const paidTiers = (ev) => (Array.isArray(ev?.tiers) ? ev.tiers : []).filter(t => Number(t.price) > 0 && !t.table_size);
  const current = () => events.find(ev => String(ev.id) === $('ebEvent').value);
  const lagosDate = (iso) => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'Africa/Lagos' });

  async function show() {
    const ev = current();
    $('ebForm').reset();
    $('ebOff').hidden = true;
    $('ebStatus').textContent = '';
    if (!ev) return;
    $('ebTier').innerHTML = paidTiers(ev).map(t =>
      `<option value="${esc(t.name)}">${esc(t.name)} · ₦${Number(t.price).toLocaleString('en-NG')}</option>`).join('');
    const { data, error } = await supabaseClient.rpc('early_bird_status');
    if (error) { $('ebStatus').textContent = 'Could not load early bird: ' + error.message; return; }
    if (current() !== ev) return; // the organizer picked another event meanwhile
    const eb = (data || []).find(r => String(r.ev_id) === String(ev.id));
    if (!eb) { $('ebStatus').textContent = 'No early bird on this event.'; return; }
    $('ebTier').value = eb.tier;
    $('ebPrice').value = eb.price;
    $('ebEnds').value = eb.ends_at ? lagosDate(eb.ends_at) : '';
    $('ebMax').value = eb.max_passes ?? '';
    $('ebOff').hidden = false;
    const sold = eb.max_passes ? `${eb.used} of ${eb.max_passes} taken` : `${eb.used} taken`;
    $('ebStatus').textContent = `${eb.open ? 'Running' : 'Ended'} · ${sold}${eb.ends_at ? ' · ends ' + lagosDate(eb.ends_at) : ''}`;
  }

  async function save(args, done) {
    const ev = current();
    if (!ev) return;
    const { error } = await supabaseClient.rpc('set_early_bird', { p_event_id: ev.id, ...args });
    if (error) { say(error.message, true); return; }
    say(done);
    show();
  }

  async function init() {
    const { data: authData } = await supabaseClient.auth.getUser();
    const uid = authData?.user?.id;
    if (!uid) return;
    const { data } = await supabaseClient
      .from('events')
      .select('id, name, title, date, tiers')
      .or(`submitted_by.eq.${uid},organizer_id.eq.${uid}`)
      .order('created_at', { ascending: false });
    events = (data || []).filter(ev => paidTiers(ev).length);
    $('ebEvent').innerHTML = events.length
      ? events.map(ev => `<option value="${esc(ev.id)}">${esc(ev.name || ev.title || 'Event')}${ev.date ? ' · ' + esc(ev.date) : ''}</option>`).join('')
      : '<option value="">No paid events yet</option>';
    $('earlyBirdCard').hidden = false;
    $('ebEvent').addEventListener('change', () => { say(''); show(); });
    $('ebForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const ends = $('ebEnds').value;
      const max = $('ebMax').value;
      if (!ends && !max) { say('Set an end date, a number of passes, or both.', true); return; }
      save({
        p_tier_name: $('ebTier').value,
        p_price: parseInt($('ebPrice').value, 10),
        p_ends_at: ends ? new Date(ends + 'T23:59:59+01:00').toISOString() : null,
        p_max_passes: max ? parseInt(max, 10) : null
      }, 'Early bird saved.');
    });
    $('ebOff').addEventListener('click', () =>
      save({ p_tier_name: '', p_price: null, p_ends_at: null, p_max_passes: null }, 'Early bird turned off.'));
    show();
  }

  init();
})();
