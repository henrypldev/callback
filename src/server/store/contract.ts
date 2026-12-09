import { Effect } from 'effect'
import type { Layer } from 'effect'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import { Store } from './Store'
import type { StoreShape } from './Store'

type Setup = { layer: Layer.Layer<Store>; reset: () => Promise<void>; close: () => Promise<void> }

/**
 * Behaviour every storage adapter must have. A new adapter (SQLite, MySQL,
 * …) gets correctness for free by calling this from its own test file with
 * a factory that returns a clean, empty store. Pass `enabled: false` to skip
 * (e.g. when no database URL is configured); setup then never runs.
 */
export function storeContract(name: string, enabled: boolean, setup: () => Promise<Setup>) {
  describe.skipIf(!enabled)(`Store contract: ${name}`, () => {
    let ctx: Setup
    beforeAll(async () => {
      ctx = await setup()
    })
    beforeEach(() => ctx.reset())
    afterAll(() => ctx?.close())

    /** Runs one Store operation against the adapter under test. */
    const run = <A, E>(op: (store: StoreShape) => Effect.Effect<A, E>) =>
      Effect.runPromise(
        Effect.gen(function* () {
          return yield* op(yield* Store)
        }).pipe(Effect.provide(ctx.layer)),
      )

    const base = {
      company: 'Acme',
      role: 'Mobile Engineer',
      status: 'applied' as const,
      appliedAt: new Date('2026-11-20T12:00:00Z'),
    }

    it('creates an application with an initial status event', async () => {
      const app = await run((s) => s.createApplication({ ...base, companyDomain: 'acme.com' }))
      const detail = await run((s) => s.getApplication(app.id))
      expect(detail?.company).toBe('Acme')
      expect(detail?.companyDomain).toBe('acme.com')
      expect(detail?.statusEvents).toHaveLength(1)
      expect(detail?.statusEvents[0]).toMatchObject({ fromStatus: null, toStatus: 'applied', source: 'manual' })
    })

    it('changes status once and logs the transition', async () => {
      const app = await run((s) => s.createApplication(base))
      expect(await run((s) => s.changeStatus({ applicationId: app.id, to: 'rejected', source: 'manual' }))).toEqual({
        from: 'applied',
      })
      expect(await run((s) => s.changeStatus({ applicationId: app.id, to: 'rejected', source: 'manual' }))).toBeNull()
      const detail = await run((s) => s.getApplication(app.id))
      expect(detail?.status).toBe('rejected')
      expect(detail?.statusEvents).toHaveLength(2)
    })

    it('numbers interview rounds sequentially', async () => {
      const app = await run((s) => s.createApplication(base))
      const r1 = await run((s) =>
        s.addInterview({ applicationId: app.id, kind: 'recruiter_screen', outcome: 'scheduled' }),
      )
      const r2 = await run((s) => s.addInterview({ applicationId: app.id, kind: 'technical', outcome: 'scheduled' }))
      expect([r1.round, r2.round]).toEqual([1, 2])
      await run((s) => s.updateInterview(r1.id, { outcome: 'completed' }))
      const detail = await run((s) => s.getApplication(app.id))
      expect(detail?.interviews.map((i: { round: number; outcome: string }) => [i.round, i.outcome])).toEqual([
        [1, 'completed'],
        [2, 'scheduled'],
      ])
    })

    it('lists only open applications for email matching', async () => {
      await run((s) => s.createApplication(base))
      await run((s) => s.createApplication({ ...base, company: 'Gone', status: 'rejected' }))
      const open = await run((s) => s.listOpenApplications())
      expect(open.map((a: { company: string }) => a.company)).toEqual(['Acme'])
    })

    it('records an email and applies its status change atomically', async () => {
      const app = await run((s) => s.createApplication(base))
      const email = await run((s) =>
        s.recordEmail(
          {
            applicationId: app.id,
            provider: 'gmail',
            providerMessageId: 'm1',
            threadId: null,
            fromAddress: 'talent@acme.com',
            fromName: null,
            subject: 'Update',
            snippet: null,
            receivedAt: new Date(),
            intent: 'rejection',
            intentConfidence: 0.95,
            classifiedBy: 'test',
            classifiedAt: new Date(),
          },
          { applicationId: app.id, to: 'rejected', source: 'email' },
        ),
      )
      expect((await run((s) => s.findEmail('gmail', 'm1')))?.id).toBe(email.id)
      const detail = await run((s) => s.getApplication(app.id))
      expect(detail?.status).toBe('rejected')
      expect(detail?.emails).toHaveLength(1)
      expect(detail?.statusEvents[0]).toMatchObject({ source: 'email', emailId: email.id })
    })

    it('deletes an application with its interviews', async () => {
      const app = await run((s) => s.createApplication(base))
      await run((s) => s.addInterview({ applicationId: app.id, kind: 'other', outcome: 'scheduled' }))
      await run((s) => s.deleteApplication(app.id))
      await expect(run((s) => s.getApplication(app.id))).rejects.toMatchObject({ _tag: 'ApplicationNotFound' })
      expect(await run((s) => s.listApplications())).toHaveLength(0)
    })
  })
}
