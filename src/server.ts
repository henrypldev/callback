import handler from '@tanstack/react-start/server-entry'
import { env } from 'cloudflare:workers'
import { Exit, Layer } from 'effect'

import { parseMessage } from './lib/mime'
import { gmailApiEnabled } from './server/config'
import { receiveInboundEmail } from './server/inbound/receive'
import { syncDueMailboxes } from './server/mail/sync'
import { AppLayer, MailLayer, runExit } from './server/runtime'

// Worker entry point. TanStack Start handles HTTP. We add:
// - `email`: Cloudflare Email Routing hands us every message sent to
//   <token>@<INBOUND_EMAIL_DOMAIN> (a catch-all rule pointing at this Worker).
//   This is how forwarded job emails arrive.
// - `scheduled`: the Cron Trigger in wrangler.jsonc, for the optional Gmail
//   API sync (off unless GMAIL_API_SYNC is "on").

/** Cloudflare's inbound limit is 25 MiB; job emails are tiny, so anything near it is a big attachment we don't need. */
const MAX_EMAIL_BYTES = 20 * 1024 * 1024

async function receiveEmail(message: ForwardableEmailMessage) {
  const domain = env.INBOUND_EMAIL_DOMAIN
  if (!domain) {
    message.setReject('This server does not accept email (INBOUND_EMAIL_DOMAIN is not set)')
    return
  }
  if (message.rawSize > MAX_EMAIL_BYTES) {
    message.setReject('Message too large')
    return
  }

  let parsed
  try {
    parsed = await parseMessage(message.raw)
  } catch {
    // Retrying an unparseable message won't help: bounce it for good.
    message.setReject('Could not read this message')
    return
  }

  const exit = await runExit(
    receiveInboundEmail({ recipient: message.to, envelopeFrom: message.from, message: parsed, domain }),
    AppLayer,
  )
  if (Exit.isFailure(exit)) {
    // Database down, classifier outage… Throwing makes Cloudflare answer
    // with a temporary SMTP error (4xx), so the sending server (Gmail)
    // retries later. Safe because ingest is idempotent on Message-ID.
    throw new Error('Could not process inbound email, sender will retry')
  }
  if (exit.value.kind === 'unknown_recipient') {
    // Permanent 5xx: the sender gets a bounce. Covers rotated addresses.
    message.setReject('No such address')
  }
}

/**
 * Sync steps per cron run. Each step makes up to ~30 requests to Google, and
 * the Workers free plan allows 50 per invocation, so the default is 1. On a
 * paid plan (10,000 per invocation) raise it to sync more mailboxes per minute.
 */
const stepsPerRun = () => Math.max(1, Number(env.SYNC_STEPS_PER_RUN) || 1)

async function runScheduledSync() {
  if (!gmailApiEnabled()) {
    return
  }
  // Failures are already logged with their cause by runExit. Usually missing
  // config (GOOGLE_CLIENT_ID, TOKEN_ENCRYPTION_KEY) or the database being down.
  await runExit(syncDueMailboxes({ steps: stepsPerRun(), idleMinutes: 10 }), Layer.mergeAll(AppLayer, MailLayer))
}

export default {
  fetch: (request) => handler.fetch(request),
  email: (message) => receiveEmail(message),
  scheduled(_controller, _env, ctx) {
    ctx.waitUntil(runScheduledSync())
  },
} satisfies ExportedHandler<Env>
