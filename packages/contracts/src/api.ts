import { Context, Schema } from 'effect'
import { HttpApi, HttpApiEndpoint, HttpApiGroup, HttpApiMiddleware, HttpApiSchema, OpenApi } from 'effect/http-api'

import { ApplicationNotFound, Forbidden, InterviewNotFound, NotSignedIn, WrongPassword } from './errors'
import {
  AgentToken,
  Application,
  ApplicationDetail,
  ApplicationStatus,
  ApplicationSummary,
  Interview,
  InterviewKind,
  InterviewOutcome,
  Mailbox,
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

export class CurrentUser extends Context.Service<CurrentUser, { user: User; access: typeof TokenAccess.Type }>()(
  'job-tracker/contracts/api/CurrentUser',
) {}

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

export const Viewer = Schema.Struct({
  user: User,
  /** Null when the server has no IMAP account configured. */
  mailbox: Schema.NullOr(MailboxView),
  /** IMAP_USER and IMAP_PASSWORD are set. */
  imapConfigured: Schema.Boolean,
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

export const ChangeTopic = Schema.Literals(['applications', 'mailbox', 'tokens'])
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
  )
  .middleware(Authenticated)
  .prefix('/applications') {}

export class InterviewsGroup extends HttpApiGroup.make('interviews')
  .add(
    HttpApiEndpoint.put('update', '/:id', { params: ById, payload: InterviewInput, error: InterviewNotFound }),
    HttpApiEndpoint.delete('delete', '/:id', { params: ById }).middleware(FullAccess),
  )
  .middleware(Authenticated)
  .prefix('/interviews') {}

export class MailboxGroup extends HttpApiGroup.make('mailbox')
  .add(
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
  .add(SessionGroup, AccountGroup, ApplicationsGroup, InterviewsGroup, MailboxGroup, TokensGroup, EventsGroup)
  .prefix('/api/v1')
  .annotateMerge(OpenApi.annotations({ title: 'Job Tracker API', version: '1' })) {}
