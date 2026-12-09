import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import { EmailClassifier } from './EmailClassifier'
import { JevClassifierLayer } from './jev'
import type { JevRequest, JevRunner } from './jev'

describe('Jev classifier adapter', () => {
  it('builds Jev questions and maps answers back', async () => {
    let sent: JevRequest | undefined
    const fakeAi: JevRunner = {
      run: (_model, input) => {
        sent = input
        return Promise.resolve({
          model: 'jev-1.13.0',
          answers: {
            intent: { type: 'choice', choice: 'rejection', confidence: 0.97, probabilities: {} },
            application: { type: 'choice', choice: 'a1', confidence: 0.91, probabilities: {} },
          },
        })
      },
    }
    const result = await Effect.runPromise(
      Effect.gen(function* () {
        const c = yield* EmailClassifier
        return yield* c.classify(
          { fromAddress: 'talent@acme.com', fromName: null, subject: 'Update', text: 'Unfortunately…' },
          [{ id: 'a1', company: 'Acme', role: 'Mobile Engineer', companyDomain: 'acme.com' }],
        )
      }).pipe(Effect.provide(JevClassifierLayer(fakeAi))),
    )
    expect(Object.keys(sent?.questions ?? {})).toEqual(['intent', 'application'])
    expect(sent?.questions.application.criteria).toHaveProperty('a1')
    expect(sent?.questions.application.criteria).toHaveProperty('none')
    expect(result).toMatchObject({
      intent: 'rejection',
      confidence: 0.97,
      applicationId: 'a1',
      applicationConfidence: 0.91,
      classifier: 'jev-1.13.0',
    })
  })
})

describe('Jev classifier adapter, bad responses', () => {
  it('fails with ClassifierError when Jev returns an unexpected shape', async () => {
    const fakeAi: JevRunner = { run: () => Promise.resolve({ nope: true }) }
    const error = await Effect.runPromise(
      Effect.gen(function* () {
        const c = yield* EmailClassifier
        return yield* c.classify({ fromAddress: 'a@b.com', fromName: null, subject: 's', text: 't' }, [])
      }).pipe(Effect.flip, Effect.provide(JevClassifierLayer(fakeAi))),
    )
    expect(error._tag).toBe('ClassifierError')
  })
})
