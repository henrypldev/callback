import { planEmail } from '@job-tracker/domain/emailPlan'
import { threadIdOf, unwrapManualForward } from '@job-tracker/domain/inbound'
import type { ParsedMessage } from '@job-tracker/domain/inbound'
import { extractJobDetails } from '@job-tracker/domain/jobEmail'
import { Effect } from 'effect'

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
 *    company), create one we didn't know about, or ignore it; and when
 *    unsure (or the inbox rules say so), ask you instead of changing it.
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
  const aliases = yield* store.listCompanyAliases(userId)
  // Every application, closed ones too: a late email about a rejected
  // application belongs on it, not on a new copy of it.
  const classification = yield* classifier.classify(
    { fromAddress: msg.fromAddress, fromName: msg.fromName, subject: msg.subject, text: msg.text },
    apps,
  )
  const threadApplicationId = msg.threadId
    ? yield* store.findThreadApplication(userId, msg.provider, msg.threadId)
    : null

  const { inbox } = yield* store.getPreferences(userId)
  const plan = planEmail({
    email: msg,
    classification,
    details: extractJobDetails(msg),
    threadApplicationId,
    applications: apps,
    aliases,
    threshold: AUTO_APPLY_CONFIDENCE,
    inbox,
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

/**
 * A parsed raw email (from IMAP or an .mbox import) through the pipeline.
 * Keyed by its Message-ID, so the same email read twice, from either
 * source, is stored once. `fallbackDate` is used when it has no Date header.
 */
export const ingestParsedMessage = Effect.fn('ingestParsedMessage')(function* (
  userId: string,
  parsed: ParsedMessage,
  fallbackDate: Date,
) {
  // A forward done by hand comes from the person; the email that matters is
  // quoted inside. Only unwrap when the subject says it's a forward, so a
  // recruiter's own "FYI, see below" thread keeps its real sender.
  const unwrapped = /^\s*(?:fwd?|fw)\s*:/i.test(parsed.subject) ? unwrapManualForward(parsed) : null
  const msg = unwrapped ?? parsed
  const email: IncomingEmail = {
    provider: 'inbound',
    providerMessageId: parsed.messageId ?? (yield* fingerprint(parsed)),
    // A manual forward is its own little thread; don't let it join the person's other forwards.
    threadId: unwrapped ? null : threadIdOf(msg),
    fromAddress: msg.fromAddress,
    fromName: msg.fromName,
    subject: msg.subject,
    snippet: msg.text.replaceAll(/\s+/g, ' ').trim().slice(0, 200),
    text: msg.text,
    receivedAt: msg.date ?? fallbackDate,
  }
  return yield* ingestEmail(userId, email)
})

/** Stand-in Message-ID for the rare email without one: a hash of what identifies it. */
const fingerprint = (m: ParsedMessage) =>
  Effect.promise(async () => {
    const data = new TextEncoder().encode(`${m.fromAddress}\n${m.date?.toISOString() ?? ''}\n${m.subject}`)
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', data))
    return `sha256:${Array.from(hash, (b) => b.toString(16).padStart(2, '0')).join('')}`
  })
