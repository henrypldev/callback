import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { createClient } from '@libsql/client'
import { drizzle } from 'drizzle-orm/libsql'
import { migrate } from 'drizzle-orm/libsql/migrator'
import { Effect, Layer, Schema } from 'effect'
import { expect, it } from 'vitest'

import { makeSqliteStore, openDatabase } from '.'
import { migrateDatabase } from '../../migrate'
import { Store } from '../Store'

const migrations = join(import.meta.dirname, '..', '..', '..', 'migrations')

const Entry = Schema.Struct({
  idx: Schema.Number,
  version: Schema.String,
  when: Schema.Number,
  tag: Schema.String,
  breakpoints: Schema.Boolean,
})
const Journal = Schema.fromJsonString(
  Schema.Struct({ version: Schema.String, dialect: Schema.String, entries: Schema.Array(Entry) }),
)

const at = (iso: string) => new Date(iso).getTime()

/** The migrations folder as it was at `tag`: the same SQL, a journal that stops there. */
function migrationsUpTo(tag: string) {
  const dir = mkdtempSync(join(tmpdir(), 'migrations-'))
  cpSync(migrations, dir, { recursive: true })
  const journalPath = join(dir, 'meta', '_journal.json')
  const journal = Schema.decodeUnknownSync(Journal)(readFileSync(journalPath, 'utf8'))
  const end = journal.entries.findIndex((e) => e.tag === tag)
  writeFileSync(journalPath, JSON.stringify({ ...journal, entries: journal.entries.slice(0, end + 1) }))
  return dir
}

// A database from before the activity log, with history in status_events,
// upgraded in place: every event becomes an activity entry.
it('turns status events into activity when upgrading', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'job-tracker-'))
  mkdirSync(folder, { recursive: true })
  const path = join(folder, 'old.db')
  const client = createClient({ url: `file:${path}` })
  await migrate(drizzle(client), { migrationsFolder: migrationsUpTo('0001_token_access') })
  await client.batch([
    `insert into users (id, email, created_at, updated_at) values ('u1', 'me@x.com', 0, 0)`,
    `insert into applications (id, user_id, company, role, status, source, applied_at, last_activity_at, created_at, updated_at)
       values ('a1', 'u1', 'Acme', 'Engineer', 'rejected', 'manual', 0, 0, 0, 0)`,
    `insert into emails (id, user_id, application_id, provider, provider_message_id, from_address, from_name, subject, snippet, received_at, intent, intent_confidence, created_at)
       values ('e1', 'u1', 'a1', 'inbound', 'm1', 'talent@acme.com', 'Acme Talent', 'Update', 'Sadly no', 0, 'rejection', 0.9, 0)`,
    `insert into status_events (id, application_id, from_status, to_status, source, email_id, created_at)
       values ('s1', 'a1', null, 'applied', 'manual', null, ${at('2026-11-01T00:00:00Z')}),
              ('s2', 'a1', 'applied', 'rejected', 'email', 'e1', ${at('2026-11-05T00:00:00Z')})`,
  ])
  client.close()

  await migrateDatabase(path)
  const { client: upgraded, db } = await openDatabase(path)
  const detail = await Effect.runPromise(
    Effect.gen(function* () {
      return yield* (yield* Store).getApplication('u1', 'a1')
    }).pipe(Effect.provide(Layer.succeed(Store, Store.of(makeSqliteStore(db))))),
  )
  upgraded.close()

  expect(detail.activity).toMatchObject([
    {
      id: 's2',
      at: new Date('2026-11-05T00:00:00Z'),
      actor: { kind: 'inbox' },
      change: { kind: 'status', from: 'applied', to: 'rejected' },
      confidence: 0.9,
      evidence: { emailId: 'e1', from: 'Acme Talent', before: 'Sadly no', hit: '' },
      unread: false,
    },
    { id: 's1', actor: { kind: 'you', via: null }, change: { kind: 'created', status: 'applied' }, evidence: null },
  ])
})
