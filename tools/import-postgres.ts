/* oxlint-disable no-console -- a command-line script; its output is the point. */

// Copies everything from the old Postgres database into a new SQLite file.
// Run it through tools/import-postgres.sh (`bun run import:postgres`), which
// starts the old Postgres from its Docker volume and stops it afterwards.
//
//   bun tools/import-postgres.ts <postgres-url> [sqlite-path]
//
// Refuses to write into a database that already has data, so running it
// twice can't duplicate anything. All rows go in one transaction: either
// everything is copied or nothing is.

import { createClient } from '@libsql/client'
import type { InStatement } from '@libsql/client'
import { Client, types } from 'pg'

import { databasePath, migrateDatabase } from '../server/migrate'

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
    throw new Error('Usage: bun tools/import-postgres.ts <postgres-url> [sqlite-path]')
  }

  await migrateDatabase(path)
  const sqlite = createClient({ url: `file:${path}` })
  const pg = new Client({ connectionString: url })
  await pg.connect()
  try {
    const existing = await sqlite.execute('select count(*) as n from users')
    if (Number(existing.rows[0]?.n) > 0) {
      throw new Error(`${path} already has data. Move it aside first if you want to import again.`)
    }

    const statements: Array<InStatement> = []
    const expected = new Map<string, number>()
    for (const table of TABLES) {
      const pgColumns = await pg.query<{ column_name: string }>(
        `select column_name from information_schema.columns where table_schema = 'public' and table_name = $1`,
        [table],
      )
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
    console.log(`Imported into ${path}.`)
  } finally {
    sqlite.close()
    await pg.end()
  }
}

try {
  await main()
} catch (error) {
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
}
