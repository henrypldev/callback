import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import { EmailClassifier } from './EmailClassifier'
import { HeuristicClassifierLayer } from './heuristic'

const candidates = [
  { id: 'a1', company: 'Acme', role: 'Mobile Engineer', companyDomain: 'acme.com', status: 'applied' as const },
  { id: 'a2', company: 'Globex', role: 'RN Developer', companyDomain: null, status: 'applied' as const },
]

const classify = (email: Parameters<EmailClassifier['Service']['classify']>[0]) =>
  Effect.runPromise(
    Effect.gen(function* () {
      const classifier = yield* EmailClassifier
      return yield* classifier.classify(email, candidates)
    }).pipe(Effect.provide(HeuristicClassifierLayer)),
  )

describe('heuristic classifier', () => {
  it('detects a rejection and matches by sender domain', async () => {
    const r = await classify({
      fromAddress: 'talent@jobs.acme.com',
      fromName: 'Acme Talent',
      subject: 'Your application',
      text: 'Unfortunately we have decided to move forward with other candidates.',
    })
    expect(r.intent).toBe('rejection')
    expect(r.applicationId).toBe('a1')
  })

  it('matches by company name when the domain is unknown', async () => {
    const r = await classify({
      fromAddress: 'noreply@greenhouse.io',
      fromName: null,
      subject: 'Next steps with Globex',
      text: 'Please share your availability.',
    })
    expect(r.intent).toBe('interview_invite')
    expect(r.applicationId).toBe('a2')
  })
})
