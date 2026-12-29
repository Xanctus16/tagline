const SUPABASE_URL = 'https://ylbqwgigsvdrglgjcpyu.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InlsYnF3Z2lnc3ZkcmdsZ2pjcHl1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTI2NDQ1OTUsImV4cCI6MjEwODIyMDU5NX0.VjhL9UjElDZTdyjM3tX7qnk-8U_Qgrehq6yxkeVLELw';
const supabaseClient = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { storage: window.sessionStorage } });

const TAG_LINE_FEE_REPORT = 0.03;
const PAID_REPORT_STATUSES = ['valid', 'used'];

(function () {
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const naira = n => '₦' + Number(n || 0).toLocaleString('en-NG');
  const lagos = { timeZone: 'Africa/Lagos' };

  function showState(msg) {
    $('reportState').textContent = msg;
    $('reportState').hidden = false;
    $('reportView').hidden = true;
  }

  function fmtTime(iso) {
    return new Date(iso).toLocaleTimeString('en-NG', { ...lagos, hour: 'numeric', minute: '2-digit' });
  }

  function renderChart(timeline) {
    const el = $('rsChart');
    if (!timeline || !timeline.length) {
      el.innerHTML = '<p class="report-muted">No check-ins were recorded for this event.</p>';
      return;
    }
    const counts = timeline.map(p => Number(p.count) || 0);
    const max = Math.max(1, ...counts);
    const W = 340, H = 160, padB = 24, padT = 8;
    const slot = W / counts.length;
    const barW = Math.max(3, slot * 0.7);
    const bars = counts.map((c, i) => {
      const h = (c / max) * (H - padB - padT);
      const x = i * slot + (slot - barW) / 2;
      const y = H - padB - h;
      return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${h.toFixed(1)}" rx="2" fill="var(--accent, #E8B04A)"><title>${esc(fmtTime(timeline[i].at))}: ${c} checked in</title></rect>`;
    }).join('');
    const first = fmtTime(timeline[0].at);
    const last = fmtTime(timeline[timeline.length - 1].at);
    el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Check-ins per 30 minutes">
      <line x1="0" x2="${W}" y1="${H - padB}" y2="${H - padB}" stroke="currentColor" stroke-opacity=".25"/>
      ${bars}
      <text x="0" y="${H - 6}" font-size="10" fill="currentColor" fill-opacity=".7">${esc(first)}</text>
      <text x="${W}" y="${H - 6}" font-size="10" text-anchor="end" fill="currentColor" fill-opacity=".7">${esc(last)}</text>
    </svg>`;
  }

  function renderTiers(tiers) {
    const el = $('rsTiers');
    if (!tiers || !tiers.length) {
      el.innerHTML = '<p class="report-muted">No tickets yet.</p>';
      return;
    }
    el.innerHTML = tiers.map(t => {
      const total = Number(t.total) || 0;
      const inCount = Number(t.checked_in) || 0;
      const pct = total ? Math.round((inCount / total) * 100) : 0;
      return `<div class="report-tier"><div><b>${esc(t.name)}</b><span>${inCount} of ${total} checked in</span></div>
        <div class="report-bar" aria-hidden="true"><i style="width:${pct}%"></i></div></div>`;
    }).join('');
  }

  async function load() {
    const id = new URLSearchParams(location.search).get('id');
    if (!id) return showState('No event selected. Open a report from your dashboard.');

    const [{ data: event, error: evErr }, { data: stats, error: statsErr }, { data: ratings }, { data: tickets }] = await Promise.all([
      supabaseClient.from('events').select('id, name, title, date, price').eq('id', id).maybeSingle(),
      supabaseClient.rpc('scan_event_stats', { p_event_id: id }),
      supabaseClient.rpc('event_rating_summary', { p_event_ids: [id] }),
      supabaseClient.from('tickets').select('price, status').eq('event_id', id)
    ]);

    if (statsErr || evErr || !event) {
      return showState('This report is only available to the organizer of this event.');
    }

    const eventName = event.name || event.title || 'Untitled event';
    document.title = `Tag Line — ${eventName} report`;
    $('reportName').textContent = eventName;
    $('reportDate').textContent = event.date
      ? new Date(event.date + 'T12:00:00').toLocaleDateString('en-NG', { ...lagos, weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
      : '';

    // Rating
    const r = (ratings || [])[0];
    const avg = r ? Number(r.average) || 0 : 0;
    const count = r ? Number(r.rating_count) || 0 : 0;
    $('rsRating').textContent = count ? `★ ${avg.toFixed(1)}` : 'No ratings';
    $('rsRatingNote').textContent = count ? `from ${count} ${count === 1 ? 'rating' : 'ratings'}` : '';

    // Attendance
    const total = Number(stats.total) || 0;
    const checked = Number(stats.checked_in) || 0;
    const pct = total ? Math.round((checked / total) * 100) : 0;
    $('rsAttendance').textContent = total ? `${pct}%` : '—';
    $('rsAttendanceNote').textContent = `${checked} of ${total} tickets`;

    // Peak check-in (busiest 30-minute bucket)
    const timeline = stats.timeline || [];
    const peak = timeline.reduce((best, p) => (Number(p.count) > Number(best?.count || 0) ? p : best), null);
    $('rsPeak').textContent = peak ? fmtTime(peak.at) : '—';
    $('rsPeakNote').textContent = peak ? `${Number(peak.count)} in that half hour` : 'No check-ins yet';

    // Money from paid tickets, same rule as the dashboard earnings
    const paid = (tickets || []).filter(t => PAID_REPORT_STATUSES.includes(t.status));
    const gross = paid.reduce((sum, t) => sum + (Number(t.price ?? event.price ?? 0) || 0), 0);
    const fee = Math.round(gross * TAG_LINE_FEE_REPORT);
    const net = gross - fee;
    $('rsNet').textContent = naira(net);
    $('rsNetNote').textContent = 'after 3% platform fee';
    $('rmGross').textContent = naira(gross);
    $('rmFee').textContent = naira(fee);
    $('rmNet').textContent = naira(net);

    renderChart(timeline);
    renderTiers(stats.tiers);

    $('reportState').hidden = true;
    $('reportView').hidden = false;
  }

  load().catch(() => showState('Could not load this report. Try again in a moment.'));
})();
