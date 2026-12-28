const SUPABASE_URL = 'https://ylbqwgigsvdrglgjcpyu.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InlsYnF3Z2lnc3ZkcmdsZ2pjcHl1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTI2NDQ1OTUsImV4cCI6MjEwODIyMDU5NX0.VjhL9UjElDZTdyjM3tX7qnk-8U_Qgrehq6yxkeVLELw';
const supabaseClient = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { storage: window.sessionStorage } });

const CREDENTIALS = {
  student: [['student_id', 'Student ID'], ['faculty_id', 'Faculty ID'], ['departmental_id', 'Departmental ID'], ['executive_id', 'Executive ID']],
  brand: [['cac_certificate', 'CAC Certificate']],
  independent: [['association_id', 'Association ID'], ['other_registered_id', 'Other registered ID']]
};
const MAX_FILES = 3;
const MAX_BYTES = 5 * 1024 * 1024;
const ALLOWED_TYPES = ['application/pdf', 'image/jpeg', 'image/png'];

const el = (id) => document.getElementById(id);

function showError(message) {
  const box = el('voError');
  box.textContent = message;
  box.hidden = !message;
}

function showStatus(message) {
  const card = el('voStatus');
  card.innerHTML = message;
  card.hidden = false;
  el('voForm').hidden = true;
}

function setHostOptions(hostType) {
  const select = el('voCredential');
  select.innerHTML = '';
  const placeholder = document.createElement('option');
  placeholder.value = '';
  placeholder.textContent = hostType ? 'Choose a credential' : 'Choose your host type first';
  select.appendChild(placeholder);
  (CREDENTIALS[hostType] || []).forEach(([value, label]) => {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = label;
    select.appendChild(option);
  });
}

function safeFileName(name) {
  return name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(-80);
}

function renderFiles() {
  const list = el('voFileList');
  list.innerHTML = '';
  Array.from(el('voFiles').files).forEach((file) => {
    const li = document.createElement('li');
    li.textContent = `${file.name} · ${(file.size / 1024 / 1024).toFixed(2)} MB`;
    list.appendChild(li);
  });
}

function validateFiles() {
  const files = Array.from(el('voFiles').files);
  if (files.length > MAX_FILES) return `Upload up to ${MAX_FILES} files.`;
  for (const file of files) {
    if (!ALLOWED_TYPES.includes(file.type)) return `${file.name} must be a PDF, JPG or PNG.`;
    if (file.size > MAX_BYTES) return `${file.name} is larger than 5 MB.`;
  }
  return '';
}

async function init() {
  const { data: sessionData } = await supabaseClient.auth.getSession();
  const user = sessionData?.session?.user;
  if (!user) {
    window.location.href = 'login.html';
    return;
  }

  const { data: profile } = await supabaseClient
    .from('profiles')
    .select('organizer_status, role')
    .eq('id', user.id)
    .maybeSingle();

  const status = profile?.organizer_status || 'none';
  if (status === 'approved' || profile?.role === 'organizer') {
    showStatus('<strong>You are approved. You can now host events.</strong><p>To receive money from paid tickets, add your payout account. The account name must match your CAC name exactly.</p><p><a href="organizer_dashboard.html#payoutCard">Add your payout account</a></p>');
  } else if (status === 'pending') {
    showStatus('<strong>Your application is under review.</strong><p>We will email you once a decision is made.</p>');
  } else if (status === 'rejected') {
    showError('Your last application was not approved. Check the details and submit again.');
  }
}

el('voHostType').addEventListener('change', (event) => setHostOptions(event.target.value));
el('voFiles').addEventListener('change', () => {
  const problem = validateFiles();
  if (problem) {
    showError(problem);
    el('voFiles').value = '';
  } else {
    showError('');
  }
  renderFiles();
});

el('voForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  showError('');

  const hostType = el('voHostType').value;
  const credentialType = el('voCredential').value;
  const orgName = el('voOrgName').value.trim();
  const phone = el('voPhone').value.trim();
  const files = Array.from(el('voFiles').files);

  if (!hostType) return showError('Choose your host type.');
  if (!credentialType) return showError('Choose your credential.');
  if (orgName.length < 2) return showError('Enter your organization or brand name.');
  if (phone && !/^\+?[0-9 ]{7,16}$/.test(phone)) return showError('Enter a valid phone or WhatsApp number.');
  if (files.length < 1) return showError('Upload at least one document.');
  const problem = validateFiles();
  if (problem) return showError(problem);
  if (!el('voConsent').checked) return showError('Please confirm the consent statement.');
  if (!el('voTerms').checked) return showError('Please agree to the Terms and Privacy Policy.');

  const submit = el('voSubmit');
  submit.disabled = true;
  submit.textContent = 'Submitting...';

  try {
    const { data: sessionData } = await supabaseClient.auth.getSession();
    const session = sessionData?.session;
    if (!session) throw new Error('Please sign in first.');
    const userId = session.user.id;

    // Upload to the applicant's own folder in the private bucket.
    const paths = [];
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const path = `${userId}/${Date.now()}-${i}-${safeFileName(file.name)}`;
      const { error } = await supabaseClient.storage
        .from('organizer-docs')
        .upload(path, file, { contentType: file.type, upsert: false });
      if (error) throw new Error('A document could not be uploaded. Please try again.');
      paths.push(path);
    }

    const resp = await fetch(`${SUPABASE_URL}/functions/v1/submit-organizer-application`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'apikey': SUPABASE_ANON_KEY,
        'Authorization': `Bearer ${session.access_token}`
      },
      body: JSON.stringify({
        host_type: hostType,
        credential_type: credentialType,
        org_name: orgName,
        applicant_phone: phone,
        documents: paths,
        consent: true,
        terms_accepted: el('voTerms').checked,
        terms_version: '2026-12-08'
      })
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok || !data.ok) throw new Error(data.error || 'Could not submit your application.');

    el('voModal').hidden = false;
    el('voForm').hidden = true;
  } catch (err) {
    showError(err.message);
  } finally {
    submit.disabled = false;
    submit.textContent = 'Submit for review';
  }
});

setHostOptions('');
init();
