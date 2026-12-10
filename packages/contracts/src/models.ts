import { Schema } from 'effect'

import {
  APPLICATION_STATUSES,
  CHANGE_SOURCES,
  EMAIL_INTENTS,
  EMAIL_PROVIDERS,
  INTERVIEW_KINDS,
  INTERVIEW_OUTCOMES,
  MAILBOX_STATUSES,
  MAIL_PROVIDERS,
  TOKEN_ACCESS,
} from './types'

// The data shapes every part of the app agrees on: what the store returns,
// what the API sends, what clients render. Each is an Effect Schema, so the
// same definition types the code and encodes and validates the JSON on the
// wire (dates travel as ISO strings and come back as Date). Deliberately not
// inferred from Drizzle: any storage adapter can return these.

const NullableString = Schema.NullOr(Schema.String)
const NullableDate = Schema.NullOr(Schema.Date)

export const ApplicationStatus = Schema.Literals(APPLICATION_STATUSES)
export const ChangeSource = Schema.Literals(CHANGE_SOURCES)
export const InterviewKind = Schema.Literals(INTERVIEW_KINDS)
export const InterviewOutcome = Schema.Literals(INTERVIEW_OUTCOMES)

export const User = Schema.Struct({
  id: Schema.String,
  email: Schema.String,
  name: NullableString,
  /** Null until they finish onboarding. */
  onboardedAt: NullableDate,
  createdAt: Schema.Date,
})
export type User = typeof User.Type

/**
 * The IMAP mailbox and where its sync has got to. Credentials are not on
 * this type (or in the database): they live in the server's environment.
 * Server-side only; clients see `MailboxView` (./api.ts).
 */
export const Mailbox = Schema.Struct({
  id: Schema.String,
  userId: Schema.String,
  provider: Schema.Literals(MAIL_PROVIDERS),
  /** Which account and folder, e.g. "imap.gmail.com/you@gmail.com/INBOX". */
  address: Schema.String,
  status: Schema.Literals(MAILBOX_STATUSES),
  /** The person's chosen start date. Null until onboarding finishes. */
  startDate: NullableDate,
  /** UIDVALIDITY of the folder `lastUid` belongs to. */
  uidValidity: NullableString,
  /** Every message up to this UID has been processed. Null: nothing yet. */
  lastUid: Schema.NullOr(Schema.Number),
  /** Date of the newest message processed. */
  cursor: NullableDate,
  /** Messages still to process at the last count. */
  remaining: Schema.Number,
  scanned: Schema.Number,
  matched: Schema.Number,
  lastSyncedAt: NullableDate,
  lastError: NullableString,
  createdAt: Schema.Date,
})
export type Mailbox = typeof Mailbox.Type

const applicationFields = {
  id: Schema.String,
  company: Schema.String,
  role: Schema.String,
  status: ApplicationStatus,
  /** "email" when sync created it from an inbox message. */
  source: ChangeSource,
  location: NullableString,
  jobUrl: NullableString,
  companyDomain: NullableString,
  notes: NullableString,
  appliedAt: Schema.Date,
  lastActivityAt: Schema.Date,
  createdAt: Schema.Date,
  updatedAt: Schema.Date,
}
export const Application = Schema.Struct(applicationFields)
export type Application = typeof Application.Type

export const Interview = Schema.Struct({
  id: Schema.String,
  applicationId: Schema.String,
  round: Schema.Number,
  kind: InterviewKind,
  outcome: InterviewOutcome,
  scheduledAt: NullableDate,
  notes: NullableString,
  sourceEmailId: NullableString,
  createdAt: Schema.Date,
  updatedAt: Schema.Date,
})
export type Interview = typeof Interview.Type

export const Email = Schema.Struct({
  id: Schema.String,
  applicationId: NullableString,
  provider: Schema.Literals(EMAIL_PROVIDERS),
  providerMessageId: Schema.String,
  threadId: NullableString,
  fromAddress: Schema.String,
  fromName: NullableString,
  subject: Schema.String,
  snippet: NullableString,
  receivedAt: Schema.Date,
  intent: Schema.NullOr(Schema.Literals(EMAIL_INTENTS)),
  intentConfidence: Schema.NullOr(Schema.Number),
  classifiedBy: NullableString,
  classifiedAt: NullableDate,
  createdAt: Schema.Date,
})
export type Email = typeof Email.Type

/**
 * A bearer token an AI agent (an MCP client) or a device uses to reach the
 * tracker. The secret itself is shown once when it's created and never
 * stored; `hint` is its last four characters, so you can tell tokens apart.
 */
export const TokenAccess = Schema.Literals(TOKEN_ACCESS)

export const AgentToken = Schema.Struct({
  id: Schema.String,
  /** What it's for, e.g. "Claude Code on my laptop". */
  name: Schema.String,
  hint: Schema.String,
  access: TokenAccess,
  lastUsedAt: NullableDate,
  createdAt: Schema.Date,
})
export type AgentToken = typeof AgentToken.Type

export const StatusEvent = Schema.Struct({
  id: Schema.String,
  applicationId: Schema.String,
  fromStatus: Schema.NullOr(ApplicationStatus),
  toStatus: ApplicationStatus,
  source: ChangeSource,
  emailId: NullableString,
  createdAt: Schema.Date,
})
export type StatusEvent = typeof StatusEvent.Type

/**
 * Another name for a company, learned when the person merged two
 * applications. Emails whose company has this `companyKey` resolve to `company`.
 */
export const CompanyAlias = Schema.Struct({
  key: Schema.String,
  /** As it first appeared, for display. */
  label: Schema.String,
  company: Schema.String,
})
export type CompanyAlias = typeof CompanyAlias.Type

export const ApplicationSummary = Schema.Struct({
  ...applicationFields,
  interviews: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      round: Schema.Number,
      kind: InterviewKind,
      outcome: InterviewOutcome,
      scheduledAt: NullableDate,
    }),
  ),
})
export type ApplicationSummary = typeof ApplicationSummary.Type

export const ApplicationDetail = Schema.Struct({
  ...applicationFields,
  interviews: Schema.Array(Interview),
  emails: Schema.Array(Email),
  statusEvents: Schema.Array(StatusEvent),
})
export type ApplicationDetail = typeof ApplicationDetail.Type
