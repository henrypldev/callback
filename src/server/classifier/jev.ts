import { Effect, Layer, Schema } from 'effect'

import { EMAIL_INTENTS, isOneOf } from '~/domain/types'
import type { EmailIntent } from '~/domain/types'

import { ClassifierError } from '../errors'
import { EmailClassifier } from './EmailClassifier'

// Jev is TypeSafe's classification model. It isn't a chat model: you give it
// a `state` (our email) and named `questions` with fixed answer types, and
// it returns probabilities. Questions run in parallel in one call.
// We ask two:
//   intent      → `choice` over EMAIL_INTENTS
//   application → `choice` over the user's open applications (+ "none")
//
// Called over Cloudflare's Workers AI REST API (model "typesafe/jev"), so it
// works from any server: billed to your Cloudflare account, zero data
// retention. Contract per https://developers.cloudflare.com/ai/models/typesafe/jev/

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
  run(model: 'typesafe/jev', input: JevRequest): Promise<unknown>
}

/**
 * Jev over the REST API: `POST /accounts/{id}/ai/run` with `{ model, input }`.
 * The token needs the "Workers AI: Read" permission and nothing else.
 */
export const workersAiRest = (
  creds: { accountId: string; apiToken: string },
  fetchFn: (url: string, init: RequestInit) => Promise<Response> = fetch,
): JevRunner => ({
  run: async (model, input) => {
    const res = await fetchFn(
      `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(creds.accountId)}/ai/run`,
      {
        method: 'POST',
        headers: { authorization: `Bearer ${creds.apiToken}`, 'content-type': 'application/json' },
        body: JSON.stringify({ model, input }),
        signal: AbortSignal.timeout(30_000),
      },
    )
    const body: unknown = await res.json().catch(() => null)
    if (!res.ok) {
      throw new Error(`Workers AI answered ${res.status}: ${JSON.stringify(body)?.slice(0, 300)}`)
    }
    return unwrapEnvelope(body)
  },
})

/** Cloudflare's API usually wraps results as `{ success, result }`; Jev's docs show the bare output. Accept both. */
// oxlint-disable-next-line quality/no-unknown-returns -- decoded by JevResponse right after.
function unwrapEnvelope(body: unknown): unknown {
  return body !== null && typeof body === 'object' && 'result' in body && 'success' in body ? body.result : body
}

const isIntent = isOneOf(EMAIL_INTENTS)

export const JevClassifierLayer = (ai: JevRunner) =>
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
            `${c.company}: ${c.role}${c.companyDomain ? ` (${c.companyDomain})` : ''}`,
          ]),
          [NONE, 'None of these companies, or not about a job application'] as const,
        ])

        const raw = yield* Effect.tryPromise({
          try: () =>
            ai.run('typesafe/jev', {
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
