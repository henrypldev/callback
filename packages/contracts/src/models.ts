import { Schema } from 'effect'

import {
  AGENT_CLIENTS,
  AGENT_JOBS,
  AGENT_RUN_STATUSES,
  APPLICATION_STATUSES,
  CHANGE_SOURCES,
  EMAIL_INTENTS,
  EMAIL_PROVIDERS,
  INTERVIEW_KINDS,
  INTERVIEW_OUTCOMES,
  MAILBOX_STATUSES,
  MAIL_PROVIDERS,
  QUESTION_ANSWERS,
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
export const AgentClient = Schema.Literals(AGENT_CLIENTS)
export const QuestionAnswer = Schema.Literals(QUESTION_ANSWERS)

/**
 * Who made a change. Agents are named by their app ("Claude"), with the
 * token that did it, so a revoked token's changes keep their name.
 * `via` names the device when you changed it from one (a `full` token),
 * null in the web app.
 */
export const Actor = Schema.Union([
  Schema.Struct({ kind: Schema.Literal('you'), via: NullableString }),
  Schema.Struct({ kind: Schema.Literal('inbox') }),
  Schema.Struct({
    kind: Schema.Literal('agent'),
    name: Schema.String,
    client: AgentClient,
    tokenId: NullableString,
  }),
])
export type Actor = typeof Actor.Type

/**
 * Why a change was made: the email (if any) and the phrase in it that
 * mattered, split so a client can highlight `hit`. An agent may send a
 * quote with no email.
 */
export const Evidence = Schema.Struct({
  emailId: NullableString,
  /** Who sent the email, e.g. "Sam Okafor" or "recruiting@figma.com". */
  from: NullableString,
  before: Schema.String,
  hit: Schema.String,
  after: Schema.String,
})
export type Evidence = typeof Evidence.Type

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
  /** Your notes. Lines starting with // are private: agents never see them. */
  notes: NullableString,
  /** Free text, e.g. "£130–140k". */
  salary: NullableString,
  /** The next thing that isn't an interview: an offer deadline, a take-home due date, a reminder to follow up. */
  followUpAt: NullableDate,
  /** What `followUpAt` is, e.g. "Offer deadline". */
  followUpLabel: NullableString,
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
  /** Which app it's for. Device tokens (`full`) are always "other". */
  client: AgentClient,
  lastUsedAt: NullableDate,
  createdAt: Schema.Date,
})
export type AgentToken = typeof AgentToken.Type

/** A person at the company: a recruiter, an interviewer. */
export const Contact = Schema.Struct({
  id: Schema.String,
  applicationId: Schema.String,
  name: Schema.String,
  /** What they do in this process, e.g. "Recruiter". */
  role: NullableString,
  email: NullableString,
  createdAt: Schema.Date,
})
export type Contact = typeof Contact.Type

/** A note attached to an application, usually prep notes an agent wrote. Shown with its author. */
export const Note = Schema.Struct({
  id: Schema.String,
  applicationId: Schema.String,
  title: NullableString,
  body: Schema.String,
  author: Actor,
  createdAt: Schema.Date,
})
export type Note = typeof Note.Type

/**
 * What one activity entry records, by kind. Clients write the sentence
 * ("Figma booked your technical round") from this plus the application.
 */
export const ActivityChange = Schema.Union([
  Schema.Struct({ kind: Schema.Literal('created'), status: ApplicationStatus }),
  Schema.Struct({ kind: Schema.Literal('status'), from: ApplicationStatus, to: ApplicationStatus }),
  /**
   * `before` and `after` hold the changed fields' values (dates as ISO
   * strings): `before` to undo the edit, `after` to tell whether it still
   * stands. Agents are shown the field names only (notes can hold private lines).
   */
  Schema.Struct({
    kind: Schema.Literal('edited'),
    fields: Schema.Array(Schema.String),
    before: Schema.Record(Schema.String, NullableString),
    after: Schema.Record(Schema.String, NullableString),
  }),
  Schema.Struct({
    kind: Schema.Literal('interview_added'),
    interviewId: Schema.String,
    round: Schema.Number,
    interviewKind: InterviewKind,
    scheduledAt: NullableDate,
  }),
  Schema.Struct({
    kind: Schema.Literal('interview_updated'),
    interviewId: Schema.String,
    round: Schema.Number,
    outcome: InterviewOutcome,
    scheduledAt: NullableDate,
  }),
  Schema.Struct({ kind: Schema.Literal('note_added'), noteId: Schema.String, title: NullableString }),
  Schema.Struct({
    kind: Schema.Literal('contact_added'),
    contactId: Schema.String,
    name: Schema.String,
    role: NullableString,
  }),
  Schema.Struct({
    kind: Schema.Literal('follow_up'),
    at: NullableDate,
    label: NullableString,
    beforeAt: NullableDate,
    beforeLabel: NullableString,
  }),
  /** Another application was folded into this one. */
  Schema.Struct({ kind: Schema.Literal('merged'), company: Schema.String, role: Schema.String }),
  Schema.Struct({ kind: Schema.Literal('deleted') }),
  Schema.Struct({ kind: Schema.Literal('asked'), questionId: Schema.String, text: Schema.String }),
  Schema.Struct({
    kind: Schema.Literal('answered'),
    questionId: Schema.String,
    text: Schema.String,
    answer: QuestionAnswer,
  }),
])
export type ActivityChange = typeof ActivityChange.Type

