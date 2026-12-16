/* oxlint-disable no-console -- the process entry point; its lines are the service's log. */

// Entry of the compiled server, ~/.callback/bin/callback-server, built by
// tools/build-server.ts with `bun build --compile`. It carries the server,
// the web app's server half and the migrations; the web app's static files
// stay a folder next to it (WEB_ROOT), which it serves.

import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import migrations from 'callback:migrations'

import { migrateDatabase } from './migrate'
import { serve } from './serve'
import { startTailnet } from './tailnet'

/** The embedded migrations, written out for drizzle's migrator, which reads a folder. */
function migrationsFolder() {
  const dir = mkdtempSync(join(tmpdir(), 'callback-migrations-'))
  for (const [name, text] of Object.entries(migrations)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true })
    writeFileSync(join(dir, name), text)
  }
  return dir
}

/**
 * The built-in agent runs Claude Code. On a checkout the Agent SDK brings its own copy; this
 * binary uses the one you installed and signed in to, found on the PATH or where its installer puts it.
 */
function findClaude() {
  const candidates = [join(homedir(), '.local/bin/claude'), join(homedir(), '.claude/local/claude')]
  return Bun.which('claude') ?? candidates.find((path) => existsSync(path))
}

const claude = findClaude()
if (claude && !process.env.CLAUDE_CODE_PATH) {
  process.env.CLAUDE_CODE_PATH = claude
}

await migrateDatabase(undefined, migrationsFolder())
console.log('Database is up to date.')

// Loaded only now: its module starts the mailbox sync and the agent, which need the migrated database.
const { default: app } = await import('callback:web-server')
const server = serve(app, process.env.WEB_ROOT ?? join(dirname(process.execPath), '../web'))
startTailnet(server.port ?? 3000)
