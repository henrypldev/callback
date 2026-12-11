/* oxlint-disable no-console -- a command-line script; its output is the point. */

// Drives the built web app in Chromium against a freshly seeded server and
// saves screenshots, the way a person would use it. Each step checks what
// the page shows afterwards, so a broken flow fails the run instead of
// producing a pretty picture of an error.
//
//   bun run build
//   node tools/drive-web.mjs [out-dir]      (default /tmp/callback-shots)
//
// Needs Playwright with Chromium (a global install works: the script falls
// back to `npm root -g`). It starts its own server on PORT (default 4100)
// with a throwaway database at /tmp/drive-web.db, twice:
//   1. without ANTHROPIC_API_KEY: the built-in agent shows as unavailable;
//   2. with ANTHROPIC_API_KEY=sk-ant-fake: available, and a run fails on auth.
//
// Demo-only shortcuts, so the pages look like a real account mid-search:
//   - IMAP_USER/IMAP_PASSWORD are placeholders and BACKGROUND_SYNC is off, so
//     the server never logs in; the mailbox row's scan counters are written
//     straight into SQLite (412 read, 38 matched).
//   - On the onboarding page, POST /mailbox/sync is answered in the browser
//     with "skipped" (the background sync holds the mailbox), because a real
//     sync would fail to log in with the placeholder password.

import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'

const require = createRequire(import.meta.url)
const loadPlaywright = () => {
  try {
    return require('playwright')
  } catch {
    const globalRoot = execFileSync('npm', ['root', '-g'], { encoding: 'utf8' }).trim()
    return require(join(globalRoot, 'playwright'))
  }
}
const { chromium } = loadPlaywright()

const root = new URL('..', import.meta.url).pathname
const out = process.argv[2] ?? '/tmp/callback-shots'
const port = Number(process.env.PORT ?? 4100)
const base = `http://localhost:${port}`
const db = '/tmp/drive-web.db'
mkdirSync(out, { recursive: true })

const sql = (statement) =>
  execFileSync(
    'bun',
    [
      '-e',
      `import { Database } from 'bun:sqlite'; new Database(${JSON.stringify(db)}).run(${JSON.stringify(statement)})`,
    ],
    { cwd: root },
  )

function seed() {
  for (const suffix of ['', '-wal', '-shm']) {
    rmSync(db + suffix, { force: true })
  }
  execFileSync('bun', ['tools/seed-demo.ts'], {
    cwd: root,
    env: { ...process.env, DATABASE_PATH: db },
    stdio: 'inherit',
  })
}

/** The mailbox as a caught-up inbox that has read 412 emails, last checked 7 minutes ago. */
const caughtUp = () =>
  sql(
    `update mailboxes set start_date = ${Date.now() - 180 * 86_400_000}, cursor = ${Date.now() - 3_600_000},
     last_uid = 9120, remaining = 0, scanned = 412, matched = 38, last_synced_at = ${Date.now() - 7 * 60_000}`,
  )
/** The same mailbox a third of the way through its first scan. */
const midScan = () => sql(`update mailboxes set last_uid = null, remaining = 820, scanned = 412`)

