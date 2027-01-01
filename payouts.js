// Payouts page: an organizer sees what they can request, asks for it, and sees past requests.
// Admins also see pending requests and mark them paid after sending the money by hand.
const SUPABASE_URL = 'https://ylbqwgigsvdrglgjcpyu.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InlsYnF3Z2lnc3ZkcmdsZ2pjcHl1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTI2NDQ1OTUsImV4cCI6MjEwODIyMDU5NX0.VjhL9UjElDZTdyjM3tX7qnk-8U_Qgrehq6yxkeVLELw';
const supabaseClient = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

const $ = (id) => document.getElementById(id);
const naira = (n) => '₦' + (Math.round(Number(n) || 0)).toLocaleString('en-NG');
const shortDate = (iso) => iso ? new Date(iso).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' }) : '';

function friendlyError(error) {
  const msg = (error && error.message) || '';
  if (msg.includes('available balance')) return 'That is more than your available balance.';
  if (msg.includes('bank account')) return 'Add your bank account on the dashboard first.';
  if (msg.includes('above zero')) return 'Enter an amount above zero.';
  if (msg.includes('Sign in')) return 'Sign in to request a payout.';
  if (msg.includes('negative')) return 'Your balance is negative, so withdrawals are paused for now.';
  if (msg.includes('PIN')) return msg;
  return 'Something went wrong. Please try again.';
}

function historyRow(r) {
  const li = document.createElement('li');
  li.className = 'po-row';
  const left = document.createElement('div');
  const amount = document.createElement('b');
  amount.textContent = naira(r.amount);
  const when = document.createElement('small');
  when.textContent = 'Requested ' + shortDate(r.created_at) + (r.paid_at ? ' · Paid ' + shortDate(r.paid_at) : '');
  left.append(amount, when);
  const pill = document.createElement('span');
  const labels = { paid: 'Paid', processing: 'Processing', failed: 'Failed' };
  pill.className = 'po-pill ' + (r.status === 'paid' ? 'paid' : r.status === 'failed' ? 'failed' : 'pending');
  pill.textContent = labels[r.status] || 'Pending';
  li.append(left, pill);
  return li;
}

function pendingRow(r, onPaid) {
  const li = document.createElement('li');
  li.className = 'po-row';
  const left = document.createElement('div');
  const amount = document.createElement('b');
  amount.textContent = naira(r.amount);
  const to = document.createElement('small');
  to.textContent = [r.account_name, r.bank_name, r.account_number].filter(Boolean).join(' · ');
  left.append(amount, to);
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'po-mark';
  btn.textContent = 'Mark paid';
  btn.addEventListener('click', async () => {
    btn.disabled = true;
    const { data, error } = await supabaseClient.rpc('mark_payout_paid', { p_id: r.id });
    if (error || !data) { btn.disabled = false; btn.textContent = 'Try again'; return; }
    onPaid();
  });
  li.append(left, btn);
  return li;
}

async function loadAll() {
  const { data: sessionData } = await supabaseClient.auth.getSession();
  const uid = sessionData?.session?.user?.id;
  if (!uid) { $('poSignedOut').hidden = false; return; }
  $('poMain').hidden = false;

  const [balanceRes, requestsRes, bankRes, profileRes] = await Promise.all([
    supabaseClient.rpc('my_payout_balance'),
    supabaseClient.from('payout_requests').select('id, amount, status, created_at, paid_at').eq('profile_id', uid).order('created_at', { ascending: false }),
    supabaseClient.from('organizer_payouts').select('bank_name, account_number, account_name').eq('profile_id', uid).maybeSingle(),
    supabaseClient.from('profiles').select('is_admin').eq('id', uid).maybeSingle()
  ]);

  const available = balanceRes.error ? 0 : Number(balanceRes.data) || 0;
  $('poAvailable').textContent = naira(Math.max(0, available));

  const requests = requestsRes.data || [];
  const requested = requests.filter(r => r.status === 'pending' || r.status === 'processing' || r.status === 'paid').reduce((s, r) => s + Number(r.amount), 0);
  $('poRequested').textContent = naira(requested);

  const bank = bankRes.data;
  $('poBank').textContent = bank && bank.account_number
    ? [bank.account_name, bank.bank_name, bank.account_number].filter(Boolean).join(' · ')
    : 'No bank account yet. Add one on the dashboard to request a payout.';
  $('poRequest').disabled = !(bank && bank.account_number) || available <= 0;

  const history = $('poHistory');
  history.innerHTML = '';
  if (!requests.length) {
    const empty = document.createElement('li');
    empty.className = 'po-hint';
    empty.textContent = 'No payout requests yet.';
    history.appendChild(empty);
  } else {
    requests.forEach(r => history.appendChild(historyRow(r)));
  }

  if (profileRes.data && profileRes.data.is_admin === true) {
    $('poAdmin').hidden = false;
    loadPending();
  }
}

async function loadPending() {
  const list = $('poPending');
  const { data, error } = await supabaseClient
    .from('payout_requests')
    .select('id, amount, bank_name, account_number, account_name, created_at')
    .eq('status', 'pending')
    .order('created_at', { ascending: true });
  list.innerHTML = '';
  if (error) { list.innerHTML = '<li class="po-hint">Could not load pending payouts.</li>'; return; }
  if (!data || !data.length) { list.innerHTML = '<li class="po-hint">Nothing pending.</li>'; return; }
  data.forEach(r => list.appendChild(pendingRow(r, () => { loadPending(); loadAll(); })));
}

$('poForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const status = $('poStatus');
  const amount = Math.floor(Number($('poAmount').value));
  if (!amount || amount <= 0) { status.textContent = 'Enter an amount above zero.'; return; }
  const button = $('poRequest');
  button.disabled = true;
  status.textContent = 'Sending your request…';
  const pin = $('poPin').value;
  if (!/^\d{4}$/.test(pin)) { button.disabled = false; status.textContent = 'Enter your 4-digit PIN.'; return; }
  const { data: sessionData } = await supabaseClient.auth.getSession();
  const token = sessionData?.session?.access_token;
  let result = {};
  try {
    const resp = await fetch(`${SUPABASE_URL}/functions/v1/request-withdrawal`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'apikey': SUPABASE_ANON_KEY, 'Authorization': `Bearer ${token || SUPABASE_ANON_KEY}` },
      body: JSON.stringify({ amount, pin })
    });
    result = await resp.json().catch(() => ({}));
    if (!resp.ok) throw new Error(result.error || 'Something went wrong. Please try again.');
  } catch (err) {
    button.disabled = false;
    status.textContent = err.message || 'Something went wrong. Please try again.';
    $('poPin').value = '';
    return;
  }
  button.disabled = false;
  $('poAmount').value = '';
  $('poPin').value = '';
  status.textContent = result.status === 'paid'
    ? 'Paid. The money is on its way to your bank.'
    : 'Sent. It will show as Paid once your bank confirms the transfer.';
  loadAll();
});

loadAll();
