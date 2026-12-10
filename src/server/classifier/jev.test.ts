import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import { EmailClassifier } from './EmailClassifier'
import { JevClassifierLayer, workersAiRest } from './jev'
import type { JevRequest, JevRunner } from './jev'

const request: JevRequest = {
  state: { from: 'a', subject: 'b', body: 'c' },
  questions: {
    intent: { type: 'choice', instructions: '', criteria: {} },
    application: { type: 'choice', instructions: '', criteria: {} },
  },
}
const unauthorized = () => Promise.resolve(Response.json({ success: false }, { status: 401 }))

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

  it('calls the Workers AI REST API and unwraps its envelope', async () => {
    const calls: Array<{ url: string; init: RequestInit }> = []
    const fakeFetch = (url: string, init: RequestInit) => {
      calls.push({ url, init })
      return Promise.resolve(Response.json({ success: true, errors: [], result: { model: 'jev', answers: {} } }))
    }
    const runner = workersAiRest({ accountId: 'acc', apiToken: 'tok' }, fakeFetch)
    const out = await runner.run('typesafe/jev', request)
    expect(out).toEqual({ model: 'jev', answers: {} })
    expect(calls[0]?.url).toBe('https://api.cloudflare.com/client/v4/accounts/acc/ai/run')
    expect(new Headers(calls[0]?.init?.headers).get('authorization')).toBe('Bearer tok')
    expect(JSON.parse(String(calls[0]?.init?.body))).toMatchObject({ model: 'typesafe/jev' })
  })

  it('turns an API error into a failure, so the sync retries later', async () => {
    const runner = workersAiRest({ accountId: 'acc', apiToken: 'bad' }, unauthorized)
    await expect(runner.run('typesafe/jev', request)).rejects.toThrow(/401/)
  })
})
