import { sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/node-postgres'
import { Layer } from 'effect'
import { Client } from 'pg'
import { describe, it } from 'vitest'
import { storeContract } from '../contract'
import { Store } from '../Store'
import { makePostgresStore } from '.'
import * as schema from './schema'

// Runs against a real Postgres when TEST_DATABASE_URL is set (migrate it
// first with `DATABASE_URL=$TEST_DATABASE_URL bun run db:migrate`).
const url = process.env.TEST_DATABASE_URL

if (url) {
  storeContract('postgres', async () => {
    const client = new Client({ connectionString: url })
    await client.connect()
    const db = drizzle(client, { schema })
    return {
      layer: Layer.succeed(Store, Store.of(makePostgresStore(db))),
      reset: async () => {
        await db.execute(sql`truncate applications, interviews, emails, status_events cascade`)
      },
      close: () => client.end(),
    }
  })
} else {
  describe.skip('Store contract: postgres (set TEST_DATABASE_URL)', () => it('skipped', () => {}))
}
