import { Effect } from 'effect'

import { TokenCipher } from '../auth/crypto'
import { ingestEmail } from '../ingest'
import { Store } from '../store/Store'
import { MailProvider } from './types'

// Gmail sync: one design for both the first backfill and staying up to date.
//
// Each mailbox has a *cursor*: "every message received before this instant
// has been processed". Onboarding sets it to the start date the person
// picked. A sync step walks forward in time windows [cursor, cursor + window),
// processes each window oldest-first, and saves the cursor after every
// window. When the cursor reaches "now" the backfill is done, and every later
// step is the same walk over the few minutes since the last one.
//
// Why walk forward in time instead of paging Gmail's newest-first list?
// Order matters: the confirmation should create the application before the
// rejection closes it, and interview rounds should be numbered in the order
// they happened. Gmail's list is always newest-first, but its search accepts
// `after:`/`before:` with second precision, so small windows give us
// oldest-first order for free.
//
// The window adapts: a window holding more messages than one step can take is
// halved and retried (listing is cheap), a quiet one doubles the next. Busy
// weeks shrink to hours, quiet months pass in one call.
//
// Bounded work per step: Workers on the free plan allow 50 outbound requests
// per invocation, so a step makes at most ~30 (1 token refresh + up to
// `maxLists` searches + `maxMessages` fetches). The onboarding page calls
// steps back to back for a fast first sync; the cron (server.ts) keeps
// stepping after you leave.
//
// Safe to crash or overlap:
// - a lease (`claimMailbox`) means one step runs per mailbox at a time, so
//   the cron and the onboarding page never process the same mail together.
//   If a step dies, the lease simply expires.
// - progress is saved per window, so a crash replays at most one window, and
//   replaying is harmless: stored emails are skipped by message id, and the
//   insert in Store.applyEmail is idempotent anyway.

export interface StepBudget {
  /** Most messages fetched and classified in one step. */
  maxMessages: number
  /** Most searches in one step (window halvings count). */
  maxLists: number
}

export const DEFAULT_STEP: StepBudget = { maxMessages: 20, maxLists: 8 }

const MIN_WINDOW_SECONDS = 60
const MAX_WINDOW_SECONDS = 30 * 24 * 3600
/** Don't advance past now − this. Gives Gmail's search index time to catch up with new mail. */
const SETTLE_MS = 5 * 60 * 1000
/** Longer than any step can run. If a step dies, the next run can take over after this. */
const LEASE_MS = 3 * 60 * 1000

export type StepResult =
  /** Someone else is syncing this mailbox, or it isn't connected/started. */
  | { kind: 'skipped' }
  | { kind: 'needs_reauth' }
  | { kind: 'failed'; message: string }
  | { kind: 'ran'; caughtUp: boolean; fetched: number; matched: number }

export const syncStep = Effect.fn('syncStep')(function* (
  userId: string,
  opts: { budget?: StepBudget; now?: Date } = {},
) {
  const store = yield* Store
  const now = opts.now ?? new Date()
  const budget = opts.budget ?? DEFAULT_STEP

  const mailbox = yield* store.claimMailbox(userId, now, new Date(now.getTime() + LEASE_MS))
  if (!mailbox?.cursor) {
    return { kind: 'skipped' } satisfies StepResult
  }

  const walk = Effect.gen(function* () {
    const cipher = yield* TokenCipher
    const provider = yield* MailProvider
    const refreshToken = yield* cipher.decrypt(mailbox.refreshTokenEnc, mailbox.userId)
    const reader = yield* provider.open(refreshToken)

    const horizon = new Date(now.getTime() - SETTLE_MS)
    let cursor = mailbox.cursor ?? horizon
    let window = mailbox.windowSeconds
    let fetched = 0
    let matched = 0
    let lists = 0

    while (cursor < horizon && lists < budget.maxLists && fetched < budget.maxMessages) {
      const end = new Date(Math.min(cursor.getTime() + window * 1000, horizon.getTime()))
      lists++
      const page = yield* reader.list({ after: cursor, before: end }, budget.maxMessages)
      if (page.more && window > MIN_WINDOW_SECONDS) {
        window = Math.max(MIN_WINDOW_SECONDS, Math.floor(window / 2))
        continue
      }
      if (page.more) {
        // A single minute with more job-filtered mail than a whole step. We
        // take the first page and move on rather than stall forever.
        yield* Effect.logWarning(`Mailbox ${mailbox.id}: over ${budget.maxMessages} messages in one minute`)
      }

      const known = yield* store.knownMessageIds(userId, provider.provider, page.ids)
      const fresh = page.ids.filter((id) => !known.has(id))
      if (fetched > 0 && fetched + fresh.length > budget.maxMessages) {
        break // doesn't fit in what's left of this step; the next step starts here.
      }

      const messages = yield* Effect.forEach(fresh, (id) => reader.get(id), { concurrency: 5 })
      messages.sort((a, b) => a.receivedAt.getTime() - b.receivedAt.getTime())
      let windowMatched = 0
      for (const msg of messages) {
        const result = yield* ingestEmail(userId, msg)
        if (result.kind === 'recorded' && result.applicationId) {
          windowMatched++
        }
      }

      fetched += fresh.length
      matched += windowMatched
      cursor = end
      if (!page.more) {
        window = Math.min(MAX_WINDOW_SECONDS, window * 2)
      }
      yield* store.recordSyncProgress(mailbox.id, {
        cursor,
        windowSeconds: window,
        scannedDelta: fresh.length,
        matchedDelta: windowMatched,
      })
    }

    return { kind: 'ran', caughtUp: cursor >= horizon, fetched, matched } satisfies StepResult
  })

  return yield* walk.pipe(
    Effect.tap(() => store.releaseMailbox(mailbox.id, { syncedAt: now, error: null })),
    // Google refused the token, or we can't decrypt it (key rotated): only a
    // fresh connection fixes either, so stop retrying and ask the person.
    Effect.catchTag(['MailAuthError', 'TokenCryptoError'], (e) =>
      store
        .releaseMailbox(mailbox.id, { syncedAt: now, error: e.message, status: 'needs_reauth' })
        .pipe(Effect.as({ kind: 'needs_reauth' } satisfies StepResult as StepResult)),
    ),
    // Anything else (Gmail hiccup, classifier outage, DB blip): record it,
    // free the lease, and let the next run retry from the saved cursor.
    Effect.catch((error) =>
      Effect.logError('syncStep failed', error).pipe(
        Effect.andThen(store.releaseMailbox(mailbox.id, { syncedAt: now, error: error.message })),
        Effect.as({ kind: 'failed', message: error.message } satisfies StepResult as StepResult),
      ),
    ),
  )
})

/**
 * Cron entry: give a few mailboxes one step each. Mailboxes still
 * backfilling go every run; caught-up ones every `idleMinutes`.
 */
export const syncDueMailboxes = Effect.fn('syncDueMailboxes')(function* (opts: {
  steps: number
  idleMinutes: number
  now?: Date
}) {
  const store = yield* Store
  const now = opts.now ?? new Date()
  const userIds = yield* store.listMailboxesToSync(
    {
      now,
      behindBefore: new Date(now.getTime() - 2 * SETTLE_MS),
      idleBefore: new Date(now.getTime() - opts.idleMinutes * 60_000),
    },
    opts.steps,
  )
  return yield* Effect.forEach(userIds, (userId) => syncStep(userId, { now }), { concurrency: 1 })
})
