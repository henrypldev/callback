// Shared vocabulary for the app. Kept free of DB/runtime imports so the
// client, the server, and tests can all use it.

export const APPLICATION_STATUSES = ['applied', 'interviewing', 'offer', 'rejected', 'withdrawn'] as const
export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number]

export const STATUS_LABELS: Record<ApplicationStatus, string> = {
  applied: 'Applied',
  interviewing: 'Interviewing',
  offer: 'Offer',
  rejected: 'Rejected',
  withdrawn: 'Withdrawn',
}

export const INTERVIEW_KINDS = [
  'recruiter_screen',
  'hiring_manager',
  'technical',
  'take_home',
  'onsite',
  'final',
  'other',
] as const
export type InterviewKind = (typeof INTERVIEW_KINDS)[number]

export const INTERVIEW_KIND_LABELS: Record<InterviewKind, string> = {
  recruiter_screen: 'Recruiter screen',
  hiring_manager: 'Hiring manager',
  technical: 'Technical',
  take_home: 'Take-home',
  onsite: 'Onsite',
  final: 'Final',
  other: 'Other',
}

export const INTERVIEW_OUTCOMES = ['scheduled', 'completed', 'cancelled'] as const
export type InterviewOutcome = (typeof INTERVIEW_OUTCOMES)[number]

export const INTERVIEW_OUTCOME_LABELS: Record<InterviewOutcome, string> = {
  scheduled: 'Scheduled',
  completed: 'Completed',
  cancelled: 'Cancelled',
}

/**
 * What an email *means* for an application. This is the label set the
 * classifier picks from (Jev's "list choice" maps onto it 1:1).
 */
export const EMAIL_INTENTS = ['application_confirmation', 'interview_invite', 'rejection', 'offer', 'other'] as const
export type EmailIntent = (typeof EMAIL_INTENTS)[number]

/** Where a status change (or an application) came from. Lets the UI show "found in your inbox". */
export const CHANGE_SOURCES = ['manual', 'email'] as const
export type ChangeSource = (typeof CHANGE_SOURCES)[number]

/**
 * How an email's id is keyed. "inbound" means "keyed by its Message-ID
 * header": the IMAP sync and the .mbox import both use it, so the same email
 * read from the mailbox and imported from a file is stored once. ("gmail"
 * rows came from the removed Gmail API sync and are only ever read.)
 */
export const EMAIL_PROVIDERS = ['inbound', 'gmail'] as const
export type EmailProvider = (typeof EMAIL_PROVIDERS)[number]

/** Kinds of mailbox the sync can read. */
export const MAIL_PROVIDERS = ['imap'] as const
export type MailProviderKind = (typeof MAIL_PROVIDERS)[number]

/**
 * A mailbox is either syncing or stopped because the server refused our
 * login (wrong app password, or IMAP turned off). Fixing the .env and
 * restarting sets it back to active.
 */
export const MAILBOX_STATUSES = ['active', 'login_failed'] as const
export type MailboxStatus = (typeof MAILBOX_STATUSES)[number]

/**
 * What a bearer token may do. `agent` is for AI agents: read and edit, but
 * no deletes, merges, mailbox or tokens, because an agent can be steered by
 * text it reads. `full` is for your own devices (the mobile app): anything
 * the web app can do.
 */
export const TOKEN_ACCESS = ['agent', 'full'] as const
export type TokenAccess = (typeof TOKEN_ACCESS)[number]

/** Keep this much email body text. Plenty for classification; bodies are never stored. */
export const MAX_TEXT = 8000

/** Messages per .mbox import request. Each may need a classifier call, so small batches keep requests short. */
export const IMPORT_BATCH = 15

/** Type guard for the literal unions above, e.g. `isOneOf(APPLICATION_STATUSES)(value)`. */
export const isOneOf =
  <T extends string>(values: ReadonlyArray<T>) =>
  (value: string): value is T =>
    (values as ReadonlyArray<string>).includes(value)
