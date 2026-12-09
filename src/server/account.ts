import { createServerFn } from '@tanstack/react-start'
import { Effect, Option, Schema } from 'effect'

import { IMPORT_BATCH, inboxAddress, newInboxToken } from '~/domain/inbound'
import type { Inbox, Mailbox } from '~/domain/models'
import { MAX_TEXT } from '~/lib/mime'

import { TokenCipher } from './auth/crypto'
import { GoogleOAuth } from './auth/google'
import { googleConfigured } from './auth/live'
import { currentUser, endSession, requireUser } from './auth/session'
import { gmailApiEnabled, inboundDomain, signInProvider } from './config'
import { ingestParsedMessage } from './inbound/receive'
import { syncStep } from './mail/sync'
import { runServer, runServerWithMail } from './runtime'
import { Store } from './store'

// Server functions for the signed-in person: who am I, onboarding, the
// forwarding address and .mbox import, and the optional Gmail API
// connection. Same pattern as ./applications.ts.

/** What the UI may know about the forwarding inbox. */
export interface InboxView {
  /** Null when this server has no INBOUND_EMAIL_DOMAIN. */
  address: string | null
  received: number
  matched: number
  lastReceivedAt: Date | null
  lastForwardedBy: string | null
  forwardingRequest: Inbox['forwardingRequest']
}

const toInboxView = (inbox: Inbox): InboxView => {
  const domain = inboundDomain()
  return {
    address: domain ? inboxAddress(inbox.token, domain) : null,
    received: inbox.received,
    matched: inbox.matched,
    lastReceivedAt: inbox.lastReceivedAt,
    lastForwardedBy: inbox.lastForwardedBy,
    forwardingRequest: inbox.forwardingRequest,
  }
}

/** Everyone gets an inbox the first time they need one; after that it's a single read. */
const loadInbox = (userId: string) =>
  Effect.gen(function* () {
    const store = yield* Store
    const inbox = (yield* store.getInbox(userId)) ?? (yield* store.ensureInbox(userId, newInboxToken()))
    return toInboxView(inbox)
  })

/** What the UI may know about a mailbox: never the token. */
export interface MailboxView {
  address: string
  status: Mailbox['status']
  startDate: Date | null
  cursor: Date | null
  scanned: number
  matched: number
  lastSyncedAt: Date | null
  lastError: string | null
  /** 0–1: how far the cursor has walked from the start date to now. */
  progress: number
  caughtUp: boolean
}

function toView(m: Mailbox, now = new Date()): MailboxView {
  const span = m.startDate && m.cursor ? now.getTime() - m.startDate.getTime() : 0
  const done = m.startDate && m.cursor ? m.cursor.getTime() - m.startDate.getTime() : 0
  // The cursor stops a few minutes short of now on purpose (see mail/sync.ts).
  const caughtUp = !!m.cursor && now.getTime() - m.cursor.getTime() < 15 * 60 * 1000
  return {
    address: m.address,
    status: m.status,
    startDate: m.startDate,
    cursor: m.cursor,
    scanned: m.scanned,
    matched: m.matched,
    lastSyncedAt: m.lastSyncedAt,
    lastError: m.lastError,
    progress: caughtUp ? 1 : span > 0 ? Math.min(1, Math.max(0, done / span)) : 0,
    caughtUp,
  }
}

const loadMailbox = (userId: string) =>
  Effect.flatMap(Store, (store) => store.getMailbox(userId)).pipe(Effect.map((m) => (m ? toView(m) : null)))

/** Called by the root route on every navigation to decide where you may go. */
export const getViewer = createServerFn({ method: 'GET' }).handler(() =>
  runServer(
    Effect.gen(function* () {
      const user = yield* currentUser
      return {
        user,
        inbox: user ? yield* loadInbox(user.id) : null,
        mailbox: user ? yield* loadMailbox(user.id) : null,
        /** The optional Gmail API sync is switched on for this server. */
        gmailApi: gmailApiEnabled(),
        googleConfigured: googleConfigured(),
        /** Who runs sign-in: Clerk when its keys are set, else Google OAuth, else dev only. */
        signIn: signInProvider(),
        devSignIn: import.meta.env.DEV && signInProvider() !== 'clerk',
      }
    }),
  ),
)

export type Viewer = Awaited<ReturnType<typeof getViewer>>

export const signOut = createServerFn({ method: 'POST' }).handler(() =>
  runServer(endSession.pipe(Effect.as({ ok: true }))),
)

export const getMailbox = createServerFn({ method: 'GET' }).handler(() =>
  runServer(requireUser.pipe(Effect.flatMap((user) => loadMailbox(user.id)))),
)

