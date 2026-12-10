import type { EmailIntent } from '@job-tracker/contracts/types'
import { Effect, Layer } from 'effect'

import { EmailClassifier } from './EmailClassifier'

// Baseline classifier: keyword rules + sender-domain matching. Free, fast,
// works offline, and gives us something to measure Jev against.

const RULES: Array<{ intent: EmailIntent; patterns: Array<RegExp> }> = [
  {
    intent: 'rejection',
    patterns: [
      /unfortunately/i,
      /not (?:to )?(?:move|moving) forward/i,
      /decided to (?:pursue|proceed with) other candidates/i,
      /no longer (?:being )?considered/i,
      /position has been filled/i,
    ],
  },
  { intent: 'offer', patterns: [/pleased to (?:extend|offer)/i, /offer letter/i, /formal offer/i] },
  {
    intent: 'interview_invite',
    patterns: [
      /schedule (?:a|an|your) (?:call|interview|chat)/i,
      /next (?:step|round)/i,
      /availability/i,
      /calendly\.com|goodtime\.io/i,
    ],
  },
  {
    intent: 'application_confirmation',
    patterns: [/thank you for (?:your )?appl/i, /application (?:has been )?received/i],
  },
]

export const HeuristicClassifierLayer = Layer.succeed(
  EmailClassifier,
  EmailClassifier.of({
    name: 'heuristic',
    classify: (email, candidates) =>
      Effect.sync(() => {
        const haystack = `${email.subject}\n${email.text}`
        const hit = RULES.find((r) => r.patterns.some((p) => p.test(haystack)))
        const senderDomain = email.fromAddress.split('@')[1]?.toLowerCase() ?? ''
        const match = candidates.find(
          (c) =>
            (c.companyDomain && senderDomain.endsWith(c.companyDomain.toLowerCase())) ||
            haystack.toLowerCase().includes(c.company.toLowerCase()),
        )
        return {
          intent: hit?.intent ?? 'other',
          // Keyword hits are a weak signal: deliberately below the auto-apply bar.
          confidence: hit ? 0.6 : 0.3,
          applicationId: match?.id ?? null,
          applicationConfidence: match ? 0.7 : 0,
          classifier: 'heuristic',
        }
      }),
  }),
)
