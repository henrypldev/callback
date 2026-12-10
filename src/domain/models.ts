import type {
  ApplicationStatus,
  ChangeSource,
  EmailIntent,
  EmailProvider,
  InterviewKind,
  InterviewOutcome,
  MailProviderKind,
  MailboxStatus,
} from './types'

// Plain data shapes shared by every storage adapter. Deliberately not
// inferred from Drizzle: a SQLite, MySQL or Mongo adapter should be able to
// return these without importing the Postgres schema.

export interface User {
  id: string
  email: string
  name: string | null
  /** Null until they finish onboarding. */
  onboardedAt: Date | null
  createdAt: Date
}

/**
 * The IMAP mailbox and where its sync has got to. Credentials are not on
 * this type (or in the database): they live in the server's environment.
 */
export interface Mailbox {
  id: string
  userId: string
  provider: MailProviderKind
  /** Which account and folder, e.g. "imap.gmail.com/you@gmail.com/INBOX". */
  address: string
  status: MailboxStatus
  /** The person's chosen start date. Null until onboarding finishes. */
  startDate: Date | null
  /** UIDVALIDITY of the folder `lastUid` belongs to. */
  uidValidity: string | null
  /** Every message up to this UID has been processed. Null: nothing yet. */
  lastUid: number | null
  /** Date of the newest message processed. */
  cursor: Date | null
  /** Messages still to process at the last count. */
  remaining: number
  scanned: number
  matched: number
  lastSyncedAt: Date | null
  lastError: string | null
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

/**
 * A bearer token an AI agent (an MCP client) uses to reach the tracker. The
 * secret itself is shown once when it's created and never stored; `hint` is
 * its last four characters, so you can tell tokens apart.
 */
export interface AgentToken {
  id: string
  /** What it's for, e.g. "Claude Code on my laptop". */
  name: string
  hint: string
  lastUsedAt: Date | null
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

/**
 * Another name for a company, learned when the person merged two
 * applications. Emails whose company has this `companyKey` resolve to `company`.
 */
export interface CompanyAlias {
  key: string
  /** As it first appeared, for display. */
  label: string
  company: string
}

export type ApplicationSummary = Application & {
  interviews: Array<Pick<Interview, 'id' | 'round' | 'kind' | 'outcome' | 'scheduledAt'>>
}

export type ApplicationDetail = Application & {
  interviews: Array<Interview>
  emails: Array<Email>
  statusEvents: Array<StatusEvent>
}
