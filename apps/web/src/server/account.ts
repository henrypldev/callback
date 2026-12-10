import type { Mailbox } from '@job-tracker/contracts/models'
import { IMPORT_BATCH } from '@job-tracker/domain/inbound'
import { MAX_TEXT } from '@job-tracker/domain/mime'
import { secretsMatch } from '@job-tracker/server/auth/crypto'
import { ensureOwner, passwordRequired } from '@job-tracker/server/auth/owner'
import { wakeBackgroundSync } from '@job-tracker/server/background'
import { appPassword, classifierConfig, imapConfig } from '@job-tracker/server/config'
import { ingestParsedMessage } from '@job-tracker/server/ingest'
import { syncStep } from '@job-tracker/server/mail/sync'
import { MailProvider } from '@job-tracker/server/mail/types'
import { runServer } from '@job-tracker/server/runtime'
import { Store } from '@job-tracker/server/store/index'
import { createServerFn } from '@tanstack/react-start'
import { Effect, Schema } from 'effect'

import { currentUser, endSession, requireUser, startSession } from './auth/session'

// Server functions for the owner: who am I, sign-in, onboarding, the mailbox
// and .mbox import. Same pattern as ./applications.ts.

/** What the UI may know about the mailbox. Never credentials. */
export interface MailboxView {
  /** The IMAP login, e.g. you@gmail.com. */
  user: string
  host: string
  folder: string
  status: Mailbox['status']
  startDate: Date | null
  cursor: Date | null
  scanned: number
  matched: number
  remaining: number
  lastSyncedAt: Date | null
  lastError: string | null
  /** 0–1: messages processed out of those found since the start date. */
  progress: number
  caughtUp: boolean
}

function toView(m: Mailbox): MailboxView | null {
  const config = imapConfig()
  if (!config) {
    return null
  }
  const caughtUp = m.lastUid !== null && m.remaining === 0
  const total = m.scanned + m.remaining
  return {
    user: config.user,
    host: config.host,
    folder: config.folder ?? 'All Mail',
    status: m.status,
    startDate: m.startDate,
    cursor: m.cursor,
    scanned: m.scanned,
    matched: m.matched,
    remaining: m.remaining,
    lastSyncedAt: m.lastSyncedAt,
    lastError: m.lastError,
    progress: caughtUp ? 1 : total > 0 ? m.scanned / total : 0,
    caughtUp,
  }
}

/**
 * The mailbox for the configured IMAP account, or null when none is set.
 * The row is created (or replaced, if .env now names another account) here
 * and at startup, so the UI never sees a mailbox for an account that's gone.
 */
const loadMailbox = (userId: string) =>
  Effect.gen(function* () {
    const provider = yield* MailProvider
    const store = yield* Store
    const account = provider.account
    if (!account) {
      return null
    }
    const existing = yield* store.getMailbox(userId)
    const mailbox =
      existing && existing.address === account.address
        ? existing
        : yield* store.connectMailbox({ userId, provider: account.provider, address: account.address })
    return toView(mailbox)
  })

/** Called by the root route on every navigation to decide where you may go. */
export const getViewer = createServerFn({ method: 'GET' }).handler(() =>
  runServer(
    Effect.gen(function* () {
      const user = yield* currentUser
      const classifier = classifierConfig()
      return {
        user,
        mailbox: user ? yield* loadMailbox(user.id) : null,
        /** IMAP_USER and IMAP_PASSWORD are set. */
        imapConfigured: imapConfig() !== null,
        passwordRequired: passwordRequired(),
        classifier:
          classifier.kind === 'jev'
            ? { kind: 'jev' as const, fallbackReason: null }
            : { kind: 'heuristic' as const, fallbackReason: classifier.reason },
      }
    }),
  ),
)

export type Viewer = Awaited<ReturnType<typeof getViewer>>

/**
 * Checks APP_PASSWORD and starts a session. A wrong guess costs a second, so
 * guessing a decent password over the network is hopeless.
 */
export const signIn = createServerFn({ method: 'POST' })
  .validator(Schema.toStandardSchemaV1(Schema.Struct({ password: Schema.String.check(Schema.isMaxLength(1000)) })))
  .handler(({ data }) =>
    runServer(
      Effect.gen(function* () {
        const expected = appPassword()
        if (!expected) {
          return { ok: true }
        }
        if (!(yield* Effect.promise(() => secretsMatch(data.password, expected)))) {
          yield* Effect.sleep('1 second')
          return { ok: false }
        }
        const owner = yield* ensureOwner
        yield* startSession(owner.id)
        return { ok: true }
      }),
    ),
  )

export const signOut = createServerFn({ method: 'POST' }).handler(() =>
  runServer(endSession.pipe(Effect.as({ ok: true }))),
)

/**
 * Onboarding's last step: "read email received since <date>". Points the
 * sync at that date; the onboarding page then pumps `syncNow` and the
 * background loop carries on after you leave.
 */
export const startSync = createServerFn({ method: 'POST' })
  .validator(Schema.toStandardSchemaV1(Schema.Struct({ startDate: Schema.Date })))
  .handler(({ data }) =>
    runServer(
      Effect.gen(function* () {
        const user = yield* requireUser
        const store = yield* Store
        yield* loadMailbox(user.id) // makes sure the row exists
        // Clamp to a sane range: not in the future, not more than two years back.
        const now = Date.now()
        const start = new Date(Math.min(now, Math.max(data.startDate.getTime(), now - 2 * 365 * 24 * 3600 * 1000)))
        yield* store.startMailboxSync(user.id, start)
        yield* store.markOnboarded(user.id, new Date())
        wakeBackgroundSync()
        return yield* loadMailbox(user.id)
      }),
    ),
  )

/**
 * "Rescan from scratch": forget what email told us and read the mailbox
 * again from the start date, so emails already seen are classified and
 * named again with today's rules. Applications added by hand stay; emails
 * attached to them are re-read and re-attached.
 */
export const rescanMailbox = createServerFn({ method: 'POST' }).handler(() =>
  runServer(
    Effect.gen(function* () {
      const user = yield* requireUser
      const store = yield* Store
      yield* loadMailbox(user.id)
      const result = yield* store.rescanMailbox(user.id, new Date())
      if (result === 'started') {
        wakeBackgroundSync()
      }
      return { result, mailbox: yield* loadMailbox(user.id) }
    }),
  ),
)

/** Onboarding without a mailbox: "I'll add jobs by hand". */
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

/** Runs one bounded sync step now and returns where things stand. */
export const syncNow = createServerFn({ method: 'POST' }).handler(() =>
  runServer(
    Effect.gen(function* () {
      const user = yield* requireUser
      const step = yield* syncStep(user.id)
      return { step, mailbox: yield* loadMailbox(user.id) }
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
