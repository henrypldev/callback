import { Effect, Exit } from 'effect'

import { ensureOwner } from './auth/owner'
import { currentImapConfig, imapAddress, syncIntervalMinutes } from './config'
import { syncStep } from './mail/sync'
import { runExit } from './runtime'
import { Store } from './store'

// The background sync: one loop in the server process. While the backfill
// has more to read it steps back to back; once caught up it checks every
// SYNC_INTERVAL_MINUTES. Failures (network, mail server, classifier) are
// recorded on the mailbox by syncStep and retried with backoff, capped at
// the interval, so a laptop waking from sleep catches up on its own.
//
// Why a loop in-process rather than a cron container: there is exactly one
// mailbox and one server, so a timer is the whole scheduler. The lease in
// Store.claimMailbox already makes overlapping runs safe if that changes.

const wakeKey = Symbol.for('job-tracker/background-wake')
const shared = globalThis as typeof globalThis & { [wakeKey]?: () => void }

/** Waits `ms`, or less if `wakeBackgroundSync` is called meanwhile. */
const sleep = (ms: number) =>
  new Promise<void>((resolve) => {
    const timer = setTimeout(done, ms)
    function done() {
      clearTimeout(timer)
      shared[wakeKey] = undefined
      resolve()
    }
    shared[wakeKey] = done
  })

/** Ends the loop's current wait, so a new start date or a rescan starts now rather than in a few minutes. */
export function wakeBackgroundSync() {
  shared[wakeKey]?.()
}

/** On boot: the owner exists, and the mailbox row matches the login (a fixed password clears "login failed"). */
const prepare = Effect.gen(function* () {
  const owner = yield* ensureOwner
  const config = yield* currentImapConfig(owner.id)
  if (config) {
    const store = yield* Store
    yield* store.connectMailbox({ userId: owner.id, provider: 'imap', address: imapAddress(config) })
  }
  return owner.id
})

async function loop() {
  const ready = await runExit(prepare)
  if (Exit.isFailure(ready)) {
    Effect.runFork(Effect.logError('Background sync not started; retrying in a minute.'))
    await sleep(60_000)
    return loop()
  }
  const ownerId = ready.value
  let failures = 0
  for (;;) {
    const intervalMs = syncIntervalMinutes() * 60_000
    const exit = await runExit(syncStep(ownerId))
    const step = Exit.isSuccess(exit) ? exit.value : ({ kind: 'failed', message: 'crashed' } as const)
    if (step.kind === 'ran' && !step.caughtUp) {
      failures = 0
      continue
    }
    failures = step.kind === 'failed' ? failures + 1 : 0
    await sleep(failures > 0 ? Math.min(intervalMs, 15_000 * 2 ** failures) : intervalMs)
  }
}

const startedKey = Symbol.for('job-tracker/background-started')

/** Starts the loop once per process (Vite's dev server may import this module again on edits). */
export function startBackgroundSync() {
  const g = globalThis as typeof globalThis & { [startedKey]?: boolean }
  if (g[startedKey] || process.env.BACKGROUND_SYNC === 'off') {
    return
  }
  g[startedKey] = true
  void loop()
}
