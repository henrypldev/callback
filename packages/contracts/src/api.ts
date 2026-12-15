import { Context, Schema } from 'effect'
import { HttpApi, HttpApiEndpoint, HttpApiGroup, HttpApiMiddleware, HttpApiSchema, OpenApi } from 'effect/http-api'

import {
  ActivityNotFound,
  AgentUnavailable,
  ApplicationNotFound,
  CannotUndo,
  Forbidden,
  InterviewNotFound,
  MailLoginFailed,
  NotSignedIn,
  QuestionNotFound,
  WrongPassword,
} from './errors'
import type { Actor } from './models'
import {
  ActivityEntry,
  AgentRun,
  AgentToken,
  Application,
  ApplicationDetail,
  ApplicationStatus,
  ApplicationSummary,
  Interview,
  InterviewKind,
  InterviewOutcome,
  Contact,
  Email,
  Mailbox,
  Note,
  Preferences,
  Question,
  QuestionAnswer,
  TokenAccess,
  User,
} from './models'
import { IMPORT_BATCH, MAX_TEXT } from './types'

// The tracker's HTTP API, described once. The server implements it
// (apps/server/src/api), every client calls it: the web app, a phone app,
// or anything that reads the OpenAPI document served at /api/openapi.json.
//
// Everything is under /api/v1 and is JSON. Dates are ISO 8601 strings.
//
// Who may call it (see apps/server/src/api/auth.ts):
// - A bearer token from the Agents page: `Authorization: Bearer cbk_…`.
//   Its access level decides what it may do (`TokenAccess`).
// - A browser on the same site, with the session cookie from signing in, or
//   with nothing at all when APP_PASSWORD isn't set.
//
// Live updates: GET /api/v1/events is a server-sent event stream that says
// which kind of data just changed. It carries no data; clients refetch.

const Id = Schema.String.check(Schema.isUUID())
const ById = { id: Id }
const OptionalText = Schema.NullOr(Schema.String)

// Auth

/** Who is calling: the user, what the credential may do, and who to name in Activity for what it changes. */
export class CurrentUser extends Context.Service<
  CurrentUser,
  { user: User; access: typeof TokenAccess.Type; actor: typeof Actor.Type }
>()('job-tracker/contracts/api/CurrentUser') {}

/** Every group but `session` sits behind this. */
export class Authenticated extends HttpApiMiddleware.Service<Authenticated, { provides: CurrentUser }>()(
  'job-tracker/contracts/api/Authenticated',
  { error: [NotSignedIn, Forbidden] },
) {}

/** Endpoints an `agent` token may not call: deletes, merges, the mailbox, tokens. */
export class FullAccess extends HttpApiMiddleware.Service<FullAccess, { requires: CurrentUser }>()(
  'job-tracker/contracts/api/FullAccess',
  { error: Forbidden },
) {}

// Payloads

export const ApplicationInput = Schema.Struct({
  company: Schema.NonEmptyString,
  role: Schema.NonEmptyString,
  status: ApplicationStatus,
  location: OptionalText,
  jobUrl: OptionalText,
  companyDomain: OptionalText,
  notes: OptionalText,
  salary: OptionalText,
  appliedAt: Schema.Date,
})
export type ApplicationInput = typeof ApplicationInput.Type

export const InterviewInput = Schema.Struct({
  kind: InterviewKind,
  outcome: InterviewOutcome,
  scheduledAt: Schema.NullOr(Schema.Date),
  notes: OptionalText,
})
export type InterviewInput = typeof InterviewInput.Type

export const MergeTarget = Schema.Struct({
  id: Schema.String,
  company: Schema.String,
  role: Schema.String,
  status: ApplicationStatus,
  /** Looks like the same job (company name or alias). Likely ones come first. */
  likely: Schema.Boolean,
})

export const FollowUpInput = Schema.Struct({
  at: Schema.NullOr(Schema.Date),
  label: OptionalText,
})

export const NoteInput = Schema.Struct({
  title: OptionalText,
  body: Schema.Trim.check(Schema.isNonEmpty(), Schema.isMaxLength(20_000)),
})

export const ContactInput = Schema.Struct({
  name: Schema.Trim.check(Schema.isNonEmpty(), Schema.isMaxLength(200)),
  role: OptionalText,
  email: OptionalText,
})

