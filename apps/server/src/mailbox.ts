import type { ImapLoginInput, ImportedMessage, MailboxView } from '@job-tracker/contracts/api'
import { MailLoginFailed } from '@job-tracker/contracts/errors'
import type { Mailbox } from '@job-tracker/contracts/models'
import { Effect } from 'effect'

import { wakeBackgroundSync } from './background'
import { currentImapConfig, imapAddress, savedImapConfig } from './config'
import type { ImapConfig } from './config'
import { ingestParsedMessage } from './ingest'
import { checkLogin } from './mail/imap'
import { syncStep } from './mail/sync'
import { Store } from './store'

// The mailbox as the owner drives it: onboarding's start date, "Check now",
// "Rescan from scratch" and the .mbox import, behind the HTTP API's mailbox
// endpoints.

function toView(m: Mailbox, config: ImapConfig): MailboxView {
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
 * The mailbox for the current IMAP login, or null when there is none.
 * The row is created (or replaced, if the login now names another account)
 * here and at startup, so a client never sees a mailbox for an account that's gone.
 */
export const loadMailbox = Effect.fn('loadMailbox')(function* (userId: string) {
  const store = yield* Store
  const config = yield* currentImapConfig(userId)
  if (!config) {
    return null
  }
  const address = imapAddress(config)
  const existing = yield* store.getMailbox(userId)
  const mailbox =
    existing && existing.address === address
      ? existing
      : yield* store.connectMailbox({ userId, provider: 'imap', address })
  return toView(mailbox, config)
})

/**
 * Tries the login, saves it, and points the mailbox at it. A refused login
 * goes back to active (connectMailbox), and the background sync wakes up.
 */
export const saveImapLogin = Effect.fn('saveImapLogin')(function* (userId: string, input: ImapLoginInput) {
  const store = yield* Store
  const login = {
    host: input.host.trim().toLowerCase(),
    username: input.user.trim(),
    // Gmail shows app passwords in groups of four ("abcd efgh ijkl mnop"); spaces aren't part of it.
    password: input.password.replaceAll(' ', ''),
  }
  const config = savedImapConfig(login)
  yield* checkLogin(config).pipe(
    Effect.mapError(
      (e) =>
        new MailLoginFailed({
          reason:
            e._tag === 'MailAuthError'
              ? `${login.host} refused the login for ${login.username}. Check the app password.`
              : `Couldn't reach ${login.host}. Check the server name.`,
        }),
    ),
  )
  yield* store.saveImapLogin(userId, login)
  yield* store.connectMailbox({ userId, provider: 'imap', address: imapAddress(config) })
  wakeBackgroundSync()
})

const TWO_YEARS_MS = 2 * 365 * 24 * 3600 * 1000

/**
 * Onboarding's last step: "read email received since <date>". Points the
 * sync at that date (not in the future, at most two years back) and wakes
 * the background loop.
 */
export const startMailboxSync = Effect.fn('startMailboxSync')(function* (userId: string, startDate: Date) {
  const store = yield* Store
  yield* loadMailbox(userId) // makes sure the row exists
  const now = Date.now()
  yield* store.startMailboxSync(userId, new Date(Math.min(now, Math.max(startDate.getTime(), now - TWO_YEARS_MS))))
  yield* store.markOnboarded(userId, new Date())
  wakeBackgroundSync()
  return yield* loadMailbox(userId)
})

/**
 * "Rescan from scratch": forget what email told us and read the mailbox
 * again from the start date, so emails already seen are classified and
 * named again with today's rules. Applications added by hand stay; emails
 * attached to them are re-read and re-attached.
 */
export const rescanMailbox = Effect.fn('rescanMailbox')(function* (userId: string) {
  const store = yield* Store
  yield* loadMailbox(userId)
  const result = yield* store.rescanMailbox(userId, new Date())
  if (result === 'started') {
    wakeBackgroundSync()
  }
  return { result, mailbox: yield* loadMailbox(userId) }
})

/** Runs one bounded sync step now and returns where things stand. */
export const syncMailboxNow = Effect.fn('syncMailboxNow')(function* (userId: string) {
  const step = yield* syncStep(userId)
  return { step, mailbox: yield* loadMailbox(userId) }
})

/**
 * Past emails from a Google Takeout .mbox, oldest first. Order matters: the
 * confirmation should create an application before the rejection closes it.
 */
export const importMessages = Effect.fn('importMessages')(function* (
  userId: string,
  messages: ReadonlyArray<typeof ImportedMessage.Type>,
) {
  const now = new Date()
  const counts = { recorded: 0, matched: 0, skipped: 0 }
  for (const msg of messages) {
    const result = yield* ingestParsedMessage(userId, { ...msg, references: [...msg.references] }, now)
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
})

/** Settings › Pause: the background sync leaves the mailbox alone until it's resumed. */
export const setMailboxPaused = Effect.fn('setMailboxPaused')(function* (userId: string, paused: boolean) {
  const store = yield* Store
  yield* loadMailbox(userId)
  yield* store.setMailboxPaused(userId, paused)
  if (!paused) {
    wakeBackgroundSync()
  }
  return yield* loadMailbox(userId)
})
