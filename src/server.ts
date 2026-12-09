import handler from '@tanstack/react-start/server-entry'
import { env } from 'cloudflare:workers'
import { Exit, Layer } from 'effect'

import { syncDueMailboxes } from './server/mail/sync'
import { AppLayer, MailLayer, runExit } from './server/runtime'

// Worker entry point. TanStack Start handles HTTP; we add a `scheduled`
// handler for the Cron Trigger in wrangler.jsonc, which keeps every
// connected Gmail in sync while nobody has the app open.

/**
 * Sync steps per cron run. Each step makes up to ~30 requests to Google, and
 * the Workers free plan allows 50 per invocation, so the default is 1. On a
 * paid plan (10,000 per invocation) raise it to sync more mailboxes per minute.
 */
const stepsPerRun = () => Math.max(1, Number(env.SYNC_STEPS_PER_RUN) || 1)

async function runScheduledSync() {
  const exit = await runExit(
    syncDueMailboxes({ steps: stepsPerRun(), idleMinutes: 10 }),
    Layer.mergeAll(AppLayer, MailLayer),
  )
  if (Exit.isFailure(exit)) {
    // Already logged with its cause by runExit. Usually missing config
    // (GOOGLE_CLIENT_ID, TOKEN_ENCRYPTION_KEY) or the database being down.
    return
  }
}

export default {
  fetch: (request) => handler.fetch(request),
  scheduled(_controller, _env, ctx) {
    ctx.waitUntil(runScheduledSync())
  },
} satisfies ExportedHandler<Env>
