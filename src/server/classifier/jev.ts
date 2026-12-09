import { Effect, Layer } from 'effect'
import { EMAIL_INTENTS, type EmailIntent } from '~/domain/types'
import { ClassifierError } from '../errors'
import { EmailClassifier } from './EmailClassifier'

// Jev is TypeSafe's classification model. It isn't a chat model: you give it
// a `state` (our email) and named `questions` with fixed answer types, and
// it returns probabilities. Questions run in parallel in one call.
// We ask two:
//   intent      → `choice` over EMAIL_INTENTS
//   application → `choice` over the user's open applications (+ "none")
//
// Called through the Workers AI binding (`env.AI`, model "typesafe/jev"):
// no API key, billed to the Cloudflare account, zero data retention.
// Contract per https://developers.cloudflare.com/ai/models/typesafe/jev/

const INTENT_CRITERIA: Record<EmailIntent, string> = {
  application_confirmation: 'Automated or personal confirmation that an application was received',
  interview_invite: 'Invites the candidate to interview, or asks for availability to schedule one',
  rejection: 'Says the company will not move forward with the candidate',
  offer: 'Extends a job offer',
  other: 'Anything else: job alerts, newsletters, marketing, unrelated mail',
}

const NONE = 'none'

interface ChoiceAnswer {
  type: 'choice'
  choice: string
  confidence: number
  probabilities: Record<string, number>
}
interface JevResponse {
  model: string
  answers: { intent?: ChoiceAnswer; application?: ChoiceAnswer }
}

/** The slice of the Workers AI binding we use. Kept narrow so tests can fake it. */
export interface JevRunner {
  run(model: 'typesafe/jev', input: unknown): Promise<unknown>
}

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
        const appCriteria: Record<string, string | null> = Object.fromEntries(
          candidates.map((c) => [c.id, `${c.company}: ${c.role}${c.companyDomain ? ` (${c.companyDomain})` : ''}`]),
        )
        appCriteria[NONE] = 'None of these companies, or not about a job application'

        const res = (yield* Effect.tryPromise({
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
        })) as JevResponse

        const intent = res.answers.intent
        const app = res.answers.application
        const matched = app && app.choice !== NONE ? app.choice : null
        return {
          intent: (EMAIL_INTENTS as readonly string[]).includes(intent?.choice ?? '')
            ? (intent!.choice as EmailIntent)
            : 'other',
          confidence: intent?.confidence ?? 0,
          applicationId: matched,
          applicationConfidence: matched ? (app?.confidence ?? 0) : 0,
          classifier: res.model ?? 'jev',
        }
      }),
    }),
  )
