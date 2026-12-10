import { EMAIL_INTENTS, STATUS_LABELS, isOneOf } from '@job-tracker/contracts/types'
import type { EmailIntent } from '@job-tracker/contracts/types'
import { Effect, Layer, Schema } from 'effect'

import { ClassifierError } from '../errors'
import { EmailClassifier } from './EmailClassifier'

// Jev is TypeSafe's classification model. It isn't a chat model: you give it
// a `state` (our email) and named `questions` with fixed answer types, and
// it returns probabilities. Questions run in parallel in one call.
// We ask two:
//   intent      → `choice` over EMAIL_INTENTS
//   application → `choice` over the user's applications (+ "none")
//
// Called over TypeSafe's API with your own key (TYPESAFE_API_KEY).
// "jev-latest" always answers with the newest model; the response says which.

const INTENT_CRITERIA: Record<EmailIntent, string> = {
  application_confirmation: 'Automated or personal confirmation that an application was received',
  interview_invite: 'Invites the candidate to interview, or asks for availability to schedule one',
  rejection: 'Says the company will not move forward with the candidate',
  offer: 'Extends a job offer',
  other: 'Anything else: job alerts, newsletters, marketing, unrelated mail',
}

const NONE = 'none'

// What comes back from the API is untyped JSON, so we decode it with a
// Schema at the boundary instead of trusting a cast. Unknown extra fields
// (probabilities, usage, …) are ignored.
const ChoiceAnswer = Schema.Struct({ choice: Schema.String, confidence: Schema.Number })
const JevResponse = Schema.Struct({
  model: Schema.optional(Schema.String),
  answers: Schema.Struct({
    intent: Schema.optional(ChoiceAnswer),
    application: Schema.optional(ChoiceAnswer),
  }),
})
const decodeResponse = Schema.decodeUnknownEffect(JevResponse)

interface ChoiceQuestion {
  type: 'choice'
  instructions: string
  criteria: Readonly<Record<string, string | null>>
}
export interface JevRequest {
  state: { from: string; subject: string; body: string }
  questions: { intent: ChoiceQuestion; application: ChoiceQuestion }
}

/** How Jev gets called. Kept narrow so tests can fake it. */
export interface JevRunner {
  // oxlint-disable-next-line quality/no-unknown-returns -- the API is untyped; the result is decoded by JevResponse.
  run(input: JevRequest): Promise<unknown>
}

export const TYPESAFE_API_URL = 'https://api.typesafe.ai'

/**
 * Jev over TypeSafe's own API: `POST /v1/systemone` with the questions and
 * `model`, authorized by an API key from console.typesafe.ai.
 */
export const typesafeApi = (
  config: { apiKey: string; baseUrl?: string | undefined },
  fetchFn: (url: string, init: RequestInit) => Promise<Response> = fetch,
): JevRunner => ({
  run: async (input) => {
    const res = await fetchFn(`${(config.baseUrl ?? TYPESAFE_API_URL).replace(/\/$/, '')}/v1/systemone`, {
      method: 'POST',
      headers: { authorization: `Bearer ${config.apiKey}`, 'content-type': 'application/json' },
      body: JSON.stringify({ model: 'jev-latest', ...input }),
      signal: AbortSignal.timeout(30_000),
    })
    const body: unknown = await res.json().catch(() => null)
    if (!res.ok) {
      throw new Error(`Jev answered ${res.status}: ${JSON.stringify(body)?.slice(0, 300)}`)
    }
    return body
  },
})

const isIntent = isOneOf(EMAIL_INTENTS)

export const JevClassifierLayer = (jev: JevRunner) =>
  Layer.succeed(
    EmailClassifier,
    EmailClassifier.of({
      name: 'jev',
      classify: Effect.fn('JevClassifier.classify')(function* (email, candidates) {
        const state = {
          from: email.fromName ? `${email.fromName} <${email.fromAddress}>` : email.fromAddress,
          subject: email.subject,
          body: email.text,
        }
        const appCriteria = Object.fromEntries([
          ...candidates.map((c): [string, string] => [
            c.id,
            `${c.company}: ${c.role}${c.companyDomain ? ` (${c.companyDomain})` : ''}, ${STATUS_LABELS[c.status].toLowerCase()}`,
          ]),
          [NONE, 'None of these companies, or not about a job application'] as const,
        ])

        const raw = yield* Effect.tryPromise({
          try: () =>
            jev.run({
              state,
              questions: {
                intent: {
                  type: 'choice',
                  instructions: 'From the job seeker’s point of view, what is this email about?',
                  criteria: INTENT_CRITERIA,
                },
                application: {
                  type: 'choice',
                  instructions: 'Which of the job seeker’s applications is this email about?',
                  criteria: appCriteria,
                },
              },
            }),
          catch: (cause) => new ClassifierError({ classifier: 'jev', cause }),
        })
        const res = yield* decodeResponse(raw).pipe(
          Effect.mapError((cause) => new ClassifierError({ classifier: 'jev', cause })),
        )

        const intent = res.answers.intent
        const app = res.answers.application
        const matched = app && candidates.some((c) => c.id === app.choice) ? app.choice : null
        return {
          intent: intent && isIntent(intent.choice) ? intent.choice : 'other',
          confidence: intent?.confidence ?? 0,
          applicationId: matched,
          applicationConfidence: matched ? (app?.confidence ?? 0) : 0,
          classifier: res.model ?? 'jev',
        }
      }),
    }),
  )