async function startServer(extra = {}) {
  const server = spawn('bun', ['apps/server/src/main.ts'], {
    cwd: root,
    env: {
      ...process.env,
      DATABASE_PATH: db,
      PORT: String(port),
      BACKGROUND_SYNC: 'off',
      IMAP_USER: 'demo@gmail.com',
      IMAP_PASSWORD: 'not-a-real-password',
      ANTHROPIC_API_KEY: '',
      CLAUDE_CODE_OAUTH_TOKEN: '',
      ...extra,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let log = ''
  server.stdout.on('data', (d) => (log += d))
  server.stderr.on('data', (d) => (log += d))
  for (let i = 0; i < 60; i++) {
    try {
      if ((await fetch(`${base}/api/v1/viewer`)).ok) {
        return server
      }
    } catch {
      // not listening yet
    }
    await new Promise((r) => {
      setTimeout(r, 250)
    })
  }
  server.kill()
  throw new Error(`server did not start:\n${log}`)
}

const stop = (server) =>
  new Promise((resolve) => {
    server.once('exit', resolve)
    server.kill()
  })

function check(condition, message) {
  if (!condition) {
    throw new Error(`check failed: ${message}`)
  }
  console.log(`  ok  ${message}`)
}

async function newPage(browser, width, { dark = false } = {}) {
  const context = await browser.newContext({
    viewport: { width, height: width < 600 ? 844 : 960 },
    deviceScaleFactor: 2,
    colorScheme: dark ? 'dark' : 'light',
  })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  page.errors = errors
  return page
}

const shots = []
async function shot(page, name, { full = true } = {}) {
  await page.waitForTimeout(500) // let entrance motion finish
  const path = join(out, `${name}.png`)
  const viewport = page.viewportSize()
  if (full) {
    // A fullPage capture leaves the sticky sidebar wherever the scroll ended;
    // a viewport as tall as the page shows it the way it sits at the top.
    const height = await page.evaluate(() => document.documentElement.scrollHeight)
    await page.setViewportSize({ width: viewport.width, height: Math.max(height, viewport.height) })
    await page.waitForTimeout(200)
  }
  await page.screenshot({ path })
  await page.setViewportSize(viewport)
  shots.push(path)
  console.log(`  shot ${path}`)
}

const go = async (page, path) => {
  await page.goto(base + path, { waitUntil: 'networkidle' })
}

async function desktop(browser) {
  const page = await newPage(browser, 1440)

  console.log('Home: answer a question')
  await go(page, '/')
  const needs = page.locator('section[aria-labelledby="needs-heading"]')
  const before = await needs.locator('li').count()
  check(before > 0, `Needs you shows ${before} questions`)
  await shot(page, '01-home-1440')
  const answer = needs.getByRole('button').nth(1)
  const label = await answer.getAttribute('aria-label')
  await answer.click()
  await needs.getByRole('status', { name: /^Answered/ }).waitFor()
  await page.waitForFunction((n) => document.querySelectorAll('.cb-question').length === n, before - 1)
  check(true, `answered "${label}"; ${before - 1} left`)
  await shot(page, '02-home-answered-1440')

  console.log('Applications')
  await go(page, '/applications')
  check((await page.getByRole('table').count()) > 0, 'grouped tables render')
  await shot(page, '03-applications-1440')
  await go(page, '/applications?filter=talking')
  await shot(page, '04-applications-talking-1440')

  console.log('Application detail')
  await go(page, '/applications')
  await page.getByRole('link', { name: /Figma/ }).first().click()
  await page.getByRole('heading', { level: 1, name: 'Product Engineer' }).waitFor()
  check(await page.getByText('Add to calendar').isVisible(), 'next interview has Add to calendar')
  await shot(page, '05-detail-1440')

  console.log('Activity: filter, then undo')
  await go(page, '/activity')
  await page
    .getByRole('navigation', { name: 'Filter by who made the change' })
    .getByRole('link', { name: 'Claude' })
    .click()
  await page.waitForURL(/who=agent/)
  const metas = await page.locator('.cb-event p').allTextContents()
  check(
    metas.filter((t) => / by | from /.test(t)).every((t) => !/ by You| from your inbox/.test(t)),
    'Claude filter hides your and the inbox’s changes',
  )
  await shot(page, '06-activity-claude-1440')
  await go(page, '/activity')
  const undo = page.getByRole('button', { name: /^Undo: / }).first()
  const undoLabel = await undo.getAttribute('aria-label')
  await undo.click()
  await page.waitForFunction(
    (name) => ![...document.querySelectorAll('button')].some((b) => b.getAttribute('aria-label') === name),
    undoLabel,
  )
  check(true, `undid "${undoLabel?.slice(6)}"`)
  await shot(page, '07-activity-undone-1440')

  console.log('Search')
  await go(page, '/')
  await page.keyboard.press('Control+k')
  const input = page.getByRole('combobox', { name: 'Search applications, emails and actions' })
  await input.waitFor()
  await input.fill('stripe')
  await page
    .getByRole('option', { name: /Stripe/ })
    .first()
    .waitFor()
  await page.waitForTimeout(400) // server email results
  check(true, 'search finds Stripe')
  await shot(page, '08-search-1440', { full: false })
  await page.keyboard.press('Escape')

  console.log('Agents: toggle a rule')
  await go(page, '/agents')
  const offers = page.getByRole('switch', { name: 'Mark offers' })
  const was = (await offers.getAttribute('aria-checked')) === 'true'
  await offers.click()
  await page.waitForTimeout(500)
  await go(page, '/agents')
  check(
    (await page.getByRole('switch', { name: 'Mark offers' }).getAttribute('aria-checked')) === String(!was),
    `Mark offers is ${was ? 'off' : 'on'} after a reload`,
  )
  check(await page.getByText('Set ANTHROPIC_API_KEY').first().isVisible(), 'built-in agent explains why it is off')
  await shot(page, '09-agents-1440')

  console.log('Settings: pause the inbox')
  await go(page, '/settings')
  await page.getByRole('button', { name: 'Pause' }).click()
  await page.getByRole('button', { name: 'Resume' }).waitFor()
  check(await page.getByText('Paused', { exact: true }).isVisible(), 'inbox shows Paused')
  await shot(page, '10-settings-paused-1440')
  await page.getByRole('button', { name: 'Resume' }).click()
  await page.getByRole('button', { name: 'Pause' }).waitFor()

  console.log('Settings: dark theme')
  await page.getByRole('radio', { name: 'Dark' }).click()
  check((await page.locator('html').getAttribute('data-theme')) === 'dark', 'theme is dark')
  await go(page, '/')
  check((await page.locator('html').getAttribute('data-theme')) === 'dark', 'dark survives a reload')
  await shot(page, '11-home-dark-1440')
  await go(page, '/agents')
  await shot(page, '12-agents-dark-1440')
  await page.evaluate(() => localStorage.removeItem('callback-theme'))

  console.log('Onboarding: first scan')
  midScan()
  await page.route('**/api/v1/mailbox/sync', async (route) => {
    const viewer = await (await fetch(`${base}/api/v1/viewer`)).json()
    await route.fulfill({ json: { step: { kind: 'skipped' }, mailbox: viewer.mailbox } })
  })
  await go(page, '/onboarding')
  check(await page.getByText('Just found').isVisible(), 'first scan lists what it found')
  await shot(page, '13-onboarding-scan-1440')
  await page.getByRole('button', { name: 'Continue' }).click()
  await shot(page, '14-onboarding-agent-1440')
  await page.unroute('**/api/v1/mailbox/sync')
  caughtUp()

  check(page.errors.length === 0, `no page errors${page.errors.length ? `: ${page.errors.join(' | ')}` : ''}`)
  await page.context().close()
}

async function phone(browser) {
  console.log('Phone, 390 wide')
  const page = await newPage(browser, 390)
  for (const [name, path] of [
    ['15-home-390', '/'],
    ['16-applications-390', '/applications'],
    ['18-activity-390', '/activity'],
    ['19-agents-390', '/agents'],
  ]) {
    await go(page, path)
    await shot(page, name)
    if (path === '/applications') {
      await page.getByRole('link', { name: /Figma/ }).first().click()
      await page.getByRole('heading', { level: 1, name: 'Product Engineer' }).waitFor()
      await shot(page, '17-detail-390')
    }
  }
  check(page.errors.length === 0, 'no page errors on the phone')
  await page.context().close()
}

async function builtinAgent(browser) {
  console.log('Built-in agent with a key the API refuses')
  const page = await newPage(browser, 1440)
  await go(page, '/agents#builtin')
  const run = page.getByRole('button', { name: 'Run Tidy up' })
  check(await run.isEnabled(), 'Run Tidy up is available')
  await run.click()
  await page
    .getByText(/Failed|failed|authentication|invalid/i)
    .first()
    .waitFor({ timeout: 30_000 })
  check(true, 'the run fails and says so')
  await go(page, '/agents#builtin')
  await page.locator('#builtin').scrollIntoViewIfNeeded()
  await shot(page, '20-agents-builtin-failed-1440')
  await go(page, '/applications')
  await page.getByRole('link', { name: /Figma/ }).first().click()
  await page.getByRole('heading', { level: 1, name: 'Product Engineer' }).waitFor()
  await shot(page, '21-detail-agent-jobs-1440')
  await page.context().close()
}

const browser = await chromium.launch()
let server
try {
  seed()
  server = await startServer() // creates the mailbox row for the IMAP account
  caughtUp()
  await desktop(browser)
  await phone(browser)
  await stop(server)
  server = await startServer({ ANTHROPIC_API_KEY: 'sk-ant-fake' })
  caughtUp()
  await builtinAgent(browser)
  console.log(`\n${shots.length} screenshots in ${out}`)
} finally {
  server?.kill()
  await browser.close()
}
