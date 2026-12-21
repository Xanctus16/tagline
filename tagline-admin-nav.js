/* Adds the Admin section to the side menu when the signed-in user has is_admin.
   Used on pages that build their own menu. Discover (index.js) handles this itself. */
(function () {
  let isAdmin = null;

  async function checkAdmin(client) {
    if (isAdmin !== null) return isAdmin;
    try {
      const { data: sessionData } = await client.auth.getSession();
      const uid = sessionData?.session?.user?.id;
      if (!uid) {
        isAdmin = false;
        return isAdmin;
      }
      const { data } = await client
        .from('profiles')
        .select('is_admin')
        .eq('id', uid)
        .maybeSingle();
      isAdmin = data?.is_admin === true;
    } catch (e) {
      isAdmin = false;
    }
    return isAdmin;
  }

  function buildSection() {
    const section = document.createElement('div');
    section.className = 'nav-group';
    section.setAttribute('data-admin-nav', '');
    const current = window.location.pathname.split('/').pop();
    section.innerHTML = `
      <div class="nav-label">Admin</div>
      <a href="admin.html" class="${current === 'admin.html' ? 'active' : ''}">🛡️ Event Approvals</a>
      <a href="admin_pageantry.html" class="${current === 'admin_pageantry.html' ? 'active' : ''}">🎭 Pageantry</a>
    `;
    return section;
  }

  function ensure(nav) {
    if (!isAdmin) return;
    if (nav.querySelector('[data-admin-nav]') || nav.querySelector('a[href="admin.html"]')) return;
    const groups = nav.querySelectorAll('.nav-group');
    const last = groups[groups.length - 1];
    const before = last && last.textContent.includes('Account') ? last : null;
    nav.insertBefore(buildSection(), before);
  }

  window.TagLineAdminNav = {
    attach: async function (client) {
      const nav = document.getElementById('navLinks');
      if (!nav || !client) return;
      await checkAdmin(client);
      if (!isAdmin) return;
      ensure(nav);
      // Pages re-render their menu; put the Admin section back each time.
      new MutationObserver(() => ensure(nav)).observe(nav, { childList: true });
    }
  };
})();