/** One email from a Google Takeout .mbox, parsed in the browser. */
export const ImportedMessage = Schema.Struct({
  messageId: Schema.NullOr(Schema.String.check(Schema.isMaxLength(998))),
  inReplyTo: Schema.NullOr(Schema.String.check(Schema.isMaxLength(998))),
  references: Schema.Array(Schema.String).check(Schema.isMaxLength(100)),
  fromAddress: Schema.String.check(Schema.isMaxLength(320)),
  fromName: Schema.NullOr(Schema.String.check(Schema.isMaxLength(320))),
  subject: Schema.String.check(Schema.isMaxLength(2000)),
  date: Schema.NullOr(Schema.Date),
  text: Schema.String.check(Schema.isMaxLength(MAX_TEXT)),
})

// Responses

/** What a client may know about the mailbox. Never credentials. */
export const MailboxView = Schema.Struct({
  /** The IMAP login, e.g. you@gmail.com. */
  user: Schema.String,
  host: Schema.String,
  folder: Schema.String,
  status: Mailbox.fields.status,
  startDate: Schema.NullOr(Schema.Date),
  cursor: Schema.NullOr(Schema.Date),
  scanned: Schema.Number,
  matched: Schema.Number,
  remaining: Schema.Number,
  lastSyncedAt: Schema.NullOr(Schema.Date),
  lastError: OptionalText,
  /** 0–1: messages processed out of those found since the start date. */
  progress: Schema.Number,
  caughtUp: Schema.Boolean,
})
export type MailboxView = typeof MailboxView.Type

/** An IMAP login typed into the app. The server tries it before saving it. */
export const ImapLoginInput = Schema.Struct({
  user: Schema.String.check(Schema.isMinLength(3), Schema.isMaxLength(320)),
  password: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(200)),
  host: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(253)),
})
export type ImapLoginInput = typeof ImapLoginInput.Type

export const Viewer = Schema.Struct({
  user: User,
  /** Null when the server has no IMAP account configured. */
  mailbox: Schema.NullOr(MailboxView),
  /** Whose mail the server reads: the login saved in the app, else IMAP_USER from the environment. Never the password. */
  imapLogin: Schema.NullOr(Schema.Struct({ user: Schema.String, host: Schema.String })),
  passwordRequired: Schema.Boolean,
  /** Jev when TYPESAFE_API_KEY works; otherwise the heuristic, and why. */
  classifier: Schema.Struct({
    kind: Schema.Literals(['jev', 'heuristic']),
    fallbackReason: OptionalText,
  }),
})
export type Viewer = typeof Viewer.Type

export const SyncStep = Schema.Union([
  /** Someone else is syncing, or there's no mailbox or start date yet. */
  Schema.Struct({ kind: Schema.Literal('skipped') }),
  Schema.Struct({ kind: Schema.Literal('login_failed') }),
  Schema.Struct({ kind: Schema.Literal('failed'), message: Schema.String }),
  Schema.Struct({
    kind: Schema.Literal('ran'),
    caughtUp: Schema.Boolean,
    fetched: Schema.Number,
    matched: Schema.Number,
  }),
])

/** The plain-text token is in this response only; the server keeps its hash. */
export const CreatedToken = Schema.Struct({ ...AgentToken.fields, token: Schema.String })

/** A page of the activity log, newest first. */
export const ActivityPage = Schema.Struct({
  entries: Schema.Array(ActivityEntry),
  /** Pass as `before` for the next page. Null on the last page. */
  nextBefore: Schema.NullOr(Schema.Date),
})

export const SearchResults = Schema.Struct({
  applications: Schema.Array(ApplicationSummary),
  emails: Schema.Array(
    Schema.Struct({
      ...Email.fields,
      company: OptionalText,
    }),
  ),
})

/** Whether the built-in agent can run, and what it is doing. */
export const AgentStatus = Schema.Struct({
  /** Claude Code is signed in on the server's computer. */
  available: Schema.Boolean,
  /** Why not, when it isn't. */
  reason: OptionalText,
  model: Schema.String,
  running: Schema.NullOr(AgentRun),
})

/** Every job is about one application except `tidy`, which looks at all of them. */
export const AgentRunRequest = Schema.Union([
  Schema.Struct({ job: Schema.Literals(['prep_notes', 'feedback_request', 'follow_up']), applicationId: Id }),
  Schema.Struct({ job: Schema.Literal('tidy'), applicationId: Schema.Null }),
])
export type AgentRunRequest = typeof AgentRunRequest.Type

export const ChangeTopic = Schema.Literals([
  'agent',
  'applications',
  'activity',
  'questions',
  'preferences',
  'mailbox',
  'tokens',
])
export type ChangeTopic = typeof ChangeTopic.Type

// Endpoints

export class SessionGroup extends HttpApiGroup.make('session')
  .add(
    HttpApiEndpoint.post('signIn', '/', {
      payload: Schema.Struct({ password: Schema.String.check(Schema.isMaxLength(1000)) }),
      error: WrongPassword,
    }),
    HttpApiEndpoint.delete('signOut', '/'),
  )
  .prefix('/session')
  .annotateMerge(
    OpenApi.annotations({
      description: 'Browser sign-in with APP_PASSWORD. Sets or clears the session cookie.',
    }),
  ) {}