/**
 * One line of the activity log: every change to the job search, who made
 * it and why. `company` and `role` are kept on the entry, so it still reads
 * after the application is deleted.
 */
export const ActivityEntry = Schema.Struct({
  id: Schema.String,
  applicationId: NullableString,
  company: NullableString,
  role: NullableString,
  at: Schema.Date,
  actor: Actor,
  change: ActivityChange,
  /** 0–1, when the inbox classifier or an agent said how sure it was. */
  confidence: Schema.NullOr(Schema.Number),
  evidence: Schema.NullOr(Evidence),
  undoneAt: NullableDate,
  /** The server's call: made by the inbox or an agent, of a kind that can be reversed, within UNDO_WINDOW_MS, not undone yet. */
  undoable: Schema.Boolean,
  /** Made by someone other than you since you last looked at Activity or Home. */
  unread: Schema.Boolean,
})
export type ActivityEntry = typeof ActivityEntry.Type

/**
 * What answering "yes" does. `none` is a plain question an agent asked:
 * the answer is all it wanted.
 */
export const QuestionProposal = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal('status'),
    to: ApplicationStatus,
    /** Also add an interview round of this kind. */
    interviewKind: Schema.NullOr(InterviewKind),
  }),
  Schema.Struct({
    kind: Schema.Literal('create'),
    company: Schema.String,
    role: Schema.String,
    companyDomain: NullableString,
    status: ApplicationStatus,
  }),
  Schema.Struct({ kind: Schema.Literal('none') }),
])
export type QuestionProposal = typeof QuestionProposal.Type

/**
 * Something that needs you: a change the inbox or an agent wasn't sure
 * enough to make. Shows under "Needs you" until answered; an agent can
 * answer it too when you replied in its own chat.
 */
export const Question = Schema.Struct({
  id: Schema.String,
  applicationId: NullableString,
  company: NullableString,
  role: NullableString,
  askedBy: Actor,
  /** "Is Linear's email an interview invite?" */
  text: Schema.String,
  yesLabel: Schema.String,
  noLabel: Schema.String,
  proposal: QuestionProposal,
  confidence: Schema.NullOr(Schema.Number),
  evidence: Schema.NullOr(Evidence),
  /** The agent asked in its own chat too. */
  alsoInChat: Schema.Boolean,
  createdAt: Schema.Date,
  answer: Schema.NullOr(QuestionAnswer),
  answeredAt: NullableDate,
  answeredBy: Schema.NullOr(Actor),
})
export type Question = typeof Question.Type

/** What agents may change without asking. See domain/policy.ts. */
export const AgentRules = Schema.Struct({
  /** 0.5–1. Below this, a change becomes a question. */
  minConfidence: Schema.Number,
  logApplications: Schema.Boolean,
  markRejections: Schema.Boolean,
  addInterviews: Schema.Boolean,
  /** Off by default, so you confirm offers. */
  markOffers: Schema.Boolean,
  /** Agents ask in their own chat. Told to the agent; we can't enforce it. */
  askInChat: Schema.Boolean,
  /** Questions show under Needs you. Off: an agent's unsure change is refused, and it asks in its chat. */
  askHere: Schema.Boolean,
})
export type AgentRules = typeof AgentRules.Type

/** What the inbox sync tracks. Offers always ask you first when on. */
export const InboxRules = Schema.Struct({
  applications: Schema.Boolean,
  interviews: Schema.Boolean,
  rejections: Schema.Boolean,
  offers: Schema.Boolean,
})
export type InboxRules = typeof InboxRules.Type

/** Which jobs the built-in agent starts on its own. You can always start one by hand. */
export const BuiltinAgentRules = Schema.Struct({
  enabled: Schema.Boolean,
  prepNotes: Schema.Boolean,
  feedbackRequests: Schema.Boolean,
  followUps: Schema.Boolean,
})
export type BuiltinAgentRules = typeof BuiltinAgentRules.Type

export const Preferences = Schema.Struct({ agents: AgentRules, inbox: InboxRules, builtinAgent: BuiltinAgentRules })
export type Preferences = typeof Preferences.Type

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
  /** The latest activity entry's time and author, for "Last change" and "By". */
  lastChange: Schema.NullOr(Schema.Struct({ at: Schema.Date, actor: Actor })),
  /** The oldest open question about it: the "Needs you" status. */
  question: Schema.NullOr(Schema.Struct({ id: Schema.String, text: Schema.String })),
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
  contacts: Schema.Array(Contact),
  prepNotes: Schema.Array(Note),
  /** Newest first. */
  activity: Schema.Array(ActivityEntry),
  /** Open ones only. */
  questions: Schema.Array(Question),
})
export type ApplicationDetail = typeof ApplicationDetail.Type

export const AgentJob = Schema.Literals(AGENT_JOBS)

/** One job the built-in agent ran (or will run). Its changes show in Activity by "Callback". */
export const AgentRun = Schema.Struct({
  id: Schema.String,
  job: AgentJob,
  applicationId: NullableString,
  company: NullableString,
  status: Schema.Literals(AGENT_RUN_STATUSES),
  trigger: Schema.Literals(['auto', 'manual']),
  /** The agent's own last line, e.g. "Added prep notes with 4 questions." */
  summary: NullableString,
  error: NullableString,
  costUsd: Schema.NullOr(Schema.Number),
  createdAt: Schema.Date,
  startedAt: NullableDate,
  finishedAt: NullableDate,
})
export type AgentRun = typeof AgentRun.Type
