/* ==========================================================================
   Tag Line — organizer gate
   Organizer tools (create event, dashboard, ticket scanning, payouts) are only
   for approved organizers. Anyone else can open the page but sees a
   "verify first" card in place of the tools. Supabase enforces the same rules
   on the server; this script only decides what the page shows.
   Mark tool areas with the attribute data-organizer-tool.
   ========================================================================== */
(function () {
  const SUPABASE_URL = 'https://ylbqwgigsvdrglgjcpyu.supabase.co';
  const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InlsYnF3Z2lnc3ZkcmdsZ2pjcHl1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTI2NDQ1OTUsImV4cCI6MjEwODIyMDU5NX0.VjhL9UjElDZTdyjM3tX7qnk-8U_Qgrehq6yxkeVLELw';
  const VERIFY_URL = 'verify_organizer.html';

  // Hide tools until we know the status, so unverified users never see them flash.
  document.documentElement.classList.add('og-checking');

  const style = document.createElement('style');
  style.textContent = `
    html.og-checking [data-organizer-tool] { display: none !important; }
    .og-locked { display: none !important; }
    .og-gate {
      background: var(--panel, #fff); border: 1px solid var(--line, #e5d9c8);
      border-radius: 18px; padding: 22px; margin: 0 0 22px;
    }
    .og-gate h2 { margin: 0 0 8px; }
    .og-gate p { color: var(--muted, #6b5f52); margin: 0 0 14px; line-height: 1.5; }
    .og-gate a.og-btn {
      display: inline-block; background: var(--accent, #ff9f4a); color: #20120b;
      font-weight: 800; padding: 10px 16px; border-radius: 999px; text-decoration: none;
    }
  `;
  document.head.appendChild(style);

  const COPY = {
    signedOut: {
      title: 'Sign in to continue',
      text: 'Sign in to your Tag Line account to use organizer tools.',
      button: 'Sign in',
      href: 'login.html',
    },
    none: {
      title: 'Get verified first',
      text: 'Organizer tools unlock after an admin verifies your organizer account. Submit your details and documents to start.',
      button: 'Get verified',
    },
    pending: {
      title: 'Application under review',
      text: 'We have your details and an admin is checking your documents. You will get an email when it is decided.',
      button: 'View application',
    },
    rejected: {
      title: 'Application not approved',
      text: 'Check the note sent to your email, fix the details, and submit again.',
      button: 'Submit again',
    },
  };

  function showGate(status, firstTool) {
    const copy = COPY[status] || COPY.none;
    const href = copy.href || VERIFY_URL;
    document.querySelectorAll('[data-organizer-tool]').forEach(el => el.classList.add('og-locked'));
    const gate = document.createElement('section');
    gate.className = 'og-gate';
    gate.setAttribute('role', 'status');
    gate.innerHTML = `
      <h2>🔒 ${copy.title}</h2>
      <p>${copy.text}</p>
      <a class="og-btn" href="${href}">${copy.button}</a>`;
    if (firstTool && firstTool.parentNode) firstTool.parentNode.insertBefore(gate, firstTool);
  }

  async function check() {
    const firstTool = document.querySelector('[data-organizer-tool]');
    try {
      if (!window.supabase || !firstTool) return;
      const client = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
        auth: { storage: window.sessionStorage, persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
      });
      const { data: sessionData } = await client.auth.getSession();
      const user = sessionData?.session?.user;
      if (!user) return showGate('signedOut', firstTool);

      const { data: profile } = await client
        .from('profiles')
        .select('role, organizer_status, is_admin')
        .eq('id', user.id)
        .maybeSingle();

      if (profile?.is_admin === true) return;
      if (profile?.role === 'organizer' && profile?.organizer_status === 'approved') return;
      showGate(profile?.organizer_status === 'pending' || profile?.organizer_status === 'rejected'
        ? profile.organizer_status : 'none', firstTool);
    } catch (_e) {
      // If the check fails, lock the tools rather than show them.
      showGate('none', firstTool);
    } finally {
      document.documentElement.classList.remove('og-checking');
    }
  }

  check();
})();