export class AccountGroup extends HttpApiGroup.make('account')
  .add(
    HttpApiEndpoint.get('viewer', '/viewer', { success: Viewer }),
    HttpApiEndpoint.post('finishOnboarding', '/onboarding/finish'),
    /** Erases every application, email, change, question and token, and forgets the mailbox's progress. You stay signed in. */
    HttpApiEndpoint.delete('deleteEverything', '/data').middleware(FullAccess),
    HttpApiEndpoint.get('preferences', '/preferences', { success: Preferences }),
    HttpApiEndpoint.put('setPreferences', '/preferences', { payload: Preferences, success: Preferences }).middleware(
      FullAccess,
    ),
    /** Applications and emails whose company, role, sender, subject or snippet contain `q`. */
    HttpApiEndpoint.get('search', '/search', {
      query: { q: Schema.String.check(Schema.isMaxLength(200)) },
      success: SearchResults,
    }),
  )
  .middleware(Authenticated) {}

export class ApplicationsGroup extends HttpApiGroup.make('applications')
  .add(
    HttpApiEndpoint.get('list', '/', { success: Schema.Array(ApplicationSummary) }),
    HttpApiEndpoint.get('get', '/:id', { params: ById, success: ApplicationDetail, error: ApplicationNotFound }),
    HttpApiEndpoint.post('create', '/', { payload: ApplicationInput, success: Application }),
    HttpApiEndpoint.put('update', '/:id', { params: ById, payload: ApplicationInput, error: ApplicationNotFound }),
    HttpApiEndpoint.put('setStatus', '/:id/status', {
      params: ById,
      payload: Schema.Struct({ status: ApplicationStatus }),
      error: ApplicationNotFound,
    }),
    HttpApiEndpoint.delete('delete', '/:id', { params: ById }).middleware(FullAccess),
    HttpApiEndpoint.get('mergeTargets', '/:id/merge-targets', { params: ById, success: Schema.Array(MergeTarget) }),
    HttpApiEndpoint.post('merge', '/:id/merge', {
      params: ById,
      payload: Schema.Struct({ targetId: Id }),
      error: ApplicationNotFound,
    }).middleware(FullAccess),
    HttpApiEndpoint.post('addInterview', '/:id/interviews', {
      params: ById,
      payload: InterviewInput,
      success: Interview,
      error: ApplicationNotFound,
    }),
    HttpApiEndpoint.put('setFollowUp', '/:id/follow-up', {
      params: ById,
      payload: FollowUpInput,
      error: ApplicationNotFound,
    }),
    HttpApiEndpoint.post('addNote', '/:id/notes', {
      params: ById,
      payload: NoteInput,
      success: Note,
      error: ApplicationNotFound,
    }),
    HttpApiEndpoint.post('addContact', '/:id/contacts', {
      params: ById,
      payload: ContactInput,
      success: Contact,
      error: ApplicationNotFound,
    }),
  )
  .middleware(Authenticated)
  .prefix('/applications') {}

export class NotesGroup extends HttpApiGroup.make('notes')
  .add(HttpApiEndpoint.delete('delete', '/:id', { params: ById }).middleware(FullAccess))
  .middleware(Authenticated)
  .prefix('/notes') {}

export class ContactsGroup extends HttpApiGroup.make('contacts')
  .add(HttpApiEndpoint.delete('delete', '/:id', { params: ById }).middleware(FullAccess))
  .middleware(Authenticated)
  .prefix('/contacts') {}

export class ActivityGroup extends HttpApiGroup.make('activity')
  .add(
    HttpApiEndpoint.get('list', '/', {
      query: {
        before: Schema.optional(Schema.Date),
        limit: Schema.optional(
          Schema.NumberFromString.check(Schema.isInt(), Schema.isBetween({ minimum: 1, maximum: 200 })),
        ),
        applicationId: Schema.optional(Id),
      },
      success: ActivityPage,
    }),
    /** Marks everything up to now as read (the unread dots). */
    HttpApiEndpoint.post('markSeen', '/seen'),
    HttpApiEndpoint.post('undo', '/:id/undo', {
      params: ById,
      error: [ActivityNotFound, CannotUndo],
    }).middleware(FullAccess),
  )
  .middleware(Authenticated)
  .prefix('/activity') {}

