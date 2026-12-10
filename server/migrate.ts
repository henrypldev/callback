/* oxlint-disable no-console -- a command-line script; its output is the point. */

// Applies pending migrations to the SQLite file at DATABASE_PATH, creating
// it if needed. Idempotent: already-applied ones are skipped. Used by the
// production server on start (server/main.ts) and by `bun run db:migrate`.
// (drizzle-kit's own `migrate` hides the database's error message behind
// its spinner, so we don't use it.)

import { mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'

import { createClient } from '@libsql/client'
import { drizzle } from 'drizzle-orm/libsql'
import { migrate } from 'drizzle-orm/libsql/migrator'

const migrationsFolder = join(import.meta.dirname, '..', 'migrations')

/** Same default as src/server/config.ts, which this file can't import (the Docker image ships only server/). */
export const databasePath = () => process.env.DATABASE_PATH?.trim() || 'data/dev.db'

export async function migrateDatabase(path = databasePath()) {
  mkdirSync(dirname(path), { recursive: true })
  const client = createClient({ url: `file:${path}`, timeout: 5000 })
  try {
    await client.execute('PRAGMA journal_mode = WAL')
    await migrate(drizzle(client), { migrationsFolder })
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
