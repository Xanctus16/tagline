// Admin money page: totals across all events, failed transfers and negative balances.
// The numbers come from admin_money_overview, which checks is_admin on the server.
const SUPABASE_URL = 'https://ylbqwgigsvdrglgjcpyu.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InlsYnF3Z2lnc3ZkcmdsZ2pjcHl1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTI2NDQ1OTUsImV4cCI6MjEwODIyMDU5NX0.VjhL9UjElDZTdyjM3tX7qnk-8U_Qgrehq6yxkeVLELw';
const supabaseClient = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

const $ = (id) => document.getElementById(id);
const naira = (n) => '₦' + (Math.round(Number(n) || 0)).toLocaleString('en-NG');
const shortDate = (iso) => iso ? new Date(iso).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' }) : '';

function listItem(primary, secondary) {
  const li = document.createElement('li');
  li.className = 'po-row';
  const left = document.createElement('div');
  const b = document.createElement('b');
  b.textContent = primary;
  const small = document.createElement('small');
  small.textContent = secondary;
  left.append(b, small);
  li.append(left);
  return li;
}

function renderFailed(rows) {
  const list = $('mnFailed');
  list.innerHTML = '';
  $('mnFailedCount').textContent = rows.length ? `(${rows.length})` : '';
  if (!rows.length) {
    const li = document.createElement('li');
    li.className = 'po-hint';
    li.textContent = 'No failed transfers.';
    list.appendChild(li);
    return;
  }
  rows.forEach((r) => list.appendChild(listItem(
    `${naira(r.amount)} · ${r.account_name || 'Unknown account'}`,
    `${shortDate(r.created_at)} · ${r.failure_reason || 'No reason given'}`
  )));
}

function renderNegative(rows) {
  const list = $('mnNeg');
  list.innerHTML = '';
  $('mnNegCount').textContent = rows.length ? `(${rows.length})` : '';
  if (!rows.length) {
    const li = document.createElement('li');
    li.className = 'po-hint';
    li.textContent = 'No organizers with a negative balance.';
    list.appendChild(li);
    return;
  }
  rows.forEach((r) => list.appendChild(listItem(
    `${r.nickname || r.account_name || 'Organizer'} · ${naira(r.balance)}`,
    'Balance below zero after refunds'
  )));
}

async function load() {
  const { data: sessionData } = await supabaseClient.auth.getSession();
  if (!sessionData?.session) {
    $('mnMsg').textContent = 'Sign in as an admin to see this page.';
    return;
  }
  const { data, error } = await supabaseClient.rpc('admin_money_overview');
  if (error || !data) {
    $('mnMsg').textContent = error && error.message.includes('Admins only')
      ? 'This page is for Tag Line admins only.'
      : 'Could not load the money figures. Try again.';
    return;
  }
  $('mnMsg').hidden = true;
  $('mnMain').hidden = false;
  $('mnSales').textContent = naira(data.gross_sales);
  $('mnFee').textContent = naira(data.tag_fee_3pct);
  $('mnRefundIncome').textContent = naira(data.refund_income_5pct);
  $('mnSent').textContent = naira(data.payouts_sent);
  $('mnProcessing').textContent = naira(data.payouts_processing);
  $('mnReserve').textContent = naira(data.reserve_held);
  renderFailed(data.failed_list || []);
  renderNegative(data.negative_list || []);
}

load();
