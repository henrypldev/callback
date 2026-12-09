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
 * Where an email came from. "gmail" is the optional Gmail API sync;
 * "inbound" is everything that reaches us as an email: forwarding (auto or
 * by hand) and .mbox imports. Message ids are unique per provider, so the
 * same email forwarded and imported is still stored once.
 */
export const EMAIL_PROVIDERS = ['gmail', 'inbound'] as const
export type EmailProvider = (typeof EMAIL_PROVIDERS)[number]

/**
 * A connected mailbox is either syncing or waiting for the person to sign in
 * to Google again (they revoked access, changed their password, or the
 * refresh token expired).
 */
export const MAILBOX_STATUSES = ['active', 'needs_reauth'] as const
export type MailboxStatus = (typeof MAILBOX_STATUSES)[number]

/** Type guard for the literal unions above, e.g. `isOneOf(APPLICATION_STATUSES)(value)`. */
export const isOneOf =
  <T extends string>(values: ReadonlyArray<T>) =>
  (value: string): value is T =>
    (values as ReadonlyArray<string>).includes(value)
