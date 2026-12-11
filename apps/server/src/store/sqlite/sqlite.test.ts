import { DEFAULT_PREFERENCES } from '@job-tracker/domain/policy'
import { createClient } from '@libsql/client'
import { Effect } from 'effect'
import { afterAll, beforeAll, expect, it } from 'vitest'

import { storeContract } from '../contract'
import { Store } from '../Store'
import type { By } from '../Store'

const you: By = { actor: { kind: 'you', via: null } }
import { testDatabase } from './testing'

storeContract('sqlite', testDatabase)

let database: Awaited<ReturnType<typeof testDatabase>>
beforeAll(async () => {
  database = await testDatabase()
})
afterAll(() => database.close())

// The UI, an agent and the mail sync all write at once. SQLite has one
// writer, so without the store's lock these would fail with SQLITE_BUSY.
it('takes concurrent writes one at a time', async () => {
  const rounds = await Effect.runPromise(
    Effect.gen(function* () {
      const store = yield* Store
      const me = (yield* store.upsertUser({ email: 'me@example.com', name: null })).id
      const app = yield* store.createApplication(
        me,
        {
          company: 'Acme',
          role: 'Engineer',
          status: 'applied',
          appliedAt: new Date(),
        },
        you,
      )
      yield* Effect.all(
        Array.from({ length: 20 }, (_, i) =>
          i % 2
            ? store.addInterview(me, { applicationId: app.id, kind: 'other', outcome: 'scheduled' }, you)
            : store.changeStatus(
                me,
                {
                  applicationId: app.id,
                  to: i % 4 ? 'interviewing' : 'rejected',
                },
                you,
              ),
        ),
        { concurrency: 'unbounded' },
      )
      return (yield* store.getApplication(me, app.id)).interviews.map((i) => i.round)
    }).pipe(Effect.provide(database.layer)),
  )
  expect(rounds).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
})

it('reads preferences saved before the built-in agent had any, with its defaults', async () => {
  const saved = { agents: { ...DEFAULT_PREFERENCES.agents, minConfidence: 0.7 }, inbox: DEFAULT_PREFERENCES.inbox }
  const prefs = await Effect.runPromise(
    Effect.gen(function* () {
      const store = yield* Store
      const me = (yield* store.upsertUser({ email: 'old-prefs@example.com', name: null })).id
      const client = createClient({ url: `file:${database.path}` })
      yield* Effect.promise(() =>
        client.execute({
          sql: 'insert into preferences (user_id, value, updated_at) values (?, ?, ?)',
          args: [me, JSON.stringify(saved), Date.now()],
        }),
      )
      client.close()
      return yield* store.getPreferences(me)
    }).pipe(Effect.provide(database.layer)),
  )
  expect(prefs).toEqual({ ...saved, builtinAgent: DEFAULT_PREFERENCES.builtinAgent })
})
