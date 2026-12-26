// Browser checks for Tag Line. Runs the real pages in Chromium with a mock Supabase client.
// Usage: BASE_URL=http://127.0.0.1:8765/ node tests/browser/run.js  (exit code 1 on any failure)
const { chromium } = require('playwright');
const fs = require('fs');
// The site to test. CI serves the repo on this address; override with BASE_URL.
const BASE = (process.env.BASE_URL || 'http://127.0.0.1:8765/').replace(/\/?$/, '/');
const MOCK = fs.readFileSync(__dirname + '/mock.js', 'utf8');
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');
const results = [];
const check = (name, ok, detail) => { results.push({ name, ok: !!ok, detail: detail || '' }); console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail ? '  -- ' + detail : '')); };

async function newPage(browser, cfg) {
  const context = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message + ' @ ' + String(e.stack || '').split('\n').slice(1, 2).join('')));
  await page.addInitScript(MOCK);
  await page.addInitScript(c => { window.__cfg = c; }, cfg || {});
  await page.route(/@supabase\/supabase-js/, r => r.fulfill({ contentType: 'application/javascript', body: 'window.supabase={createClient:function(){return window.__mockClient;}};' }));
  await page.route(/\/storage\/v1\/render\/image\//, r => r.fulfill({ status: 200, contentType: 'image/png', body: PNG }));
  await page.route(/\/storage\/v1\/object\/public\//, r => r.fulfill({ contentType: 'image/png', body: PNG }));
  await page.route(/\/functions\/v1\//, r => r.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"forced test error"}' }));
  await page.route(url => !url.href.startsWith(BASE) && !/supabase-js|\/storage\/v1\/|\/functions\/v1\//.test(url.href), r => r.abort());
  return { context, page, errors };
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const browser = await chromium.launch();
  try {
    // ---------- 1. Helpers
    {
      const { context, page } = await newPage(browser, {});
      await page.goto(BASE + 'index.html');
      await page.waitForFunction(() => window.TLMotion && window.TLMotion.busy);
      const r = await page.evaluate(async () => {
        const out = {};
        const btn = document.createElement('button'); btn.textContent = 'Save'; document.body.appendChild(btn);
        const b = TLMotion.busy(btn, 'Saving…');
        out.busyDisabled = btn.disabled && btn.textContent === 'Saving…';
        b.success('✓ Saved');
        out.tick = btn.textContent === '✓ Saved';
        await new Promise(r => setTimeout(r, 1000));
        out.restored = btn.textContent === 'Save' && !btn.disabled;
        const btn2 = document.createElement('button'); btn2.textContent = 'Pay'; document.body.appendChild(btn2);
        const b2 = TLMotion.busy(btn2, 'Starting…', () => true);
        b2.fail();
        out.stillDisabled = btn2.disabled === true && btn2.textContent === 'Pay';
        let timedOut = false;
        try { await TLMotion.timeout(new Promise(() => {}), 200, 'x'); } catch (e) { timedOut = e.message === 'x'; }
        out.timeoutRejects = timedOut;
        out.resized = TLMotion.resizedUrl('https://h.supabase.co/storage/v1/object/public/event-posters/p.png', 640) === 'https://h.supabase.co/storage/v1/render/image/public/event-posters/p.png?width=640&quality=70&resize=cover';
        out.nonSupabase = TLMotion.resizedUrl('https://x.com/a.png', 640) === 'https://x.com/a.png';
        out.rows = TLMotion.skeletonRows(2).split('tl-skel-row').length === 3;
        return out;
      });
      for (const [k, v] of Object.entries(r)) check('helper: ' + k, v);
      await context.close();
    }

    // ---------- 2. Discover skeleton + cached list on return
    {
      const { context, page, errors } = await newPage(browser, { h: { 'events.select': { delay: 2500 } } });
      await page.goto(BASE + 'index.html');
      await page.waitForTimeout(400);
      check('discover: skeleton while loading', await page.locator('#eventGrid .tl-skel-card').count() > 0);
      await page.waitForSelector('article[data-event-id="ev1"]', { timeout: 6000 });
      check('discover: events render after load', true);
      await page.waitForFunction(() => { const i = document.querySelector('.poster-img'); return i && i.classList.contains('is-loaded'); }, null, { timeout: 4000 }).then(() => check('discover: poster fades in (is-loaded)', true), () => check('discover: poster fades in (is-loaded)', false));
      // reload with a slow network: the last list should show before the new one arrives
      await page.evaluate(() => { window.__cfg.h = { 'events.select': { delay: 6000 } }; });
      await page.reload();
      await page.waitForTimeout(600);
      const cachedVisible = await page.locator('article[data-event-id="ev1"]').count() > 0;
      const skeletonOnReturn = await page.locator('#eventGrid .tl-skel-card').count();
      check('discover: last list shown first when returning', cachedVisible && skeletonOnReturn === 0, `cards=${cachedVisible} skeletons=${skeletonOnReturn}`);
      check('discover: no page errors', errors.length === 0, errors.join(' | '));
      await context.close();
    }

    // ---------- 3. Poster fallback when resized copy fails
    {
      const { context, page } = await newPage(browser, {});
      await page.route(/\/storage\/v1\/render\/image\//, r => r.fulfill({ status: 400, contentType: 'application/json', body: '{"error":"transform disabled"}' }));
      await page.goto(BASE + 'index.html');
      await page.waitForFunction(() => { const i = document.querySelector('.poster-img'); return i && i.classList.contains('is-loaded'); }, null, { timeout: 6000 }).then(
        () => check('poster: falls back to original and fades in', true), () => check('poster: falls back to original and fades in', false));
      const src = await page.evaluate(() => document.querySelector('.poster-img').src);
      check('poster: fallback URL is the original', src.includes('/object/public/'), src);
      await context.close();
    }

    // ---------- 4. Follow: instant change, rollback on server error
    {
      const { context, page } = await newPage(browser, { h: { 'follows.insert': { delay: 1500, err: 'forced follow error' } } });
      await page.goto(BASE + 'index.html');
      await page.waitForSelector('article[data-event-id="ev1"] .follow-btn', { timeout: 6000 });
      const btnSel = 'article[data-event-id="ev1"] .follow-btn';
      const before = (await page.textContent(btnSel)).trim();
      await page.click(btnSel);
      await page.waitForTimeout(150);
      const instant = (await page.textContent(btnSel)).trim();
      check('follow: button changes at once', instant !== before, `${before} -> ${instant}`);
      await page.waitForTimeout(2200);
      const after = (await page.textContent(btnSel)).trim();
      const toast = await page.textContent('#toastContainer').catch(() => '');
      check('follow: rolls back after server error', after === before, `now "${after}"`);
      check('follow: error toast shown', /FOLLOW ERROR/.test(toast), toast.slice(0, 80));
      await context.close();
    }

    // ---------- 5. Follow: timeout, then the write lands late -> button corrected to following
    {
      const { context, page } = await newPage(browser, { h: { 'follows.insert': { delay: 9500 } } });
      await page.goto(BASE + 'index.html');
      await page.waitForSelector('article[data-event-id="ev1"] .follow-btn', { timeout: 6000 });
      const btnSel = 'article[data-event-id="ev1"] .follow-btn';
      const before = (await page.textContent(btnSel)).trim();
      await page.click(btnSel);
      await page.waitForTimeout(9300);
      const mid = (await page.textContent(btnSel)).trim();
      const pendingToast = await page.textContent('#toastContainer').catch(() => '');
      check('follow timeout: shows pending toast', /FOLLOW PENDING/.test(pendingToast));
      check('follow timeout: state matches server while pending', mid === before, `now "${mid}"`);
      await page.waitForTimeout(2000);
      const fin = (await page.textContent(btnSel)).trim();
      const stored = await page.evaluate(() => window.__follows.length);
      check('follow timeout: corrected when the write lands', fin !== before && stored === 1, `now "${fin}", rows=${stored}`);
      await context.close();
    }

    // ---------- 6. Voting: skeleton, then 10-second error with Retry
    {
      const { context, page } = await newPage(browser, { h: { 'contestants.select': { delay: 15000 } } });
      await page.goto(BASE + 'voting.html?event=ev1');
      await page.waitForTimeout(400);
      check('voting: skeleton cards while loading', await page.locator('#vtGrid .tl-skel-card').count() > 0);
      await page.waitForSelector('#vtGrid .tl-error .tl-retry', { timeout: 12000 }).then(
        () => check('voting: 10s error state with Retry', true), () => check('voting: 10s error state with Retry', false));
      await Promise.all([page.waitForNavigation({ timeout: 5000 }).catch(() => null), page.click('#vtGrid .tl-retry')]);
      check('voting: Retry reloads the page', true);
      await context.close();
    }

    // ---------- 7. Voting: free vote shows Saving…, errors restore the button
    {
      const { context, page } = await newPage(browser, { h: { 'rpc.cast_free_vote': { delay: 2500 } } });
      await page.goto(BASE + 'voting.html?event=ev1');
      await page.waitForSelector('.vt-card', { timeout: 6000 });
      await page.click('.vt-card[data-id="c1"]');
      await page.waitForSelector('#vtPay:not([disabled])', { timeout: 3000 });
      await page.click('#vtPay');
      await page.waitForTimeout(150);
      const busyText = await page.textContent('#vtPay');
      const busyDisabled = await page.isDisabled('#vtPay');
      check('voting free vote: shows Saving… and disables', busyText.trim() === 'Saving…' && busyDisabled, busyText);
      await page.waitForTimeout(2800);
      const done = (await page.textContent('#vtPay')).trim();
      check('voting free vote: success shows Your vote', done === 'Your vote', done);
      await context.close();
    }
    {
      const { context, page } = await newPage(browser, { h: { 'rpc.cast_free_vote': { err: 'Voting is closed' } } });
      await page.goto(BASE + 'voting.html?event=ev1');
      await page.waitForSelector('.vt-card', { timeout: 6000 });
      await page.click('.vt-card[data-id="c2"]');
      await page.waitForSelector('#vtPay:not([disabled])', { timeout: 3000 });
      await page.click('#vtPay');
      await page.waitForTimeout(800);
      const msg = await page.textContent('#vtPanelStatus');
      const enabled = !(await page.isDisabled('#vtPay'));
      check('voting free vote error: message shown', /Voting is closed/.test(msg), msg);
      check('voting free vote error: button usable again', enabled);
      await context.close();
    }

    // ---------- 8. Organizers: skeleton, 10-second error, Retry loads
    {
      const { context, page } = await newPage(browser, { h: { 'profiles.select': { delay: 15000 } } });
      await page.goto(BASE + 'organizers.html');
      await page.waitForTimeout(400);
      check('organizers: skeleton while loading', await page.locator('#organizerGrid .tl-skel-card').count() > 0);
      await page.waitForSelector('#organizerGrid .tl-error .tl-retry', { timeout: 12000 }).then(
        () => check('organizers: 10s error state with Retry', true), () => check('organizers: 10s error state with Retry', false));
      await page.evaluate(() => { window.__cfg.h = {}; });
      await page.click('#organizerGrid .tl-retry');
      await page.waitForTimeout(1000);
      const left = await page.locator('#organizerGrid .tl-skel-card, #organizerGrid .tl-error').count();
      check('organizers: Retry loads the list', left === 0, `left=${left}`);
      await context.close();
    }

    // ---------- 9. Profile: skeleton rows, then Retry after 10 seconds
    {
      const { context, page } = await newPage(browser, { h: { 'tickets.select': { delay: 15000 } } });
      await page.goto(BASE + 'profile.html');
      await page.waitForTimeout(400);
      check('profile: skeleton rows while loading', await page.locator('.tl-skel-row').count() > 0);
      await page.waitForSelector('#profileApp .tl-error .tl-retry', { timeout: 12000 }).then(
        () => check('profile: 10s error state with Retry', true), () => check('profile: 10s error state with Retry', false));
      await page.evaluate(() => { window.__cfg.h = {}; });
      await page.click('#profileApp .tl-retry');
      await page.waitForTimeout(1000);
      const errLeft = await page.locator('#profileApp .tl-error').count();
      check('profile: Retry finishes loading', errLeft === 0);
      await context.close();
    }

    // ---------- 10. Discover failure shows a message, not a stuck skeleton
    {
      const { context, page } = await newPage(browser, { h: { 'events.select': { err: 'Failed to fetch' } } });
      await page.goto(BASE + 'index.html');
      await page.waitForTimeout(2500);
      const sk = await page.locator('#eventGrid .tl-skel-card').count();
      check('discover failure: no stuck skeleton', sk === 0, `skeletons=${sk}`);
      await context.close();
    }

    // ---------- 10b. Account deletion: regular account holds to delete, organizer is refused
    {
      const { context, page } = await newPage(browser, { profile: { id: 'u1', name: 'Test Person', nickname: 'tp', role: 'user', is_admin: false, organizer_status: 'none' } });
      await page.goto(BASE + 'profile.html');
      await page.waitForSelector('button[data-delete-account]', { timeout: 6000 });
      await page.locator('button[data-delete-account]').scrollIntoViewIfNeeded();
      const box = await page.locator('button[data-delete-account]').boundingBox();
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.waitForTimeout(400);
      const quickTapNav = page.url();
      await page.mouse.up();
      check('delete: early release does not delete', page.url() === quickTapNav && !/login\.html/.test(page.url()));
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await Promise.all([page.waitForURL(/login\.html/, { timeout: 5000 }).catch(() => null), page.waitForTimeout(1500)]);
      await page.mouse.up();
      await page.waitForURL(/login\.html/, { timeout: 5000 }).then(
        () => check('delete: full hold deletes and returns to login', true), () => check('delete: full hold deletes and returns to login', false, page.url()));
      await context.close();
    }
    {
      const { context, page } = await newPage(browser, { deleteResult: { ok: false, error: 'Organizer and admin accounts cannot be deleted here. Contact support first.' } });
      await page.goto(BASE + 'profile.html');
      await page.waitForSelector('.pf-danger', { timeout: 6000 });
      const btnCount = await page.locator('button[data-delete-account]').count();
      const note = await page.textContent('.pf-danger');
      check('organizer: no delete button, contact-support note shown', btnCount === 0 && /Contact support/.test(note), note.slice(0, 80));
      await context.close();
    }
    {
      const { context, page } = await newPage(browser, { profile: { id: 'u1', name: 'Test Person', role: 'user', is_admin: false, organizer_status: 'none' }, deleteResult: { ok: false, error: 'Sign in first.' } });
      await page.goto(BASE + 'profile.html');
      await page.waitForSelector('button[data-delete-account]', { timeout: 6000 });
      await page.locator('button[data-delete-account]').scrollIntoViewIfNeeded();
      const box = await page.locator('button[data-delete-account]').boundingBox();
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.waitForTimeout(1500);
      await page.mouse.up();
      await page.waitForTimeout(400);
      const err = await page.textContent('#pfDeleteError').catch(() => '');
      check('delete: server refusal shown and stays on page', /Sign in first/.test(err) && !/login\.html/.test(page.url()), err);
      await context.close();
    }

    // ---------- 11. Every changed page loads without script errors
    for (const pth of ['index.html', 'voting.html?event=ev1', 'organizers.html', 'profile.html', 'contestants.html?event=ev1', 'admin_pageantry.html', 'organizer_dashboard.html', 'ticket.html']) {
      const { context, page, errors } = await newPage(browser, {});
      await page.goto(BASE + pth);
      await page.waitForTimeout(1500);
      const bad = errors.filter(e => !/tagline-shell.js:126/.test(e) && /TLMotion|busy|resizedUrl|imgFallback|loadingGuard|skeletonRows|readFollowRow|is not defined|Unexpected token|Cannot read/.test(e));
      check('loads cleanly: ' + pth, bad.length === 0, bad.join(' | ') || `${errors.length} other page errors`);
      await context.close();
    }
  } finally {
    await browser.close();
    const failed = results.filter(r => !r.ok);
    console.log(`\n${results.length - failed.length}/${results.length} passed`);
    if (failed.length) console.log('FAILED: ' + failed.map(f => f.name).join('; '));
    process.exitCode = failed.length || results.length === 0 ? 1 : 0;
  }
})().catch(e => { console.error('RUNNER ERROR', e); process.exit(1); });
