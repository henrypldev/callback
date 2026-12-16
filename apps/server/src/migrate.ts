/* oxlint-disable no-console -- a command-line script; its output is the point. */

// Applies pending migrations to the SQLite file at DATABASE_PATH, creating
// it if needed. Idempotent: already-applied ones are skipped. Used by the
// production server on start (main.ts) and by `bun run db:migrate`.
// (drizzle-kit's own `migrate` hides the database's error message behind
// its spinner, so we don't use it.)

import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import { createClient } from '@libsql/client'
import { drizzle } from 'drizzle-orm/libsql'
import { migrate } from 'drizzle-orm/libsql/migrator'
import { Schema } from 'effect'

import { databasePath } from './config'

const migrationsFolder = join(import.meta.dirname, '..', 'migrations')

const Journal = Schema.fromJsonString(
  Schema.Struct({
    version: Schema.String,
    dialect: Schema.String,
    entries: Schema.Array(
      Schema.Struct({
        idx: Schema.Number,
        version: Schema.String,
        when: Schema.Number,
        tag: Schema.String,
        breakpoints: Schema.Boolean,
      }),
    ),
  }),
)

/** The migrations folder as it was at `tag`: the same SQL, a journal that stops there. */
export function migrationsUpTo(tag: string) {
  const dir = mkdtempSync(join(tmpdir(), 'migrations-'))
  cpSync(migrationsFolder, dir, { recursive: true })
  const journalPath = join(dir, 'meta', '_journal.json')
  const journal = Schema.decodeUnknownSync(Journal)(readFileSync(journalPath, 'utf8'))
  const end = journal.entries.findIndex((e) => e.tag === tag)
  if (end === -1) {
    throw new Error(`No migration ${tag}`)
  }
  writeFileSync(journalPath, JSON.stringify({ ...journal, entries: journal.entries.slice(0, end + 1) }))
  return dir
}

export async function migrateDatabase(path = databasePath(), folder = migrationsFolder) {
  mkdirSync(dirname(path), { recursive: true })
  const client = createClient({ url: `file:${path}`, timeout: 5000 })
  try {
    await client.execute('PRAGMA journal_mode = WAL')
    await migrate(drizzle(client), { migrationsFolder: folder })
  } catch (error) {
    // Drizzle wraps the driver's error ("Failed query: …"); the cause says why.
    const root = error instanceof Error && error.cause instanceof Error ? error.cause : error
    const reason = root instanceof Error ? root.message : String(root)
    throw new Error(`Could not migrate ${path}: ${reason}`, { cause: error })
  } finally {
    client.close()
  }
}

if (import.meta.main) {
  try {
    await migrateDatabase()
    console.log(`${databasePath()} is up to date.`)
  } catch (error) {
    console.error(error instanceof Error ? error.message : error)
    process.exit(1)
  }
}
