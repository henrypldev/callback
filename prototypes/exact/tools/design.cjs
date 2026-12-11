// Drives the v0.5 screens of the Exact web build at phone size against a tracker
// seeded by tools/seed-demo.ts, checks the server's state after each action, and
// saves a screenshot of each screen.
//
//   DATABASE_PATH=/tmp/demo.db bun tools/seed-demo.ts            (from the repository root)
//   DATABASE_PATH=/tmp/demo.db PORT=4200 BACKGROUND_SYNC=off bun apps/server/src/main.ts
//   bun exact.mjs web --port 8765                                (from prototypes/exact)
//   SERVER=http://localhost:4200 TOKEN=<the seed's phone token> CHROME=/path/to/chrome \
//     PLAYWRIGHT=/path/to/node_modules/playwright SHOTS=/tmp/shots node tools/design.cjs
//
// It answers a question, undoes a change and flips a rule, so it needs a freshly
// seeded database each run.

const fs = require('node:fs');
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');

const URL = process.env.EXACT_URL || 'http://127.0.0.1:8765/';
const SERVER = process.env.SERVER || 'http://localhost:4200';
const TOKEN = process.env.TOKEN;
const SHOTS = (process.env.SHOTS || '/tmp/exact-design').replace(/\/+$/, '');
fs.mkdirSync(SHOTS, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const api = async (path, { method = 'GET', body } = {}) => {
  const res = await fetch(`${SERVER}/api/v1${path}`, {
    method,
    headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return text ? JSON.parse(text) : null;
};
const appNamed = async (company) => (await api('/applications')).find((a) => a.company === company);

const results = [];
let page;
const t = (id) => `[data-testid="${id}"]`;
const visible = (id) => page.locator(t(id)).filter({ visible: true }).first();
const tap = async (id) => {
  await visible(id).click({ timeout: 8000 });
  await sleep(400);
};
const waitText = async (id, want, ms = 8000) => {
  const end = Date.now() + ms;
  let got = '';
  while (Date.now() < end) {
    got = (await visible(id).innerText({ timeout: 500 }).catch(() => '')).trim();
    if (typeof want === 'string' ? got === want : want.test(got)) return got;
    await sleep(150);
  }
  throw new Error(`${id}: wanted ${want}, saw "${got}"`);
};
const waitUntil = async (what, check, ms = 8000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await check()) return;
    await sleep(200);
  }
  throw new Error(`timed out: ${what}`);
};
const shot = async (name) => {
  await page.mouse.move(0, 0); // no hover left on the last control tapped
  await sleep(500);
  await page.screenshot({ path: `${SHOTS}/${name}.png` });
};
// Scrolls the shown screen's list so `id` is at the top, for a screenshot further down.
const scrollTo = async (id) => {
  await visible(id).evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await sleep(300);
};
const assert = (cond, message) => {
  if (!cond) throw new Error(message);
};

async function step(name, fn) {
  try {
    await fn();
    results.push([true, name]);
    console.log(`PASS ${name}`);
  } catch (e) {
    results.push([false, name]);
    console.log(`FAIL ${name}\n     ${String(e.message || e).split('\n')[0]}`);
    await page.screenshot({ path: `${SHOTS}/fail-${results.length}.png` }).catch(() => {});
  }
}

async function main() {
  const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ['--no-sandbox'] });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  page = await context.newPage();
  page.on('pageerror', (e) => console.log('  pageerror', String(e).slice(0, 200)));
  await page.goto(URL);

  await step('before connecting, the welcome makes its three promises', async () => {
    await waitText('welcome-title', 'Your job search, kept by your inbox.');
    assert(!(await visible('tabs').isVisible().catch(() => false)), 'the tab bar shows before connecting');
    await shot('01-welcome');
  });

  await step('a device token connects, and Home greets with what needs you', async () => {
    await tap('connect-first');
    await page.locator(t('server')).fill(SERVER);
    await page.locator(t('token')).fill(TOKEN);
    await tap('connect-save');
    const questions = await api('/questions');
    await waitText('needs-you', `${questions.length === 2 ? 'Two things need' : `${questions.length} things need`} you`);
    await waitText('greeting', /^Good (morning|afternoon|evening)$/);
    await shot('02-home');
  });

  await step('Review opens the question with its email, and Yes moves Linear to Talking', async () => {
    const question = (await api('/questions')).find((q) => q.company === 'Linear');
    assert(question, 'the seed has no question about Linear');
    await tap(`review-${question.id}`);
    await waitText('review-text', question.text);
    await waitText('quote-hit', question.evidence.hit);
    await waitText('answer-yes', 'Yes, move to Talking');
    await waitText('answer-no', 'No, keep as Applied');
    await shot('03-review');
    await tap('answer-yes');
    await waitUntil('the question is answered on the server', async () => !(await api('/questions')).some((q) => q.id === question.id));
    const linear = await appNamed('Linear');
    assert(linear.status === 'interviewing', `Linear is ${linear.status}`);
    assert(linear.interviews.some((r) => r.kind === 'recruiter_screen'), 'no recruiter screen was added');
    await waitText('needs-you', 'One thing needs you');
    await shot('04-home-answered');
  });

  await step('Applications groups the pipeline, and a segment narrows it', async () => {
    await tap('tab-applications');
    const apps = await api('/applications');
    const talking = apps.filter((a) => a.status === 'interviewing').length;
    await waitText('group-talking', `Talking · ${talking}`);
    await shot('05-applications');
    await tap('segment-closed');
    const closed = apps.filter((a) => a.status === 'rejected' || a.status === 'withdrawn').length;
    await waitText('group-closed', `Closed · ${closed}`);
    assert(!(await visible('group-talking').isVisible().catch(() => false)), 'Talking still shows under Closed');
    await shot('06-applications-closed');
    await tap('segment-all');
  });

  await step('an application opens with its next round, prep notes by author and history by actor', async () => {
    const figma = await appNamed('Figma');
    await tap(`app-${figma.id}`);
    await waitText('detail-title', 'Figma');
    await waitText('next-title', 'Technical round');
    const detail = await api(`/applications/${figma.id}`);
    const note = detail.prepNotes[0];
    await waitText(`prep-${note.id}`, /by Claude/);
    await shot('07-application');
    await scrollTo('follow-up');
    await shot('08-application-prep');
    await scrollTo(`history-${detail.activity[0].id}`);
    await shot('09-application-history');
    await tap('open-emails');
    await waitText('emails-title', 'Figma emails');
    await shot('10-application-emails');
    await page.goBack();
    await sleep(400);
  });

  await step('Activity filters by who made the change', async () => {
    await tap('tab-activity');
    await waitText('who-everyone', 'Everyone');
    await shot('11-activity');
    await tap('who-Claude');
    const page1 = await api('/activity?limit=100');
    const notClaude = page1.entries.find((e) => !(e.actor.kind === 'agent' && e.actor.name === 'Claude'));
    const claude = page1.entries.find((e) => e.actor.kind === 'agent' && e.actor.name === 'Claude');
    await visible(`entry-${claude.id}`).waitFor({ timeout: 5000 });
    assert((await page.locator(t(`entry-${notClaude.id}`)).filter({ visible: true }).count()) === 0, 'a change by someone else still shows');
    await shot('12-activity-claude');
    await tap('who-inbox');
    const inbox = page1.entries.find((e) => e.actor.kind === 'inbox');
    await visible(`entry-${inbox.id}`).waitFor({ timeout: 5000 });
    assert((await page.locator(t(`entry-${claude.id}`)).filter({ visible: true }).count()) === 0, 'Claude’s change shows under Inbox');
    await tap('who-everyone');
  });

  await step('the Stripe rejection opens its quote, and Undo puts Stripe back to Applied', async () => {
    const page1 = await api('/activity?limit=100');
    const closed = page1.entries.find((e) => e.company === 'Stripe' && e.change.kind === 'status' && e.change.to === 'rejected');
    assert(closed && closed.undoable, 'the seed has no undoable Stripe rejection');
    await tap(`entry-${closed.id}`);
    await waitText('why-title', 'Why Stripe was closed');
    await waitText('quote-hit', closed.evidence.hit);
    await shot('13-activity-why');
    await tap(`undo-${closed.id}`);
    await waitUntil('Stripe is applied again', async () => (await appNamed('Stripe')).status === 'applied');
    const after = (await api('/activity?limit=100')).entries.find((e) => e.id === closed.id);
    assert(after.undoneAt !== null, 'the entry is not marked undone');
    await waitText(`entry-${closed.id}`, /undone/);
    await shot('14-activity-undone');
  });

  await step('Agents shows the built-in agent, the connected agents and their rules; a switch saves a rule', async () => {
    await tap('tab-agents');
    const status = await api('/agent');
    await waitText('callback-status', status.available ? `Runs on ${status.model}` : status.reason);
    await shot('15-agents');
    const before = (await api('/preferences')).agents.markOffers;
    await scrollTo('rule-applications');
    await visible('rule-offers').click();
    await waitUntil('markOffers flipped on the server', async () => (await api('/preferences')).agents.markOffers === !before);
    await shot('16-agents-rules');
    await scrollTo('mcp-url');
    await waitText('mcp-url', `${SERVER}/mcp`);
    await shot('17-agents-connect');
  });

  await step('Settings keeps the mailbox, import, tokens and what the inbox tracks', async () => {
    await tap('tab-home');
    await tap('open-settings');
    await waitText('settings-title', 'Settings');
    await visible('inbox-offers').waitFor({ timeout: 5000 });
    await shot('18-settings');
  });

  await browser.close();
  const failed = results.filter(([ok]) => !ok).length;
  console.log(`\n${results.length - failed}/${results.length} passed; screenshots in ${SHOTS}`);
  process.exit(failed ? 1 : 0);
}

main();