/**
 * Last onboarding step: "look at email received since <date>". Points the
 * sync cursor at that date; the onboarding page then pumps `syncNow` and the
 * cron carries on in the background.
 */
export const startSync = createServerFn({ method: 'POST' })
  .validator(Schema.toStandardSchemaV1(Schema.Struct({ startDate: Schema.Date })))
  .handler(({ data }) =>
    runServer(
      Effect.gen(function* () {
        const user = yield* requireUser
        const store = yield* Store
        // Clamp to a sane range: not in the future, not more than two years back.
        const now = Date.now()
        const start = new Date(Math.min(now, Math.max(data.startDate.getTime(), now - 2 * 365 * 24 * 3600 * 1000)))
        yield* store.startMailboxSync(user.id, start)
        yield* store.markOnboarded(user.id, new Date())
        return yield* loadMailbox(user.id)
      }),
    ),
  )

/** Last onboarding step, or "I'll add jobs by hand". */
export const finishOnboarding = createServerFn({ method: 'POST' }).handler(() =>
  runServer(
    Effect.gen(function* () {
      const user = yield* requireUser
      const store = yield* Store
      yield* store.markOnboarded(user.id, new Date())
      return { ok: true }
    }),
  ),
)

/** Runs one bounded sync step for the signed-in person and returns where things stand. */
export const syncNow = createServerFn({ method: 'POST' }).handler(() =>
  runServerWithMail(
    Effect.gen(function* () {
      const user = yield* requireUser
      const step = yield* syncStep(user.id)
      return { step, mailbox: yield* loadMailbox(user.id) }
    }),
  ),
)

/** Revokes the grant at Google (best effort) and forgets the token. Applications stay. */
export const disconnectGmail = createServerFn({ method: 'POST' }).handler(() =>
  runServerWithMail(
    Effect.gen(function* () {
      const user = yield* requireUser
      const store = yield* Store
      const sealed = yield* store.disconnectMailbox(user.id)
      if (sealed) {
        const cipher = yield* TokenCipher
        const google = yield* GoogleOAuth
        const token = yield* cipher.decrypt(sealed, user.id).pipe(Effect.option)
        if (Option.isSome(token)) {
          yield* google.revoke(token.value)
        }
      }
      return { ok: true }
    }),
  ),
)

/** Fresh forwarding address. The old one bounces from now on, so forwarding rules must be updated. */
export const rotateInboxAddress = createServerFn({ method: 'POST' }).handler(() =>
  runServer(
    Effect.gen(function* () {
      const user = yield* requireUser
      const store = yield* Store
      yield* store.ensureInbox(user.id, newInboxToken())
      return toInboxView(yield* store.rotateInbox(user.id, newInboxToken()))
    }),
  ),
)

const ImportedMessage = Schema.Struct({
  messageId: Schema.NullOr(Schema.String.check(Schema.isMaxLength(998))),
  inReplyTo: Schema.NullOr(Schema.String.check(Schema.isMaxLength(998))),
  references: Schema.Array(Schema.String).check(Schema.isMaxLength(100)),
  fromAddress: Schema.String.check(Schema.isMaxLength(320)),
  fromName: Schema.NullOr(Schema.String.check(Schema.isMaxLength(320))),
  subject: Schema.String.check(Schema.isMaxLength(2000)),
  date: Schema.NullOr(Schema.Date),
  text: Schema.String.check(Schema.isMaxLength(MAX_TEXT)),
})

/**
 * Past emails from a Google Takeout .mbox. The browser reads the file,
 * keeps job-looking messages from the chosen date on, sorts them oldest
 * first, and sends them here in small batches. Order matters: the
 * confirmation should create an application before the rejection closes it.
 */
export const importMessages = createServerFn({ method: 'POST' })
  .validator(
    Schema.toStandardSchemaV1(
      Schema.Struct({ messages: Schema.Array(ImportedMessage).check(Schema.isMaxLength(IMPORT_BATCH)) }),
    ),
  )
  .handler(({ data }) =>
    runServer(
      Effect.gen(function* () {
        const user = yield* requireUser
        const now = new Date()
        const counts = { recorded: 0, matched: 0, skipped: 0 }
        for (const msg of data.messages) {
          const result = yield* ingestParsedMessage(user.id, { ...msg, references: [...msg.references] }, now)
          if (result.kind === 'recorded') {
            counts.recorded++
            if (result.applicationId) {
              counts.matched++
            }
          } else {
            counts.skipped++
          }
        }
        return counts
      }),
    ),
  )
