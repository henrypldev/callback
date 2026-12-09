import { Context } from 'effect'
import type { Effect } from 'effect'

import type { EmailProvider } from '~/domain/types'

import type { MailAuthError, MailError } from '../errors'

// Seam for mail providers. Gmail (./gmail.ts) implements `MailProvider`;
// the sync (./sync.ts) and ingest pipeline (../ingest.ts) only see these
// types, and tests provide a fake mailbox.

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

export interface TimeWindow {
  /** Inclusive start. */
  after: Date
  /** Exclusive end. */
  before: Date
}

/** One open mailbox, authorized for this run. */
export interface MailReader {
  /**
   * Ids of messages received in the window that might be about a job search
   * (the provider may pre-filter, e.g. skip Promotions). Returns at most
   * `max` ids; `more` says the window holds more than that.
   */
  list(window: TimeWindow, max: number): Effect.Effect<{ ids: Array<string>; more: boolean }, MailError | MailAuthError>
  get(id: string): Effect.Effect<IncomingEmail, MailError | MailAuthError>
}

export class MailProvider extends Context.Service<
  MailProvider,
  {
    readonly provider: 'gmail'
    /** Trades the stored refresh token for a reader. MailAuthError means the person must reconnect. */
    open(refreshToken: string): Effect.Effect<MailReader, MailError | MailAuthError>
  }
>()('job-tracker/server/mail/MailProvider') {}
