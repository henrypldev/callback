import { sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/node-postgres'
import { Effect, Layer } from 'effect'
import { Client } from 'pg'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import { EmailClassifier } from './classifier/EmailClassifier'
import { ingestEmail } from './ingest'
import type { IncomingEmail } from './mail/types'
import { makePostgresStore } from './store/postgres'
import { schema } from './store/postgres/schema'
import { Store } from './store/Store'

const url = process.env.TEST_DATABASE_URL

// A fake classifier layer: the point of the service seam is that tests
// (and later, Jev) can swap in without touching ingestEmail.
const fakeClassifier = (confidence: number) =>
  Layer.succeed(
    EmailClassifier,
    EmailClassifier.of({
      name: 'fake',
      classify: (_email, candidates) =>
        Effect.succeed({
          intent: 'rejection',
          confidence,
          applicationId: candidates[0]?.id ?? null,
          applicationConfidence: confidence,
          classifier: 'fake',
        }),
    }),
  )

const msg = (id: string): IncomingEmail => ({
  provider: 'gmail',
  providerMessageId: id,
  threadId: null,
  fromAddress: 'talent@acme.com',
  fromName: null,
  subject: 'Your application',
  snippet: 'Unfortunately…',
  text: 'Unfortunately…',
  receivedAt: new Date(),
})

describe.skipIf(!url)('ingestEmail (postgres)', () => {
  const client = new Client({ connectionString: url })
  const db = drizzle(client, { schema })
  const storeLayer = Layer.succeed(Store, Store.of(makePostgresStore(db)))
  const run = <A, E>(eff: Effect.Effect<A, E, Store | EmailClassifier>, confidence: number) =>
    Effect.runPromise(eff.pipe(Effect.provide(Layer.mergeAll(storeLayer, fakeClassifier(confidence)))))

  beforeAll(() => client.connect())
  beforeEach(async () => {
    await db.execute(sql`truncate applications, interviews, emails, status_events cascade`)
  })
  afterAll(() => client.end())

  it('moves an application to rejected on a confident rejection, once', async () => {
    const app = await run(
      Effect.flatMap(Store, (s) =>
        s.createApplication({ company: 'Acme', role: 'RN', status: 'interviewing', appliedAt: new Date() }),
      ),
      1,
    )
    expect(await run(ingestEmail(msg('m1')), 0.95)).toMatchObject({ status: 'applied', newStatus: 'rejected' })
    expect(await run(ingestEmail(msg('m1')), 0.95)).toMatchObject({ status: 'duplicate' })
    const detail = await run(
      Effect.flatMap(Store, (s) => s.getApplication(app.id)),
      1,
    )
    expect(detail.status).toBe('rejected')
    expect(detail.statusEvents[0]).toMatchObject({ source: 'email', fromStatus: 'interviewing' })
  })

  it('stores but does not act on low-confidence classifications', async () => {
    await run(
      Effect.flatMap(Store, (s) =>
        s.createApplication({ company: 'Acme', role: 'RN', status: 'applied', appliedAt: new Date() }),
      ),
      1,
    )
    expect(await run(ingestEmail(msg('m2')), 0.5)).toMatchObject({ status: 'needs_review' })
  })
})
