import type { EmailProvider } from '@job-tracker/contracts/types'
import { Context } from 'effect'
import type { Effect, Scope } from 'effect'

import type { MailAuthError, MailError, NotConfigured } from '../errors'

// Seam for reading a mailbox. IMAP (./imap.ts) implements `MailProvider`;
// the sync (./sync.ts) only sees these types, and tests provide a fake.

/** One email, ready for the ingest pipeline (../ingest.ts). */
export interface IncomingEmail {
  provider: EmailProvider
  providerMessageId: string
  threadId: string | null
  fromAddress: string
  fromName: string | null
  subject: string
  snippet: string
  /** Plain-text body, trimmed. Used for classification, not stored. */
  text: string
  receivedAt: Date
}

/** A raw message as the mail server stores it. */
export interface RawMessage {
  uid: number
  /** When the server received it. */
  internalDate: Date
  /** RFC 822 bytes (possibly cut short for huge messages; the text part comes first). */
  source: Uint8Array
}

/** One open folder, for the length of a sync step. */
export interface MailFolder {
  /**
   * Changes when the server renumbers the folder's UIDs (rare: the folder
   * was recreated or restored). A UID saved under another value means nothing.
   */
  readonly uidValidity: string
  /** The UID the next message to arrive will get. */
  readonly uidNext: number
  /**
   * UIDs to process, ascending (oldest first). With `afterUid`, the ones
   * after it; without, everything received since `since`. The provider may
   * pre-filter (Gmail: skip Promotions and Social).
   */
  listUids(opts: { afterUid: number | null; since: Date }): Effect.Effect<Array<number>, MailError>
  fetch(uids: ReadonlyArray<number>): Effect.Effect<Array<RawMessage>, MailError>
}

export class MailProvider extends Context.Service<
  MailProvider,
  {
    /** Null when no mailbox is configured. */
    readonly account: { provider: 'imap'; address: string } | null
    /** Logs in and opens the folder; logs out when the scope closes. */
    open(): Effect.Effect<MailFolder, MailError | MailAuthError | NotConfigured, Scope.Scope>
  }
>()('job-tracker/server/mail/MailProvider') {}
