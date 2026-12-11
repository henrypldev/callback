import { intentFromPhrases } from '@job-tracker/domain/evidence'
import { Effect, Layer } from 'effect'

import { EmailClassifier } from './EmailClassifier'

// Baseline classifier: keyword rules (domain/evidence.ts, shared with the
// evidence finder) + sender-domain matching. Free, fast, works offline, and
// gives us something to measure Jev against.

export const HeuristicClassifierLayer = Layer.succeed(
  EmailClassifier,
  EmailClassifier.of({
    name: 'heuristic',
    classify: (email, candidates) =>
      Effect.sync(() => {
        const haystack = `${email.subject}\n${email.text}`
        const hit = intentFromPhrases(haystack)
        const senderDomain = email.fromAddress.split('@')[1]?.toLowerCase() ?? ''
        const match = candidates.find(
          (c) =>
            (c.companyDomain && senderDomain.endsWith(c.companyDomain.toLowerCase())) ||
            haystack.toLowerCase().includes(c.company.toLowerCase()),
        )
        return {
          intent: hit ?? 'other',
          // Keyword hits are a weak signal: deliberately below the auto-apply bar.
          confidence: hit ? 0.6 : 0.3,
          applicationId: match?.id ?? null,
          applicationConfidence: match ? 0.7 : 0,
          classifier: 'heuristic',
        }
      }),
  }),
)
