import { Effect, Layer } from 'effect'
import { ImapFlow } from 'imapflow'
import type { SearchObject } from 'imapflow'

import { imapAddress, imapConfig } from '../config'
import type { ImapConfig } from '../config'
import { MailAuthError, MailError, NotConfigured } from '../errors'
import { MailProvider } from './types'
import type { MailFolder, RawMessage } from './types'

// IMAP, the oldest and most widely supported way to read a mailbox. Why it
// fits a self-hosted app: it's an outbound connection from your computer to
// the mail server, so nothing has to reach *in* (forwarding needed a public
// address), and Gmail accepts an app password, so there's no OAuth app,
// Google verification or token refresh to babysit.
//
// Every message in a folder has a UID that only ever grows, so "what's new"
// is just "UIDs above the last one we processed". UIDs are only meaningful
// together with the folder's UIDVALIDITY, which the sync stores alongside.

/** Biggest message we pull. Job emails are a few KB; this skips big attachments' tails. */
const MAX_SOURCE_BYTES = 512 * 1024

/**
 * Gmail-only search (X-GM-RAW), applied before downloading anything. All
 * Mail also holds what you sent and your drafts, which are never a
 * company's reply. Promotions and Forums are skipped as never job mail.
 * Social stays in: LinkedIn's "your application was sent" lands there.
 */
const GMAIL_PREFILTER = '-in:sent -in:drafts -in:chats -category:promotions -category:forums'

/** The folder holding every message (RFC 6154 \All), e.g. Gmail's "[Gmail]/All Mail". */
async function allMailFolder(client: ImapFlow): Promise<string> {
  const folders = await client.list()
  return folders.find((f) => f.specialUse === String.raw`\All`)?.path ?? 'INBOX'
}

const isAuthFailure = (cause: unknown) =>
  typeof cause === 'object' && cause !== null && 'authenticationFailed' in cause && !!cause.authenticationFailed

function openFolder(config: ImapConfig) {
  return Effect.gen(function* () {
    const client = yield* Effect.acquireRelease(
      Effect.tryPromise({
        try: async () => {
          const c = new ImapFlow({
            host: config.host,
            port: config.port,
            secure: config.secure,
            auth: { user: config.user, pass: config.password },
            logger: false,
            // Don't hang a sync step on a stalled server.
            connectionTimeout: 30_000,
            greetingTimeout: 15_000,
            socketTimeout: 120_000,
          })
          // A dropped connection emits 'error'; unhandled it would crash the process.
          c.on('error', (error: unknown) => Effect.runFork(Effect.logWarning('IMAP connection error', error)))
          await c.connect()
          return c
        },
        catch: (cause) =>
          isAuthFailure(cause) ? new MailAuthError({ cause }) : new MailError({ operation: 'connect', cause }),
      }),
      (c) => Effect.promise(() => c.logout().catch(() => c.close())),
    )

    const mailbox = yield* Effect.tryPromise({
      try: async () => client.mailboxOpen(config.folder ?? (await allMailFolder(client)), { readOnly: true }),
      catch: (cause) => new MailError({ operation: `open ${config.folder ?? 'All Mail'}`, cause }),
    })
    const gmail = client.capabilities.has('X-GM-EXT-1')

    const folder: MailFolder = {
      uidValidity: String(mailbox.uidValidity),
      uidNext: mailbox.uidNext,

      listUids: ({ afterUid, since }) =>
        Effect.tryPromise({
          try: async () => {
            const query: SearchObject = afterUid === null ? { since } : { uid: `${afterUid + 1}:*` }
            if (gmail) {
              query.gmraw = GMAIL_PREFILTER
            }
            const uids = (await client.search(query, { uid: true })) || []
            // "n:*" always matches the newest message, even when its UID is below n.
            return uids.filter((u) => afterUid === null || u > afterUid).toSorted((a, b) => a - b)
          },
          catch: (cause) => new MailError({ operation: 'search', cause }),
        }),

      fetch: (uids) =>
        uids.length === 0
          ? Effect.succeed([])
          : Effect.tryPromise({
              try: async () => {
                const out: Array<RawMessage> = []
                const query = { uid: true, internalDate: true, source: { maxLength: MAX_SOURCE_BYTES } }
                for await (const msg of client.fetch(uids.join(','), query, { uid: true })) {
                  if (msg.source) {
                    out.push({
                      uid: msg.uid,
                      internalDate: new Date(msg.internalDate ?? Date.now()),
                      source: new Uint8Array(msg.source),
                    })
                  }
                }
                return out.toSorted((a, b) => a.uid - b.uid)
              },
              catch: (cause) => new MailError({ operation: 'fetch', cause }),
            }),
    }
    return folder
  })
}

export const ImapProviderLive = Layer.sync(MailProvider, () => {
  const config = imapConfig()
  return MailProvider.of({
    account: config ? { provider: 'imap', address: imapAddress(config) } : null,
    open: () => (config ? openFolder(config) : Effect.fail(new NotConfigured({ name: 'IMAP_USER / IMAP_PASSWORD' }))),
  })
})
