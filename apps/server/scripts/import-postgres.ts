/* oxlint-disable no-console -- a command-line script; its output is the point. */

// Copies everything from the old Postgres database into a new SQLite file.
// Run it through apps/server/scripts/import-postgres.sh (`bun run import:postgres`), which
// starts the old Postgres from its Docker volume and stops it afterwards.
//
//   bun apps/server/scripts/import-postgres.ts <postgres-url> [sqlite-path]
//
// Refuses to run if the SQLite file already exists, so it can't duplicate
// or overwrite anything. It builds the new database in a temporary file and
// renames it into place only once every row is copied and counted, so a
// failed import leaves nothing behind.

import { existsSync, renameSync, rmSync } from 'node:fs'

import { createClient } from '@libsql/client'
import type { InStatement } from '@libsql/client'
import { Client, types } from 'pg'

import { databasePath } from '../src/config'
import { migrateDatabase, migrationsUpTo } from '../src/migrate'

// Parents before children, so foreign keys hold at every insert.
const TABLES = [
  'users',
  'sessions',
  'agent_tokens',
  'mailboxes',
  'applications',
  'emails',
  'interviews',
  'status_events',
  'company_aliases',
] as const

/**
 * The last SQLite schema with the Postgres version's tables. Rows go in at
 * this point, so later migrations convert them as they would an old SQLite
 * file: 0002 turns status_events into the activity log.
 */
const POSTGRES_SCHEMA = '0001_token_access'

// int8 (mailboxes.last_uid) arrives as a string by default; UIDs fit a JS number.
types.setTypeParser(types.builtins.INT8, Number)

/** A Postgres value as SQLite stores it: timestamps as epoch milliseconds. */
function toSqlite(value: unknown): string | number | null {
  // oxlint-disable-next-line @nkzw/no-instanceof -- `pg` hands timestamps over as Date objects.
  if (value instanceof Date) {
    return value.getTime()
  }
  if (typeof value === 'string' || typeof value === 'number') {
    return value
  }
  if (value === null || value === undefined) {
    return null
  }
  throw new Error(`Unexpected value from Postgres: ${JSON.stringify(value)}`)
}

async function main() {
  const [url, path = databasePath()] = process.argv.slice(2)
  if (!url) {
    throw new Error('Usage: bun apps/server/scripts/import-postgres.ts <postgres-url> [sqlite-path]')
  }

  if (existsSync(path)) {
    throw new Error(`${path} already exists. Move it aside first if you want to import again.`)
  }
  const temp = `${path}.importing`
  const removeTemp = () => {
    for (const file of [temp, `${temp}-wal`, `${temp}-shm`]) {
      rmSync(file, { force: true })
    }
  }
  removeTemp()

  // The password comes from PGPASSWORD (see import-postgres.sh), not the URL.
  const pg = new Client({ connectionString: url })
  await pg.connect()
  await migrateDatabase(temp, migrationsUpTo(POSTGRES_SCHEMA))
  const sqlite = createClient({ url: `file:${temp}` })
  let imported = false
  try {
    const statements: Array<InStatement> = []
    const expected = new Map<string, number>()
    for (const table of TABLES) {
      const pgColumns = await pg.query<{ column_name: string }>(
        `select column_name from information_schema.columns where table_schema = 'public' and table_name = $1`,
        [table],
      )
      if (pgColumns.rows.length === 0 && table === 'users') {
        throw new Error('This Postgres database has no tracker data (no users table).')
      }
      if (pgColumns.rows.length === 0) {
        console.log(`${table}: not in Postgres, skipped`)
        continue
      }
      const have = new Set(pgColumns.rows.map((r) => r.column_name))
      const columns = (await sqlite.execute(`pragma table_info(${table})`)).rows.map((r) => ({
        name: String(r.name),
        required: r.notnull === 1 && r.dflt_value === null,
      }))
      const missing = columns.filter((c) => !have.has(c.name) && c.required)
      if (missing.length) {
        throw new Error(
          `Postgres ${table} has no ${missing.map((c) => c.name).join(', ')}. Run the old app once to migrate it.`,
        )
      }
      const copied = columns.filter((c) => have.has(c.name))
      const names = copied.map((c) => `"${c.name}"`).join(', ')
      const { rows } = await pg.query<Array<unknown>>({ text: `select ${names} from "${table}"`, rowMode: 'array' })
      for (const row of rows) {
        statements.push({
          sql: `insert into "${table}" (${names}) values (${copied.map(() => '?').join(', ')})`,
          args: row.map(toSqlite),
        })
      }
      expected.set(table, rows.length)
    }

    await sqlite.batch(statements, 'write')

    for (const [table, count] of expected) {
      const got = Number((await sqlite.execute(`select count(*) as n from "${table}"`)).rows[0]?.n)
      if (got !== count) {
        throw new Error(`${table}: copied ${got} of ${count} rows`)
      }
      console.log(`${table}: ${count}`)
    }
    sqlite.close()
    await migrateDatabase(temp)
    const migrated = createClient({ url: `file:${temp}` })
    // Fold the WAL into the main file, so renaming that one file moves everything.
    await migrated.execute('PRAGMA wal_checkpoint(TRUNCATE)')
    migrated.close()
    imported = true
  } finally {
    sqlite.close()
    await pg.end()
    if (!imported) {
      removeTemp()
    }
  }
  renameSync(temp, path)
  rmSync(`${temp}-wal`, { force: true })
  rmSync(`${temp}-shm`, { force: true })
  console.log(`Imported into ${path}.`)
}

try {
  await main()
} catch (error) {
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
}
