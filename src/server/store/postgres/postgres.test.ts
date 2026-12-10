import { sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/node-postgres'
import { Layer } from 'effect'
import { Client } from 'pg'

import { makePostgresStore } from '.'
import { storeContract } from '../contract'
import { Store } from '../Store'
import { schema } from './schema'

// Runs against a real Postgres when TEST_DATABASE_URL is set (migrate it
// first with `DATABASE_URL=$TEST_DATABASE_URL bun run db:migrate`).
const url = process.env.TEST_DATABASE_URL

storeContract('postgres', !!url, async () => {
  const client = new Client({ connectionString: url })
  await client.connect()
  const db = drizzle(client, { schema })
  return {
    layer: Layer.succeed(Store, Store.of(makePostgresStore(db))),
    reset: async () => {
      await db.execute(
        sql`truncate users, sessions, agent_tokens, mailboxes, applications, interviews, emails, status_events, company_aliases cascade`,
      )
    },
    close: () => client.end(),
  }
})
