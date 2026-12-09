import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { Effect, Layer } from 'effect'
import { Store, type StoreShape } from './Store'

/**
 * Behaviour every storage adapter must have. A new adapter (SQLite, MySQL,
 * …) gets correctness for free by calling this from its own test file with
 * a factory that returns a clean, empty store.
 */
export function storeContract(
  name: string,
  setup: () => Promise<{ layer: Layer.Layer<Store>; reset: () => Promise<void>; close: () => Promise<void> }>,
) {
  describe(`Store contract: ${name}`, async () => {
    const { layer, reset, close } = await setup()
    beforeEach(reset)
    afterAll(close)

    const service = await Effect.runPromise(
      Effect.gen(function* () {
        return yield* Store
      }).pipe(Effect.provide(layer)),
    )

    // Promise-style facade over the service so assertions read plainly:
    // `await store.createApplication(...)` runs the Effect it returns.
    type Promised = {
      [K in keyof StoreShape]: (
        ...args: Parameters<StoreShape[K]>
      ) => Promise<Effect.Success<ReturnType<StoreShape[K]>>>
    }
    const store = new Proxy(service, {
      get: (target, method) => {
        const fn = Reflect.get(target, method) as (...args: unknown[]) => Effect.Effect<unknown, unknown>
        return (...args: unknown[]) => Effect.runPromise(fn(...args))
      },
    }) as unknown as Promised

    const base = {
      company: 'Acme',
      role: 'Mobile Engineer',
      status: 'applied' as const,
      appliedAt: new Date('2026-11-20T12:00:00Z'),
    }

    it('creates an application with an initial status event', async () => {
      const app = await store.createApplication({ ...base, companyDomain: 'acme.com' })
      const detail = await store.getApplication(app.id)
      expect(detail?.company).toBe('Acme')
      expect(detail?.companyDomain).toBe('acme.com')
      expect(detail?.statusEvents).toHaveLength(1)
      expect(detail?.statusEvents[0]).toMatchObject({ fromStatus: null, toStatus: 'applied', source: 'manual' })
    })

    it('changes status once and logs the transition', async () => {
      const app = await store.createApplication(base)
      expect(await store.changeStatus({ applicationId: app.id, to: 'rejected', source: 'manual' })).toEqual({
        from: 'applied',
      })
      expect(await store.changeStatus({ applicationId: app.id, to: 'rejected', source: 'manual' })).toBeNull()
      const detail = await store.getApplication(app.id)
      expect(detail?.status).toBe('rejected')
      expect(detail?.statusEvents).toHaveLength(2)
    })

    it('numbers interview rounds sequentially', async () => {
      const app = await store.createApplication(base)
      const r1 = await store.addInterview({ applicationId: app.id, kind: 'recruiter_screen', outcome: 'scheduled' })
      const r2 = await store.addInterview({ applicationId: app.id, kind: 'technical', outcome: 'scheduled' })
      expect([r1.round, r2.round]).toEqual([1, 2])
      await store.updateInterview(r1.id, { outcome: 'completed' })
      const detail = await store.getApplication(app.id)
      expect(detail?.interviews.map((i: { round: number; outcome: string }) => [i.round, i.outcome])).toEqual([
        [1, 'completed'],
        [2, 'scheduled'],
      ])
    })

    it('lists only open applications for email matching', async () => {
      await store.createApplication(base)
      await store.createApplication({ ...base, company: 'Gone', status: 'rejected' })
      const open = await store.listOpenApplications()
      expect(open.map((a: { company: string }) => a.company)).toEqual(['Acme'])
    })

    it('records an email and applies its status change atomically', async () => {
      const app = await store.createApplication(base)
      const email = await store.recordEmail(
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
      )
      expect((await store.findEmail('gmail', 'm1'))?.id).toBe(email.id)
      const detail = await store.getApplication(app.id)
      expect(detail?.status).toBe('rejected')
      expect(detail?.emails).toHaveLength(1)
      expect(detail?.statusEvents[0]).toMatchObject({ source: 'email', emailId: email.id })
    })

    it('deletes an application with its interviews', async () => {
      const app = await store.createApplication(base)
      await store.addInterview({ applicationId: app.id, kind: 'other', outcome: 'scheduled' })
      await store.deleteApplication(app.id)
      await expect(store.getApplication(app.id)).rejects.toMatchObject({ _tag: 'ApplicationNotFound' })
      expect(await store.listApplications()).toHaveLength(0)
    })
  })
}
