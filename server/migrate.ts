/* oxlint-disable no-console -- a command-line script; its output is the point. */

// Applies pending migrations to DATABASE_URL. Idempotent: already-applied
// ones are skipped. Used by the production server on start (server/main.ts)
// and by `bun run db:migrate`. (drizzle-kit's own `migrate` hides the
// database's error message behind its spinner, so we don't use it.)

import { join } from 'node:path'

import { drizzle } from 'drizzle-orm/node-postgres'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import { Pool } from 'pg'

const migrationsFolder = join(import.meta.dir, '..', 'migrations/postgres')

/** Where we're connecting, without the password, for error messages. */
function describe(url: string) {
  try {
    const u = new URL(url)
    return `${u.username || '(no user)'}@${u.hostname}:${u.port || 5432}${u.pathname}`
  } catch {
    return '(unparseable DATABASE_URL)'
  }
}

export async function migrateDatabase(url = process.env.DATABASE_URL) {
  if (!url) {
    throw new Error('DATABASE_URL is not set. See .env.example.')
  }
  const pool = new Pool({ connectionString: url, max: 1, connectionTimeoutMillis: 10_000 })
  try {
    await migrate(drizzle(pool), { migrationsFolder })
  } catch (error) {
    // Drizzle wraps the driver's error ("Failed query: …"); the cause says why.
    const root = error instanceof Error && error.cause instanceof Error ? error.cause : error
    const reason = root instanceof Error ? root.message : String(root)
    throw new Error(`Could not migrate ${describe(url)}: ${reason}`, { cause: error })
  } finally {
    await pool.end()
  }
}

if (import.meta.main) {
  try {
    await migrateDatabase()
    console.log('Database is up to date.')
  } catch (error) {
    console.error(error instanceof Error ? error.message : error)
    process.exit(1)
  }
}
