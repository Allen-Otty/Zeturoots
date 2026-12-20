/* Admin console (Accounts tab) and artist application: critical-workflow test.
   Uses the REAL zr-cloud.js, zr-admin.js and zr-apply.js with a stubbed Supabase client, so it never touches live data.
   Run: cd tests && npm install && node admin-console.test.cjs */
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const ROOT = path.join(__dirname, '..');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/json' };
const ME = '11111111-1111-1111-1111-111111111111', FAN = '22222222-2222-2222-2222-222222222222', ART = '33333333-3333-3333-3333-333333333333', OTHER_ADMIN = '44444444-4444-4444-4444-444444444444';

const FAKE_SB = `window.__rpc = [];
window.__pending = [{ id: 'app1', user_id: '${FAN}', stage_name: 'Vihiga <b>Boy</b>', county: 'Vihiga', country: 'KE', links: 'https://youtube.com/@vihigaboy javascript:alert(1) https://evil.test"onmouseover="x', message: 'Benga from Luanda', created_at: new Date().toISOString() }];
window.__users = [
  { id: '${ME}', display_name: 'Boss', email: 'boss@x.test', role: 'admin', county: null, created_at: new Date().toISOString(), suspended: false },
  { id: '${OTHER_ADMIN}', display_name: 'Second Admin', email: 'a2@x.test', role: 'admin', county: null, created_at: new Date().toISOString(), suspended: false },
  { id: '${FAN}', display_name: '<img src=x onerror=window.__xss=1>', email: 'fan@x.test', role: 'fan', county: null, created_at: new Date().toISOString(), suspended: false },
  { id: '${ART}', display_name: 'Artist One', email: 'art@x.test', role: 'artist', county: null, created_at: new Date().toISOString(), suspended: true }];
window.__applyOk = true;
window.supabase = { createClient: () => {
  const role = window.__role || 'admin', uid = role === 'admin' ? '${ME}' : '${FAN}';
  const q = (table) => { const o = { _t: table, _head: false };
    ['eq','in','order','limit','neq','gt'].forEach((m) => (o[m] = () => o));
    o.select = (_c, opt) => { if (opt && opt.head) o._head = true; return o; };
    o.maybeSingle = () => Promise.resolve({ data: table === 'profiles' ? { role } : null });
    o.then = (res) => {
      if (table === 'artist_applications') return res(o._head ? { count: role === 'admin' ? window.__pending.length : 0, data: null, error: null } : { data: role === 'admin' ? window.__pending : [], error: null });
      return res({ data: table === 'profiles' ? [{ id: '${FAN}', display_name: 'Fan' }] : [], error: null }); };
    return o; };
  return { from: q,
    rpc: (fn, args) => { window.__rpc.push([fn, args]);
      if (fn === 'admin_list_users') { const s = (args.p_search || '').toLowerCase(); return Promise.resolve({ data: window.__users.filter((u) => !s || (u.display_name + u.email).toLowerCase().includes(s)), error: null }); }
      if (fn === 'admin_recent_actions') return Promise.resolve({ data: [{ id: 1, admin_name: 'Boss', action: 'role_change', target_name: 'Artist One', detail: {}, created_at: new Date().toISOString() }], error: null });
      if (fn === 'review_artist_application') { window.__pending = []; return Promise.resolve({ data: null, error: null }); }
      if (fn === 'submit_artist_application') return Promise.resolve({ data: 'x', error: window.__applyOk ? null : { message: 'you already have an application waiting' } });
      return Promise.resolve({ data: null, error: null }); },
    auth: { getSession: () => Promise.resolve({ data: { session: { user: { id: uid } } } }),
      onAuthStateChange: (cb) => { setTimeout(() => cb('INITIAL_SESSION', { user: { id: uid } }), 0); return { data: { subscription: { unsubscribe() {} } } }; },
      signInWithPassword: () => Promise.resolve({ data: {}, error: null }), signUp: () => Promise.resolve({ data: {}, error: null }), signOut: () => Promise.resolve({}) },
    channel: () => ({ on() { return this; }, subscribe() { return this; } }), removeChannel() {}, storage: { from: () => ({}) } };
} };`;

const results = []; const check = (n, ok, d) => { results.push(!!ok); console.log((ok ? 'PASS ' : 'FAIL ') + n + (ok ? '' : '  -> ' + (d || ''))); };

