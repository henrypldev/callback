import { Context } from 'effect'
import type { Effect } from 'effect'

import type { EmailPlan } from '~/domain/emailPlan'
import type {
  Application,
  ApplicationDetail,
  ApplicationSummary,
  Email,
  Inbox,
  Interview,
  Mailbox,
  User,
} from '~/domain/models'
import type { ApplicationStatus, ChangeSource } from '~/domain/types'

import type { ApplicationNotFound, DatabaseError } from '../errors'

// The storage seam, as an Effect service.
//
// `Store` is a *tag*: a typed key that code asks for with `yield* Store`.
// Code that uses it doesn't know which database is behind it; that is
// decided by whichever Layer gets provided at the edge (see ./index.ts).
// Postgres is the reference adapter (./postgres). To support another
// database, write a Layer that provides `Store` and run the shared contract
// tests (./contract.ts) against it.
//
// Rules for adapters:
// - each method is one atomic unit of work. If it writes to more than one
//   table, use a transaction.
// - every method that touches a person's data takes their `userId` and
//   must filter on it. An id that belongs to someone else behaves exactly
//   like an id that doesn't exist.

export type NewApplication = Pick<Application, 'company' | 'role' | 'status' | 'appliedAt'> &
  Partial<Pick<Application, 'location' | 'jobUrl' | 'companyDomain' | 'notes'>>

export type ApplicationPatch = Partial<
  Pick<Application, 'company' | 'role' | 'location' | 'jobUrl' | 'companyDomain' | 'notes' | 'appliedAt'>
>

export type NewInterview = Pick<Interview, 'applicationId' | 'kind' | 'outcome'> &
  Partial<Pick<Interview, 'scheduledAt' | 'notes' | 'sourceEmailId'>>

export type InterviewPatch = Partial<Pick<Interview, 'kind' | 'outcome' | 'scheduledAt' | 'notes'>>

export type NewEmail = Omit<Email, 'id' | 'createdAt' | 'applicationId'>

/** Lean application row for matching an email to a company. */
export type MatchableApplication = Pick<Application, 'id' | 'company' | 'role' | 'companyDomain' | 'status'>

export interface StatusChange {
  applicationId: string
  to: ApplicationStatus
  source: ChangeSource
}

export type ApplyEmailResult =
  | { kind: 'duplicate' }
  | {
      kind: 'recorded'
      emailId: string
      applicationId: string | null
      createdApplication: boolean
      newStatus: ApplicationStatus | null
      interviewAdded: boolean
    }

/** Who someone is at the sign-in provider. */
export interface SignInProfile {
  /** "<provider>:<id>", e.g. "clerk:user_2abc" or "google:1234". Null for the local dev user. */
  subject: string | null
  /** Must be verified by the provider: an existing account with this email is linked to the subject. */
  email: string
  name: string | null
  avatarUrl: string | null
}

export interface MailboxConnection {
  userId: string
  provider: Mailbox['provider']
  address: string
  refreshTokenEnc: string
}

/** What a sync run gets when it claims a mailbox: the state plus the encrypted token. */
export type ClaimedMailbox = Mailbox & { refreshTokenEnc: string }

export interface SyncProgress {
  cursor: Date
  windowSeconds: number
  scannedDelta: number
  matchedDelta: number
}

type Op<A, E = never> = Effect.Effect<A, DatabaseError | E>

export interface StoreShape {
  // Accounts
  /**
   * Finds the user by sign-in subject, else by email (linking the subject, so
   * moving from Google sign-in to Clerk keeps your data), creating them if
   * new, and refreshes their profile. The first user ever created also takes
   * over any data from before sign-in existed.
   */
  upsertUser(profile: SignInProfile): Op<User>
  /** The user with this sign-in subject. Called on every request, so it's one indexed read. */
  findUserBySubject(subject: string): Op<User | null>
  createSession(session: { tokenHash: string; userId: string; expiresAt: Date }): Op<void>
  /** Returns the session's user if the session exists and hasn't expired. */
  findSession(tokenHash: string, now: Date): Op<{ user: User; expiresAt: Date } | null>
  extendSession(tokenHash: string, expiresAt: Date): Op<void>
  deleteSession(tokenHash: string): Op<void>
  /** Records that onboarding is done. Keeps the first timestamp if called again. */
  markOnboarded(userId: string, at: Date): Op<void>

