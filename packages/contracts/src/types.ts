// Shared vocabulary for the app. Kept free of DB/runtime imports so the
// client, the server, and tests can all use it.

export const APPLICATION_STATUSES = ['applied', 'interviewing', 'offer', 'rejected', 'withdrawn'] as const
export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number]

export const STATUS_LABELS: Record<ApplicationStatus, string> = {
  applied: 'Applied',
  interviewing: 'Talking',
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

/** How an application came to exist: added by a person or an agent ("manual"), or found in the inbox ("email"). Rescans delete the "email" ones. */
export const CHANGE_SOURCES = ['manual', 'email'] as const
export type ChangeSource = (typeof CHANGE_SOURCES)[number]

/**
 * Who made a change: you (in the web app or on a device), the inbox sync,
 * or an AI agent over MCP. Every activity entry and question names one.
 */
export const ACTOR_KINDS = ['you', 'inbox', 'agent'] as const
export type ActorKind = (typeof ACTOR_KINDS)[number]

/** Which app an agent token is for. Decides the agent's name in Activity ("Claude") and its row on the Agents page. */
/** `callback` is the agent built into the server (apps/server/src/agent), not a token anyone creates. */
export const AGENT_CLIENTS = ['claude', 'chatgpt', 'callback', 'other'] as const
export type AgentClient = (typeof AGENT_CLIENTS)[number]

export const AGENT_CLIENT_LABELS: Record<AgentClient, string> = {
  claude: 'Claude',
  chatgpt: 'ChatGPT',
  callback: 'Callback',
  other: 'Other MCP client',
}

/**
 * Jobs the built-in agent (Claude Agent SDK, running inside the server) can
 * do. Each is a bounded task with a tracker-only tool set; none sends email.
 */
export const AGENT_JOBS = ['prep_notes', 'feedback_request', 'follow_up', 'tidy'] as const
export type AgentJob = (typeof AGENT_JOBS)[number]

export const AGENT_JOB_LABELS: Record<AgentJob, { title: string; note: string }> = {
  prep_notes: { title: 'Write prep notes', note: 'Before each interview, from the job post and the company' },
  feedback_request: {
    title: 'Draft a feedback request',
    note: 'After a rejection that followed two or more rounds',
  },
  follow_up: { title: 'Draft a follow-up', note: 'When an application has had no reply in 10+ days' },
  tidy: { title: 'Tidy up', note: 'Fill in missing roles and domains, spot duplicates' },
}

export const AGENT_RUN_STATUSES = ['queued', 'running', 'done', 'failed'] as const
export type AgentRunStatus = (typeof AGENT_RUN_STATUSES)[number]

/** What an activity entry records. The payload for each lives in models.ts (`ActivityChange`). */
export const ACTIVITY_KINDS = [
  'created',
  'status',
  'edited',
  'interview_added',
  'interview_updated',
  'note_added',
  'contact_added',
  'follow_up',
  'merged',
  'deleted',
  'asked',
  'answered',
] as const
export type ActivityKind = (typeof ACTIVITY_KINDS)[number]

/** Changes made by the inbox or an agent can be undone for this long. */
export const UNDO_WINDOW_MS = 30 * 24 * 60 * 60 * 1000

/** An applied application with no news for this long shows as "No reply in N days". */
export const STALE_AFTER_DAYS = 10

export const QUESTION_ANSWERS = ['yes', 'no'] as const
export type QuestionAnswer = (typeof QUESTION_ANSWERS)[number]

/**
 * The four groups the app shows. "Talking" is interviewing; "Closed" is
 * rejected or withdrawn. The stored statuses stay finer than this.
 */
export const PIPELINE_GROUPS = ['offer', 'talking', 'applied', 'closed'] as const
export type PipelineGroup = (typeof PIPELINE_GROUPS)[number]

export const PIPELINE_GROUP_OF: Record<ApplicationStatus, PipelineGroup> = {
  applied: 'applied',
  interviewing: 'talking',
  offer: 'offer',
  rejected: 'closed',
  withdrawn: 'closed',
}

export const PIPELINE_GROUP_LABELS: Record<PipelineGroup, string> = {
  offer: 'Offer',
  talking: 'Talking',
  applied: 'Applied',
  closed: 'Closed',
}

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
 * A mailbox is syncing, paused by you (Settings › Pause), or stopped because
 * the server refused our login (wrong app password, or IMAP turned off).
 * Fixing the .env and restarting sets a refused one back to active; a
 * paused one stays paused until you resume it.
 */
export const MAILBOX_STATUSES = ['active', 'paused', 'login_failed'] as const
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
