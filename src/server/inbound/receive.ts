import { Effect } from 'effect'

import { gmailForwardingConfirmation, inboxTokenFrom, threadIdOf, unwrapManualForward } from '~/domain/inbound'
import type { ParsedMessage } from '~/domain/inbound'

import { ingestEmail } from '../ingest'
import type { IncomingEmail } from '../mail/types'
import { Store } from '../store/Store'

// Forwarded email → the tracker. Two callers:
//
// - the Email Worker (server.ts `email()`), once per message that reaches
//   <token>@<INBOUND_EMAIL_DOMAIN>, via `receiveInboundEmail`;
// - the .mbox import, for past emails, via `ingestParsedMessage`.
//
// Both end in the same `ingestEmail` the Gmail API sync uses, so
// classification and matching behave identically whatever the source.
//
// Idempotency: mail servers retry. If we fail after storing an email (say
// the DB connection drops before we answer), the sender delivers it again.
// The email's Message-ID is its key, and the store ignores a key it has
// already seen, so a retry can never double-count a rejection or add a
// second interview round. Same for an email that arrives by forwarding and
// again in an .mbox import.

export type ReceiveResult =
  /** Not one of our addresses, or the address was rotated. The Worker bounces it. */
  | { kind: 'unknown_recipient' }
  /** Gmail's "confirm this forwarding address" email. Stored for onboarding to show. */
  | { kind: 'forwarding_request' }
  | IngestResult

type IngestResult = Effect.Success<ReturnType<typeof ingestEmail>>

export const receiveInboundEmail = Effect.fn('receiveInboundEmail')(function* (input: {
  /** Envelope recipient (RCPT TO). */
  recipient: string
  /** Envelope sender (MAIL FROM): for an auto-forward, the forwarding account. */
  envelopeFrom: string
  message: ParsedMessage
  domain: string
  now?: Date
  /** Opens Gmail's confirmation link. Tests pass a fake. */
  confirm?: (url: string) => Effect.Effect<boolean>
}) {
  const store = yield* Store
  const now = input.now ?? new Date()

  const token = inboxTokenFrom(input.recipient, input.domain)
  const inbox = token ? yield* store.findInboxByToken(token) : null
  if (!inbox) {
    return { kind: 'unknown_recipient' } satisfies ReceiveResult
  }

  const confirmation = gmailForwardingConfirmation(input.message)
  if (confirmation) {
    // Opening Gmail's link is what confirms the address, so we open it
    // ourselves: the person never has to copy a code. If Google doesn't
    // accept it, onboarding still shows the code as a fallback.
    const confirmed = confirmation.url ? yield* (input.confirm ?? openConfirmationLink)(confirmation.url) : false
    yield* store.recordForwardingRequest(inbox.id, { ...confirmation, at: now, confirmedAt: confirmed ? now : null })
    return { kind: 'forwarding_request' } satisfies ReceiveResult
  }

  const result = yield* ingestParsedMessage(inbox.userId, input.message, now)
  if (result.kind !== 'duplicate') {
    yield* store.recordInboxDelivery(inbox.id, {
      at: now,
      forwardedBy: input.envelopeFrom.toLowerCase() || null,
      matched: result.kind === 'recorded' && !!result.applicationId,
    })
  }
  return result
})

/** One parsed message through the shared pipeline. `fallbackDate` is used when it has no Date header. */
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

/**
 * GET Gmail's confirmation link. Only ever a Google mail-settings URL
 * (`gmailForwardingConfirmation` only extracts those), so a forged
 * "confirmation" email can't make us fetch anything else.
 */
const openConfirmationLink = (url: string) =>
  Effect.tryPromise(() => fetch(url, { redirect: 'follow' })).pipe(
    Effect.map((res) => res.ok),
    Effect.timeout('10 seconds'),
    Effect.catch((error) => Effect.logWarning('Gmail forwarding confirmation failed', error).pipe(Effect.as(false))),
  )

/** Stand-in Message-ID for the rare email without one: a hash of what identifies it. */
const fingerprint = (m: ParsedMessage) =>
  Effect.promise(async () => {
    const data = new TextEncoder().encode(`${m.fromAddress}\n${m.date?.toISOString() ?? ''}\n${m.subject}`)
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', data))
    return `sha256:${Array.from(hash, (b) => b.toString(16).padStart(2, '0')).join('')}`
  })
