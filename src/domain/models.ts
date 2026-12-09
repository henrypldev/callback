import type { ApplicationStatus, ChangeSource, EmailIntent, InterviewKind, InterviewOutcome } from './types'

// Plain data shapes shared by every storage adapter. Deliberately not
// inferred from Drizzle: a SQLite, MySQL or Mongo adapter should be able to
// return these without importing the Postgres schema.

export interface Application {
  id: string
  company: string
  role: string
  status: ApplicationStatus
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
  provider: 'gmail'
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
