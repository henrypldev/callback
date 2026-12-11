import type { ImportedMessage, MailboxView } from '@job-tracker/contracts/api'
import type { Mailbox } from '@job-tracker/contracts/models'
import { Effect } from 'effect'

import { wakeBackgroundSync } from './background'
import { imapConfig } from './config'
import { ingestParsedMessage } from './ingest'
import { syncStep } from './mail/sync'
import { MailProvider } from './mail/types'
import { Store } from './store'

// The mailbox as the owner drives it: onboarding's start date, "Check now",
// "Rescan from scratch" and the .mbox import, behind the HTTP API's mailbox
// endpoints.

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
 * and at startup, so a client never sees a mailbox for an account that's gone.
 */
export const loadMailbox = Effect.fn('loadMailbox')(function* (userId: string) {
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