  // Mailboxes
  getMailbox(userId: string): Op<Mailbox | null>
  /** Creates or replaces the user's mailbox connection. Keeps sync progress if it's the same address. */
  connectMailbox(connection: MailboxConnection): Op<Mailbox>
  /** Deletes the connection and returns its encrypted refresh token (to revoke at Google), or null if none. */
  disconnectMailbox(userId: string): Op<string | null>
  /** Sets the start date and points the sync cursor at it. */
  startMailboxSync(userId: string, startDate: Date): Op<void>
  /**
   * Takes the mailbox's lease if nobody holds it, the mailbox is active and
   * its start date is set. Null means "someone else is syncing it, or it
   * isn't ready". This compare-and-set is what keeps two runs (the cron and
   * the onboarding page) from processing the same mail at once.
   */
  claimMailbox(userId: string, now: Date, leaseUntil: Date): Op<ClaimedMailbox | null>
  /** Saves progress and keeps the lease. Called after each window so a crash loses at most one. */
  recordSyncProgress(mailboxId: string, progress: SyncProgress): Op<void>
  /** Ends a run: drops the lease and records the outcome. */
  releaseMailbox(
    mailboxId: string,
    outcome: { syncedAt: Date; error: string | null; status?: Mailbox['status'] },
  ): Op<void>
  /**
   * Users whose mailbox could use a sync step now: active, started, lease
   * free, and either still behind (cursor before `behindBefore`) or not
   * synced since `idleBefore`. Least recently synced first.
   */
  listMailboxesToSync(when: { now: Date; behindBefore: Date; idleBefore: Date }, limit: number): Op<Array<string>>

  // Forwarding inbox
  getInbox(userId: string): Op<Inbox | null>
  /** Returns the person's inbox, creating it with `token` if they have none. Safe to call on every page load. */
  ensureInbox(userId: string, token: string): Op<Inbox>
  /** Looks up an inbox by its address token. The Email Worker calls this for every message. */
  findInboxByToken(token: string): Op<Inbox | null>
  /** Gives the inbox a new token (the old address stops working at once) and clears any pending confirmation. */
  rotateInbox(userId: string, token: string): Op<Inbox>
  /** Counts one received email. */
  recordInboxDelivery(inboxId: string, delivery: { at: Date; forwardedBy: string | null; matched: boolean }): Op<void>
  /** Keeps the latest Gmail forwarding confirmation so onboarding can show its code. */
  recordForwardingRequest(inboxId: string, request: NonNullable<Inbox['forwardingRequest']>): Op<void>

  // Applications
  listApplications(userId: string): Op<Array<ApplicationSummary>>
  /** Every application, any status, lean. For matching emails to companies. */
  listApplicationsForMatching(userId: string): Op<Array<MatchableApplication>>
  getApplication(userId: string, id: string): Op<ApplicationDetail, ApplicationNotFound>
  /** Creates the application and its initial status event. */
  createApplication(userId: string, input: NewApplication): Op<Application>
  updateApplication(userId: string, id: string, patch: ApplicationPatch): Op<void, ApplicationNotFound>
  deleteApplication(userId: string, id: string): Op<void>
  /**
   * Moves an application to a new status and appends a status event, in one
   * transaction. Returns null if it was already in that status.
   */
  changeStatus(userId: string, change: StatusChange): Op<{ from: ApplicationStatus } | null, ApplicationNotFound>

  /** Appends a round (round = max existing + 1). */
  addInterview(userId: string, input: NewInterview): Op<Interview, ApplicationNotFound>
  updateInterview(userId: string, id: string, patch: InterviewPatch): Op<void>
  deleteInterview(userId: string, id: string): Op<void>

  // Emails
  /** Which of these provider message ids are already stored for the user. */
  knownMessageIds(userId: string, provider: Email['provider'], ids: ReadonlyArray<string>): Op<Set<string>>
  /** The application an earlier email in this thread was attached to. */
  findThreadApplication(userId: string, provider: Email['provider'], threadId: string): Op<string | null>
  /**
   * Executes an EmailPlan in one transaction: stores the email (a no-op
   * returning "duplicate" if it's already stored), creates or updates the
   * application, applies `nextStatusForEmail` to the locked row, and adds an
   * interview round unless this thread already produced one.
   */
  applyEmail(userId: string, email: NewEmail, plan: Extract<EmailPlan, { kind: 'record' }>): Op<ApplyEmailResult>
}

export class Store extends Context.Service<Store, StoreShape>()('job-tracker/server/store/Store') {}
