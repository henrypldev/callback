import type { ApplicationStatus, EmailIntent } from '@job-tracker/contracts/types'
import { Context } from 'effect'
import type { Effect } from 'effect'

import type { ClassifierError } from '../errors'

/** The minimum an email needs to be classified. Provider-agnostic. */
export interface EmailForClassification {
  fromAddress: string
  fromName: string | null
  subject: string
  /** Plain-text body or snippet. Keep it short; classifiers bill by input tokens. */
  text: string
}

/** Applications the email might belong to, any status. */
export interface CandidateApplication {
  id: string
  company: string
  role: string
  companyDomain: string | null
  status: ApplicationStatus
}

export interface Classification {
  intent: EmailIntent
  /** 0–1. Used to decide auto-apply vs. "needs review". */
  confidence: number
  /** Matched application, if the classifier could tell. */
  applicationId: string | null
  applicationConfidence: number
  /** Stored on the email row as `classified_by`. */
  classifier: string
}

/**
 * The classifier seam, as an Effect service. Implementations: the keyword
 * heuristic (default, free, offline) and Jev (TypeSafe's classification
 * model, via its API). An LLM fallback or a "Jev, then heuristic on
 * failure" chain would be just another Layer.
 */
export class EmailClassifier extends Context.Service<
  EmailClassifier,
  {
    readonly name: string
    classify(
      email: EmailForClassification,
      candidates: ReadonlyArray<CandidateApplication>,
    ): Effect.Effect<Classification, ClassifierError>
  }
>()('job-tracker/server/classifier/EmailClassifier') {}

/** Below this, a classification is stored but a human confirms it. A guess; tune with real data. */
export const AUTO_APPLY_CONFIDENCE = 0.85