export class QuestionsGroup extends HttpApiGroup.make('questions')
  .add(
    /** Open questions, oldest first. */
    HttpApiEndpoint.get('list', '/', { success: Schema.Array(Question) }),
    HttpApiEndpoint.post('answer', '/:id/answer', {
      params: ById,
      payload: Schema.Struct({ answer: QuestionAnswer }),
      success: Question,
      error: QuestionNotFound,
    }),
  )
  .middleware(Authenticated)
  .prefix('/questions') {}

export class InterviewsGroup extends HttpApiGroup.make('interviews')
  .add(
    HttpApiEndpoint.put('update', '/:id', { params: ById, payload: InterviewInput, error: InterviewNotFound }),
    HttpApiEndpoint.delete('delete', '/:id', { params: ById }).middleware(FullAccess),
  )
  .middleware(Authenticated)
  .prefix('/interviews') {}

export class AgentGroup extends HttpApiGroup.make('agent')
  .add(
    HttpApiEndpoint.get('status', '/', { success: AgentStatus }),
    /** Newest first. */
    HttpApiEndpoint.get('runs', '/runs', {
      query: { applicationId: Schema.optional(Id) },
      success: Schema.Array(AgentRun),
    }),
    /** Queues a job. One runs at a time; an identical queued or running job is returned instead of a second one. */
    HttpApiEndpoint.post('run', '/runs', {
      payload: AgentRunRequest,
      success: AgentRun,
      error: [ApplicationNotFound, AgentUnavailable],
    }),
  )
  .middleware(FullAccess)
  .middleware(Authenticated)
  .prefix('/agent') {}

export class MailboxGroup extends HttpApiGroup.make('mailbox')
  .add(
    /** Logs in to try the login, then saves it in place of the environment's. Restarts the sync if the account changed. */
    HttpApiEndpoint.put('saveLogin', '/login', { payload: ImapLoginInput, error: MailLoginFailed }),
    HttpApiEndpoint.post('start', '/start', {
      payload: Schema.Struct({ startDate: Schema.Date }),
      success: Schema.NullOr(MailboxView),
    }),
    HttpApiEndpoint.post('rescan', '/rescan', {
      success: Schema.Struct({
        result: Schema.Literals(['started', 'busy', 'no_mailbox']),
        mailbox: Schema.NullOr(MailboxView),
      }),
    }),
    HttpApiEndpoint.post('sync', '/sync', {
      success: Schema.Struct({ step: SyncStep, mailbox: Schema.NullOr(MailboxView) }),
    }),
    HttpApiEndpoint.post('import', '/import', {
      payload: Schema.Struct({ messages: Schema.Array(ImportedMessage).check(Schema.isMaxLength(IMPORT_BATCH)) }),
      success: Schema.Struct({ recorded: Schema.Number, matched: Schema.Number, skipped: Schema.Number }),
    }),
    /** Pause stops the background sync until you resume. */
    HttpApiEndpoint.post('setPaused', '/paused', {
      payload: Schema.Struct({ paused: Schema.Boolean }),
      success: Schema.NullOr(MailboxView),
    }),
  )
  .middleware(FullAccess)
  .middleware(Authenticated)
  .prefix('/mailbox') {}

export class TokensGroup extends HttpApiGroup.make('tokens')
  .add(
    HttpApiEndpoint.get('list', '/', { success: Schema.Array(AgentToken) }),
    HttpApiEndpoint.post('create', '/', {
      payload: Schema.Struct({
        name: Schema.Trim.check(Schema.isNonEmpty(), Schema.isMaxLength(80)),
        access: TokenAccess,
        /** Not `callback`: the server makes that one for its own agent. */
        client: Schema.Literals(['claude', 'chatgpt', 'other']),
      }),
      success: CreatedToken,
    }),
    HttpApiEndpoint.delete('revoke', '/:id', { params: ById }),
  )
  .middleware(FullAccess)
  .middleware(Authenticated)
  .prefix('/tokens') {}

export class EventsGroup extends HttpApiGroup.make('events')
  .add(
    HttpApiEndpoint.get('changes', '/events', {
      success: HttpApiSchema.StreamSse({ data: Schema.Struct({ topic: ChangeTopic }), keepAlive: '25 seconds' }),
    }),
  )
  .middleware(Authenticated) {}

export class Api extends HttpApi.make('job-tracker')
  .add(
    SessionGroup,
    AccountGroup,
    ApplicationsGroup,
    InterviewsGroup,
    NotesGroup,
    ContactsGroup,
    ActivityGroup,
    QuestionsGroup,
    AgentGroup,
    MailboxGroup,
    TokensGroup,
    EventsGroup,
  )
  .prefix('/api/v1')
  .annotateMerge(OpenApi.annotations({ title: 'Job Tracker API', version: '1' })) {}
