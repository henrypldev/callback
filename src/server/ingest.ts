import { Effect } from 'effect'

import { nextStatusForEmail } from '~/domain/status'

import { AUTO_APPLY_CONFIDENCE, EmailClassifier } from './classifier/EmailClassifier'
import type { IncomingEmail } from './mail/types'
import { Store } from './store/Store'

/**
 * Glue between a mail source, the classifier, and storage. Not called by
 * anything yet; Gmail sync will run it from a cron trigger or a queue
 * consumer. Its type, Effect<Result, DatabaseError | ClassifierError | …,
 * Store | EmailClassifier>, says exactly what it needs and how it can fail,
 * so tests can provide fake layers for both services.
 *
 * 1. Skip messages we've already seen (re-syncs are idempotent).
 * 2. Classify against open applications.
 * 3. Store the email; if confident, move the application in the same transaction.
 */
export const ingestEmail = Effect.fn('ingestEmail')(function* (msg: IncomingEmail) {
  const store = yield* Store
  const classifier = yield* EmailClassifier

  const existing = yield* store.findEmail(msg.provider, msg.providerMessageId)
  if (existing) {
    return { status: 'duplicate' as const, emailId: existing.id }
  }

  const open = yield* store.listOpenApplications()
  const result = yield* classifier.classify(
    { fromAddress: msg.fromAddress, fromName: msg.fromName, subject: msg.subject, text: msg.text },
    open,
  )

  const target = open.find((a) => a.id === result.applicationId)
  const confident = result.confidence >= AUTO_APPLY_CONFIDENCE && result.applicationConfidence >= AUTO_APPLY_CONFIDENCE
  const next = target && confident ? nextStatusForEmail(target.status, result.intent) : null

  const email = yield* store.recordEmail(
    {
      applicationId: confident ? (target?.id ?? null) : null,
      provider: msg.provider,
      providerMessageId: msg.providerMessageId,
      threadId: msg.threadId,
      fromAddress: msg.fromAddress,
      fromName: msg.fromName,
      subject: msg.subject,
      snippet: msg.snippet,
      receivedAt: msg.receivedAt,
      intent: result.intent,
      intentConfidence: result.confidence,
      classifiedBy: result.classifier,
      classifiedAt: new Date(),
    },
    target && next ? { applicationId: target.id, to: next, source: 'email' } : undefined,
  )

  if (target && next) {
    return { status: 'applied' as const, emailId: email.id, applicationId: target.id, newStatus: next }
  }
  return { status: confident ? ('stored' as const) : ('needs_review' as const), emailId: email.id }
})
