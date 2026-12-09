// Seam for mail providers. Gmail sync will implement `MailSource` as an
// Effect service; the ingest pipeline (../ingest.ts) only sees `IncomingEmail`.

export interface IncomingEmail {
  provider: 'gmail'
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
