import { looksJobRelated } from '@job-tracker/domain/inbound'
import { parseMessage } from '@job-tracker/domain/mime'
import { Effect } from 'effect'

import { currentImapConfig } from '../config'
import { NotConfigured } from '../errors'
import { ingestParsedMessage } from '../ingest'
import { Store } from '../store/Store'
import { MailProvider } from './types'

// Mailbox sync: one design for both the first backfill and staying up to date.
//
// IMAP gives every message in a folder a UID that only grows. The mailbox
// row remembers the last UID we processed. A step asks the server for the
// UIDs after it (or, the first time, for everything since the start date
// the person picked), takes the oldest batch, and saves the new last UID.
// When nothing is left the backfill is done, and every later step is the
// same question over the few messages that arrived since.
//
// Oldest first matters: the confirmation should create the application
// before the rejection closes it, and interview rounds should be numbered in
// the order they happened. Ascending UIDs give that order for free.
//
// Cheap on the classifier: the server pre-filters where it can (Gmail skips
// Promotions/Social), and anything without a job word or an ATS sender is
// skipped before classification (domain/inbound.ts `looksJobRelated`).
//
// Safe to crash or overlap:
// - a lease (`claimMailbox`) means one step runs at a time, so the
//   background loop and a "Check now" click never process the same mail.
//   If a step dies, the lease simply expires.
// - progress is saved per batch, so a crash replays at most one batch, and
//   replaying is harmless: emails are keyed by Message-ID and the insert in
//   Store.applyEmail is idempotent.
// - if the server renumbers the folder (UIDVALIDITY changes), we rescan from
//   the start date; the same Message-ID keying makes that a no-op for mail
//   we already have.

/** Messages per step. Small enough to show progress often and to finish well inside the lease. */
export const BATCH_SIZE = 25
/** Longer than any step can run. If a step dies, the next run can take over after this. */
const LEASE_MS = 5 * 60 * 1000

export type StepResult =
  /** Someone else is syncing, or there's no mailbox / start date yet. */
  | { kind: 'skipped' }
  | { kind: 'login_failed' }
  | { kind: 'failed'; message: string }
  | { kind: 'ran'; caughtUp: boolean; fetched: number; matched: number }

export const syncStep = Effect.fn('syncStep')(function* (
  userId: string,
  opts: { batchSize?: number; now?: Date } = {},
) {
  const store = yield* Store
  const now = opts.now ?? new Date()
  const batchSize = opts.batchSize ?? BATCH_SIZE

  const mailbox = yield* store.claimMailbox(userId, now, new Date(now.getTime() + LEASE_MS))
  if (!mailbox?.startDate) {
    return { kind: 'skipped' } satisfies StepResult
  }
  const startDate = mailbox.startDate

  const walk = Effect.scoped(
    Effect.gen(function* () {
      const provider = yield* MailProvider
      const config = yield* currentImapConfig(userId)
      if (!config) {
        return yield* new NotConfigured({ name: 'an IMAP login' })
      }
      const folder = yield* provider.open(config)
      const sameFolder = mailbox.uidValidity === folder.uidValidity
      const afterUid = sameFolder ? mailbox.lastUid : null

      const pending = yield* folder.listUids({ afterUid, since: startDate })
      const batch = pending.slice(0, batchSize)
      const messages = yield* folder.fetch(batch)

      let matched = 0
      for (const raw of messages) {
        if (raw.internalDate < startDate) {
          continue // IMAP's SINCE is day-granular; drop the part of the first day before the start.
        }
        const parsed = yield* Effect.tryPromise(() => parseMessage(raw.source)).pipe(
          Effect.tapError((error) => Effect.logWarning(`Skipping unreadable message UID ${raw.uid}`, error)),
          Effect.option,
        )
        if (parsed._tag === 'None' || !looksJobRelated(parsed.value)) {
          continue
        }
        const result = yield* ingestParsedMessage(userId, parsed.value, raw.internalDate)
        if (result.kind === 'recorded' && result.applicationId) {
          matched++
        }
      }
      const newest = messages.reduce<Date | null>((d, m) => (d && d > m.internalDate ? d : m.internalDate), null)

      // Nothing to do on a first scan still moves us to "everything up to
      // the newest UID is done", so the next step asks only for new mail.
      const lastUid = batch.at(-1) ?? afterUid ?? folder.uidNext - 1
      const remaining = pending.length - batch.length
      if (lastUid !== mailbox.lastUid || !sameFolder || messages.length > 0) {
        yield* store.recordSyncProgress(mailbox.id, {
          uidValidity: folder.uidValidity,
          lastUid,
          cursor: newest,
          remaining,
          scannedDelta: batch.length,
          matchedDelta: matched,
        })
      }
      return { kind: 'ran', caughtUp: remaining === 0, fetched: batch.length, matched } satisfies StepResult
    }),
  )

  return yield* walk.pipe(
    Effect.tap(() => store.releaseMailbox(mailbox.id, { syncedAt: now, error: null })),
    // The server refused the login: retrying every few minutes won't fix a
    // wrong password (and can get the account rate-limited), so stop until
    // someone saves another login.
    Effect.catchTag(['MailAuthError', 'NotConfigured'], (e) =>
      store
        .releaseMailbox(mailbox.id, { syncedAt: now, error: e.message, status: 'login_failed' })
        .pipe(Effect.as({ kind: 'login_failed' } satisfies StepResult as StepResult)),
    ),
    // Anything else (network hiccup, classifier outage, DB blip): record it,
    // free the lease, and let the next run retry from the saved position.
    Effect.catch((error) =>
      Effect.logError('syncStep failed', error).pipe(
        Effect.andThen(store.releaseMailbox(mailbox.id, { syncedAt: now, error: error.message })),
        Effect.as({ kind: 'failed', message: error.message } satisfies StepResult as StepResult),
      ),
    ),
  )
})