(async () => {
  const server = http.createServer((req, res) => {
    const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0]).replace(/^\/$/, '/index.html'));
    if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
  }).listen(0);
  const base = 'http://localhost:' + server.address().port;
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ['--no-sandbox'] });

  async function open(role) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' }); const page = await ctx.newPage();
    await page.route('**/*', (r) => {
      const u = r.request().url();
      if (u.startsWith(base)) return r.continue();
      if (u.includes('supabase-js')) return r.fulfill({ contentType: 'text/javascript', body: 'window.__role=' + JSON.stringify(role) + ';' + FAKE_SB });
      return r.abort();
    });
    page.on('pageerror', (e) => (page.__errs = page.__errs || []).push(String(e).slice(0, 200)));
    page.on('dialog', (d) => d.accept(d.type() === 'prompt' ? 'checked' : undefined));
    await page.goto(base + '/index.html'); await page.waitForFunction(() => window.ZR, null, { timeout: 8000 }); await page.waitForTimeout(600);
    return page;
  }
  const rpcs = (page) => page.evaluate(() => window.__rpc);

  // 1. A fan sees the application form, not admin tools.
  let page = await open('fan');
  check('no script errors on start', !(page.__errs || []).filter((e) => !/tailwind is not defined/.test(e)).length, (page.__errs || []).join(' | '));
  check('fan sees the "apply as an artist" form', await page.$('#zr-apply-form') !== null);
  await page.evaluate(() => { app.navigate('studio'); }); await page.waitForTimeout(300);
  await page.evaluate(() => { const d = document.querySelector('#zr-apply details'); if (d) d.open = true; });
  await page.click('#zr-apply-form button'); 
  check('empty application is blocked before sending', /stage name/i.test(await page.innerText('#zra-msg-out')) && (await rpcs(page)).every(([f]) => f !== 'submit_artist_application'));
  await page.fill('#zra-name', 'Vihiga Boy'); await page.fill('#zra-links', 'https://youtube.com/@vihigaboy');
  await page.click('#zr-apply-form button'); await page.waitForTimeout(300);
  const sub = (await rpcs(page)).find(([f]) => f === 'submit_artist_application');
  check('valid application is sent to the server function', sub && sub[1].p_stage_name === 'Vihiga Boy' && /youtube/.test(sub[1].p_links), JSON.stringify(sub));
  await page.evaluate(() => app.navigate('admin')); await page.waitForTimeout(400);
  check('fan cannot see admin tools', /for ZetuRoots admins/.test(await page.innerText('#view-admin')) && !(await page.$('[data-atab="accounts"]')));
  await page.context().close();

  // 2. Admin console.
  page = await open('admin');
  check('admin does not see the apply form', await page.$('#zr-apply-form') === null);
  await page.evaluate(() => app.navigate('admin')); await page.waitForSelector('[data-atab="accounts"]');
  check('Accounts tab shows the waiting count', /Accounts \(1\)/.test(await page.innerText('[data-atab="accounts"]')));
  await page.click('[data-atab="accounts"]'); await page.waitForSelector('[data-apv]');
  const body = await page.innerHTML('#za-body');
  check('application text is escaped (no injected markup)', !body.includes('<b>Boy</b>') && (await page.evaluate(() => !window.__xss)));
  const anchors = await page.$$eval('#za-body a', (as) => as.map((a) => a.href + '|' + a.rel));
  check('only https links become clickable, with safe rel', anchors.length === 1 && anchors[0].startsWith('https://youtube.com/@vihigaboy') && /noopener/.test(anchors[0]), JSON.stringify(anchors));
  check('your own role cannot be changed here and you cannot suspend yourself', await page.$eval(`[data-role="${ME}"]`, (e) => e.disabled) && !(await page.$(`[data-sus="${ME}"]`)));
  check('another admin cannot be suspended from here', !(await page.$(`[data-sus="${OTHER_ADMIN}"]`)));
  check('suspended person offers Reinstate', /Reinstate/.test(await page.innerText(`[data-sus="${ART}"]`)));
  check('recent admin actions are listed', /role change/.test(await page.innerText('#za-body')));

  await page.fill('#za-q', 'artist'); await page.click('#za-sf button'); await page.waitForTimeout(300);
  check('search sends the term to the server', (await rpcs(page)).some(([f, a]) => f === 'admin_list_users' && a.p_search === 'artist') && !(await page.$(`[data-role="${FAN}"]`)));

  await page.click(`[data-sus="${ART}"]`); await page.waitForTimeout(300);
  check('reinstate calls the server with the note', (await rpcs(page)).some(([f, a]) => f === 'admin_set_user_suspended' && a.p_user === ART && a.p_suspended === false && a.p_note === 'checked'));

  await page.selectOption(`[data-role="${ART}"]`, 'dj'); await page.waitForTimeout(300);
  check('role change asks first, then calls the server', (await rpcs(page)).some(([f, a]) => f === 'admin_set_user_role' && a.p_user === ART && a.p_role === 'dj'));

  await page.fill('#za-q', ''); await page.click('#za-sf button'); await page.waitForSelector('[data-apv]');
  await page.click('[data-apv]'); await page.waitForTimeout(400);
  check('approve calls the server with decision and note', (await rpcs(page)).some(([f, a]) => f === 'review_artist_application' && a.p_id === 'app1' && a.p_decision === 'approved' && a.p_note === 'checked'));
  check('approved application leaves the waiting list', /No applications waiting/.test(await page.innerText('#za-body')));
  await page.close();

  await browser.close(); server.close();
  const failed = results.filter((x) => !x).length; console.log(`\n${results.length - failed}/${results.length} passed`); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
