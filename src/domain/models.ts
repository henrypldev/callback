import type {
  ApplicationStatus,
  ChangeSource,
  EmailIntent,
  EmailProvider,
  InterviewKind,
  InterviewOutcome,
  MailboxStatus,
} from './types'

// Plain data shapes shared by every storage adapter. Deliberately not
// inferred from Drizzle: a SQLite, MySQL or Mongo adapter should be able to
// return these without importing the Postgres schema.

export interface User {
  id: string
  email: string
  name: string | null
  avatarUrl: string | null
  /** Null until they finish onboarding. */
  onboardedAt: Date | null
  createdAt: Date
}

/**
 * A connected Gmail account and where its sync has got to. The encrypted
 * refresh token is deliberately not on this type: only the sync code asks
 * the store for it, so it can't leak into a page by accident.
 */
export interface Mailbox {
  id: string
  userId: string
  provider: 'gmail'
  address: string
  status: MailboxStatus
  /** The person's chosen start date. Null until onboarding finishes. */
  startDate: Date | null
  /** Every message received before this instant has been processed. */
  cursor: Date | null
  /** Size of the next search window. Shrinks on busy days, grows on quiet ones. */
  windowSeconds: number
  scanned: number
  matched: number
  lastSyncedAt: Date | null
  lastError: string | null
  createdAt: Date
}

/**
 * A person's forwarding address (`<token>@<INBOUND_EMAIL_DOMAIN>`) and what
 * has arrived at it. One per person.
 */
export interface Inbox {
  id: string
  userId: string
  /** The local part of the address. Secret-ish: knowing it lets you email the tracker. */
  token: string
  /** Emails received (job-related or not). */
  received: number
  /** Emails that were attached to an application. */
  matched: number
  lastReceivedAt: Date | null
  /** Envelope sender of the latest email, i.e. the account that forwarded it. */
  lastForwardedBy: string | null
  /** Latest Gmail forwarding confirmation sent to this address, shown in onboarding. */
  forwardingRequest: {
    code: string | null
    url: string | null
    requestedBy: string | null
    at: Date
    /** We opened Gmail's confirmation link ourselves and Google accepted it. */
    confirmedAt: Date | null
  } | null
  createdAt: Date
}

export interface Application {
  id: string
  company: string
  role: string
  status: ApplicationStatus
  /** "email" when sync created it from an inbox message. */
  source: ChangeSource
  location: string | null
  jobUrl: string | null
  companyDomain: string | null
  notes: string | null
  appliedAt: Date
  lastActivityAt: Date
  createdAt: Date
  updatedAt: Date
}

export interface Interview {
  id: string
  applicationId: string
  round: number
  kind: InterviewKind
  outcome: InterviewOutcome
  scheduledAt: Date | null
  notes: string | null
  sourceEmailId: string | null
  createdAt: Date
  updatedAt: Date
}

export interface Email {
  id: string
  applicationId: string | null
  provider: EmailProvider
  providerMessageId: string
  threadId: string | null
  fromAddress: string
  fromName: string | null
  subject: string
  snippet: string | null
  receivedAt: Date
  intent: EmailIntent | null
  intentConfidence: number | null
  classifiedBy: string | null
  classifiedAt: Date | null
  createdAt: Date
}

export interface StatusEvent {
  id: string
  applicationId: string
  fromStatus: ApplicationStatus | null
  toStatus: ApplicationStatus
  source: ChangeSource
  emailId: string | null
  createdAt: Date
}

export type ApplicationSummary = Application & {
  interviews: Array<Pick<Interview, 'id' | 'outcome'>>
}

export type ApplicationDetail = Application & {
  interviews: Array<Interview>
  emails: Array<Email>
  statusEvents: Array<StatusEvent>
}
