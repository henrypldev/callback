// Proves the app reopens the change feed. Starts the real server itself (so it can kill and
// restart it), connects the Exact web build at 390x844, opens an application, takes the server
// down and up, changes the status over the API, and waits for the app to show it.
//
//   CHROME=/path/to/chrome PLAYWRIGHT=/path/to/node_modules/playwright \
//   [PORT=3961] [DATABASE_PATH=/tmp/exact-rc.db] [EXACT_URL=http://127.0.0.1:8765/] \
//   node tools/reconnect.cjs            (run from prototypes/exact; the Exact web build must be serving)

const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');

const URL = process.env.EXACT_URL || 'http://127.0.0.1:8765/';
const PORT = process.env.PORT || '3961';
const DB = process.env.DATABASE_PATH || '/tmp/exact-rc.db';
const SHOTS = process.env.SHOTS || '/tmp/exact-shots';
const SERVER = `http://127.0.0.1:${PORT}`;
const ROOT = path.resolve(__dirname, '../../..');
fs.mkdirSync(SHOTS, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let child = null;
const start = async () => {
  child = spawn('bun', ['apps/server/src/main.ts'], { cwd: ROOT, env: { ...process.env, PORT, DATABASE_PATH: DB }, stdio: 'ignore' });
  for (let i = 0; i < 60; i++) {
    if ((await fetch(`${SERVER}/healthz`).catch(() => null))?.ok) return;
    await sleep(250);
  }
  throw new Error('server did not start');
};
const stop = async () => {
  if (!child) return;
  const exited = new Promise((r) => child.once('exit', r));
  child.kill('SIGKILL');
  await exited;
  child = null;
};
const api = async (token, p, { method = 'GET', body } = {}) => {
  const res = await fetch(`${SERVER}/api/v1${p}`, { method, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
  const text = await res.text();
  return text ? JSON.parse(text) : null;
};

(async () => {
  fs.rmSync(DB, { force: true });
  await start();
  const minted = await (await fetch(`${SERVER}/api/v1/tokens`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'reconnect', access: 'full' }) })).json();
  const token = minted.token;
  const created = await api(token, '/applications', { method: 'POST', body: { company: 'Acme Robotics', role: 'Staff Engineer', status: 'applied', location: null, jobUrl: null, companyDomain: null, notes: null, appliedAt: '2026-12-01T12:00:00.000Z' } });

  const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ['--no-sandbox'] });
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 })).newPage();
  page.on('pageerror', (e) => console.log('  pageerror', String(e).slice(0, 200)));
  const t0 = Date.now();
  page.on('request', (r) => { if (r.url().includes('/events')) console.log(`  [${Date.now() - t0} ms] GET /events`); });
  page.on('requestfailed', (r) => { if (r.url().includes('/events')) console.log(`  [${Date.now() - t0} ms] /events failed: ${r.failure()?.errorText}`); });
  const t = (id) => page.locator(`[data-testid="${id}"]`).first();
  const count = (id) => page.locator(`[data-testid="${id}"]`).count();
  const waitCount = async (id, n, ms, what) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      if ((await count(id)) === n) return Date.now();
      await sleep(100);
    }
    throw new Error(`${what}: ${id} count never reached ${n}`);
  };
  const checks = [];
  const check = (name, ok) => { checks.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}`); };
  let failed = false;
  try {
    await page.goto(URL);
    await t('open-settings').click({ timeout: 20000 });
    await t('open-connect').click();
    await t('server').fill(SERVER);
    await t('token').fill(token);
    await t('connect-save').click();
    await t('connect-save').waitFor({ state: 'detached', timeout: 8000 });
    await page.getByText('Back', { exact: true }).filter({ visible: true }).last().click();
    await page.locator('[data-testid="app-' + created.id + '"]').first().waitFor({ timeout: 10000 });
    await page.locator('[data-testid="app-' + created.id + '"]').first().click();
    await t('status-applied').waitFor({ timeout: 8000 });
    await sleep(1500);
    check('quiet while the feed is up', (await count('reconnecting')) + (await count('detail-reconnecting')) === 0);

    const downAt = Date.now();
    await stop();
    await waitCount('detail-reconnecting', 1, 8000, 'server killed');
    check(`"Reconnecting…" shows within ${Date.now() - downAt} ms of the kill`, (await t('detail-reconnecting').innerText()).trim() === 'Reconnecting…');
    await page.screenshot({ path: `${SHOTS}/reconnecting.png` });

    // Down long enough for several retries; the retries must back off, not hammer.
    await sleep(12000);
    await start();
    const upAt = Date.now();
    // The restarted server has the same database; change status while the app may still be backing off.
    await api(token, `/applications/${created.id}/status`, { method: 'PUT', body: { status: 'interviewing' } });
    const changed = await api(token, `/applications/${created.id}`);
    console.log('  server says status:', changed && changed.status);
    await waitCount('detail-reconnecting', 0, 45000, 'server back');
    console.log(`  banner cleared ${Date.now() - upAt} ms after the server came back`);
    check('"Reconnecting…" clears once the feed reopens', (await count('detail-reconnecting')) === 0);
    await t('status-interviewing').locator('[data-testid="status-current"]').waitFor({ timeout: 8000 }).catch(() => {});
    check('the detail shows the status changed during the gap', (await count('status-current')) > 0 && (await t('status-interviewing').locator('[data-testid="status-current"]').count()) === 1);

    // And live updates work again after the reconnect.
    await api(token, `/applications/${created.id}/status`, { method: 'PUT', body: { status: 'offer' } });
    await sleep(1500);
    check('a later change arrives live', (await t('status-offer').locator('[data-testid="status-current"]').count()) === 1);
    await page.screenshot({ path: `${SHOTS}/reconnected.png` });
  } catch (e) {
    failed = true;
    console.log('FAIL', String(e.message || e).split('\n')[0]);
    await page.screenshot({ path: `${SHOTS}/reconnect-fail.png` }).catch(() => {});
  } finally {
    await browser.close();
    await stop();
  }
  process.exit(failed || checks.includes(false) ? 1 : 0);
})();
