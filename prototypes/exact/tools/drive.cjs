// Drives the Exact web build at phone size against a running tracker server,
// and checks the server's own state after each action.
//
//   SERVER=http://localhost:3921 TOKEN=cbk_… AGENT_TOKEN=cbk_… \
//   CHROME=/path/to/chrome PLAYWRIGHT=/path/to/node_modules/playwright \
//   node tools/drive.cjs [layer…]      (no layers: all of them)
//
// The server must be empty, started with IMAP_USER, IMAP_PASSWORD and an
// IMAP_HOST nothing listens on (so the mailbox exists but can't log in).
// The Exact web build is served by `bun exact.mjs web --port 8765`.

const fs = require('node:fs');
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');

const URL = process.env.EXACT_URL || 'http://127.0.0.1:8765/';
const SERVER = process.env.SERVER || 'http://localhost:3921';
const TOKEN = process.env.TOKEN;
const AGENT_TOKEN = process.env.AGENT_TOKEN;
const SHOTS = process.env.SHOTS || '/tmp/exact-shots';
fs.mkdirSync(SHOTS, { recursive: true });

const results = [];
const current = {};
const api = async (path, { token = TOKEN, method = 'GET', body } = {}) => {
  const res = await fetch(`${SERVER}/api/v1${path}`, {
    method,
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function open() {
  const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ['--no-sandbox'] });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  const page = await context.newPage();
  current.page = page;
  page.on('pageerror', (e) => console.log('  pageerror', String(e).slice(0, 200)));
  await page.goto(URL);
  const t = (id) => `[data-testid="${id}"]`;
  // Tabs keep their stacks mounted, so a testId can also match a hidden screen: act on the shown one.
  const visible = (id) => page.locator(t(id)).filter({ visible: true }).first();
  const ui = {
    page,
    visible,
    count: (selector) => page.locator(selector).filter({ visible: true }).count(),
    back: async () => {
      await page.getByText('Back', { exact: true }).filter({ visible: true }).last().click();
      await sleep(300);
    },
    t,
    tap: async (id) => {
      await visible(id).click({ timeout: 8000 });
      await sleep(250);
    },
    type: async (id, value) => {
      await visible(id).fill(value, { timeout: 8000 });
      await sleep(150);
    },
    choose: async (id, value) => {
      await visible(id).selectOption(value, { timeout: 8000 });
      await sleep(200);
    },
    text: async (id) => (await visible(id).innerText({ timeout: 8000 })).trim(),
    has: async (id) => (await page.locator(t(id)).filter({ visible: true }).count()) > 0,
    waitFor: async (id, ms = 8000) => visible(id).waitFor({ timeout: ms }),
    waitGone: async (id, ms = 8000) => page.locator(t(id)).filter({ visible: true }).first().waitFor({ state: 'detached', timeout: ms }),
    waitText: async (id, want, ms = 8000) => {
      const end = Date.now() + ms;
      let got = '';
      while (Date.now() < end) {
        got = (await visible(id).innerText({ timeout: 500 }).catch(() => '')).trim();
        if (typeof want === 'string' ? got === want : want.test(got)) return got;
        await sleep(150);
      }
      throw new Error(`${id}: wanted ${want}, saw "${got}"`);
    },
    shot: (name) => page.screenshot({ path: `${SHOTS}/${name}.png` }),
    body: () => page.evaluate(() => document.body.innerText),
  };
  return { browser, ui };
}

// From Home: the gear opens Settings, whose Server row opens the connect sheet. Back out to Home afterwards.
async function connect(ui, token = TOKEN) {
  const viaSettings = await ui.has('open-settings');
  if (viaSettings) await ui.tap('open-settings');
  await ui.tap('open-connect');
  await ui.type('server', SERVER);
  await ui.type('token', token);
  await ui.tap('connect-save');
  await ui.waitGone('connect-save');
  if (viaSettings) {
    await ui.back();
  }
}

async function step(name, fn) {
  try {
    await fn();
    results.push([true, name]);
    console.log(`PASS ${name}`);
  } catch (e) {
    results.push([false, name]);
    console.log(`FAIL ${name}\n     ${String(e.message || e).split('\n')[0]}`);
    if (current.page) await current.page.screenshot({ path: `${SHOTS}/fail-${results.length}.png` }).catch(() => {});
  }
}

const assert = (cond, message) => {
  if (!cond) throw new Error(message);
};
const eq = (got, want, what) => assert(JSON.stringify(got) === JSON.stringify(want), `${what}: wanted ${JSON.stringify(want)}, got ${JSON.stringify(got)}`);

async function main() {
  const layers = require('./layers.cjs');
  const wanted = process.argv.slice(2);
  const { browser, ui } = await open();
  const ctx = { ui, api, step, assert, eq, sleep, connect, SERVER, TOKEN, AGENT_TOKEN, open };
  try {
    for (const [name, run] of Object.entries(layers)) {
      if (wanted.length && !wanted.includes(name)) continue;
      console.log(`\n== ${name}`);
      await run(ctx);
    }
  } finally {
    await browser.close();
  }
  const failed = results.filter(([ok]) => !ok).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
}

main();
