import { Effect } from 'effect'

import { planEmail } from '~/domain/emailPlan'
import { extractJobDetails } from '~/domain/jobEmail'

import { AUTO_APPLY_CONFIDENCE, EmailClassifier } from './classifier/EmailClassifier'
import type { IncomingEmail } from './mail/types'
import { Store } from './store/Store'

/**
 * One email through the pipeline, for one person:
 *
 * 1. Skip messages we've already stored (cheap check before paying for a classification).
 * 2. Classify against their open applications.
 * 3. Plan what the email means for the tracker (pure, domain/emailPlan.ts):
 *    attach to an application (same thread, classifier match, or same
 *    company), create one we didn't know about, or ignore it.
 * 4. Execute the plan in one transaction (Store.applyEmail). The insert
 *    there is idempotent, so a retry after a crash can't double-apply.
 *
 * Emails that aren't about a job search are never stored.
 */
export const ingestEmail = Effect.fn('ingestEmail')(function* (userId: string, msg: IncomingEmail) {
  const store = yield* Store
  const classifier = yield* EmailClassifier

  const known = yield* store.knownMessageIds(userId, msg.provider, [msg.providerMessageId])
  if (known.size > 0) {
    return { kind: 'duplicate' as const }
  }

  const apps = yield* store.listApplicationsForMatching(userId)
  const open = apps.filter((a) => a.status === 'applied' || a.status === 'interviewing' || a.status === 'offer')
  const classification = yield* classifier.classify(
    { fromAddress: msg.fromAddress, fromName: msg.fromName, subject: msg.subject, text: msg.text },
    open,
  )
  const threadApplicationId = msg.threadId
    ? yield* store.findThreadApplication(userId, msg.provider, msg.threadId)
    : null

  const plan = planEmail({
    email: msg,
    classification,
    details: extractJobDetails(msg),
    threadApplicationId,
    applications: apps,
    threshold: AUTO_APPLY_CONFIDENCE,
  })
  if (plan.kind === 'ignore') {
    return { kind: 'ignored' as const }
  }

  return yield* store.applyEmail(
    userId,
    {
      provider: msg.provider,
      providerMessageId: msg.providerMessageId,
      threadId: msg.threadId,
      fromAddress: msg.fromAddress,
      fromName: msg.fromName,
      subject: msg.subject,
      snippet: msg.snippet,
      receivedAt: msg.receivedAt,
      intent: classification.intent,
      intentConfidence: classification.confidence,
      classifiedBy: classification.classifier,
      classifiedAt: new Date(),
    },
    plan,
  )
})
