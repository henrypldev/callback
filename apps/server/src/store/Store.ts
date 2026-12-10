import type { ApplicationNotFound, InterviewNotFound } from '@job-tracker/contracts/errors'
import type {
  AgentToken,
  Application,
  ApplicationDetail,
  ApplicationSummary,
  CompanyAlias,
  Email,
  Interview,
  Mailbox,
  User,
} from '@job-tracker/contracts/models'
import type { ApplicationStatus, ChangeSource } from '@job-tracker/contracts/types'
import type { EmailPlan } from '@job-tracker/domain/emailPlan'
import { Context } from 'effect'
import type { Effect } from 'effect'

import type { DatabaseError } from '../errors'

// The storage seam, as an Effect service.
//
// `Store` is a *tag*: a typed key that code asks for with `yield* Store`.
// Code that uses it doesn't know which database is behind it; that is
// decided by whichever Layer gets provided at the edge (see ./index.ts).
// SQLite is the reference adapter (./sqlite). To support another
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

export interface UserProfile {
  email: string
  name: string | null
}

export interface MailboxConnection {
  userId: string
  provider: Mailbox['provider']
  address: string
}

export interface SyncProgress {
  uidValidity: string
  lastUid: number
  cursor: Date | null
  remaining: number
  scannedDelta: number
  matchedDelta: number
}

type Op<A, E = never> = Effect.Effect<A, DatabaseError | E>

export interface StoreShape {
  // Accounts
  /** Finds the user by email, creating them if new. The first user ever created also takes over data from before accounts existed. */
  upsertUser(profile: UserProfile): Op<User>
  createSession(session: { tokenHash: string; userId: string; expiresAt: Date }): Op<void>
  /** Returns the session's user if the session exists and hasn't expired. */
  findSession(tokenHash: string, now: Date): Op<{ user: User; expiresAt: Date } | null>
  extendSession(tokenHash: string, expiresAt: Date): Op<void>
  deleteSession(tokenHash: string): Op<void>
  // Agent (MCP) tokens. Stored as SHA-256 hashes, like sessions.
  createAgentToken(
    token: Pick<AgentToken, 'name' | 'hint' | 'access'> & { userId: string; tokenHash: string },
  ): Op<AgentToken>
  listAgentTokens(userId: string): Op<Array<AgentToken>>
  /** The token's owner if the token exists, stamping when it was last used. Null for an unknown (or revoked) token. */
  useAgentToken(tokenHash: string, now: Date): Op<{ user: User; tokenId: string; access: AgentToken['access'] } | null>
  /** Revokes the token. Someone else's id is a no-op. */
  deleteAgentToken(userId: string, id: string): Op<void>

  /** Records that onboarding is done. Keeps the first timestamp if called again. */
  markOnboarded(userId: string, at: Date): Op<void>

  // Mailbox
  getMailbox(userId: string): Op<Mailbox | null>
  /**
   * Creates the user's mailbox, or refreshes it: the same address keeps its
   * progress and goes back to active (the config may have been fixed); a
   * different address replaces it (keeping the start date), so the sync starts over.
   */
  connectMailbox(connection: MailboxConnection): Op<Mailbox>
  /** Sets the start date and resets the sync position, so the next step rescans from that date. */
  startMailboxSync(userId: string, startDate: Date): Op<void>
  /**
   * Takes the mailbox's lease if nobody holds it, the mailbox is active and
   * its start date is set. Null means "someone else is syncing it, or it
   * isn't ready". This compare-and-set is what keeps two runs (the
   * background loop and a "Check now" click) from processing the same mail.
   */
  claimMailbox(userId: string, now: Date, leaseUntil: Date): Op<Mailbox | null>
  /** Saves progress and keeps the lease. Called after each batch so a crash loses at most one. */
  recordSyncProgress(mailboxId: string, progress: SyncProgress): Op<void>
  /** Ends a run: drops the lease and records the outcome. */
  releaseMailbox(
    mailboxId: string,
    outcome: { syncedAt: Date; error: string | null; status?: Mailbox['status'] },
  ): Op<void>

  /**
   * Starts over from the start date: deletes every stored email and the
   * applications email created, then resets the sync position. Applications
   * you added by hand stay. "busy" when a sync run holds the lease, so a
   * run in flight can't save progress over the reset.
   */
  rescanMailbox(userId: string, now: Date): Op<'started' | 'busy' | 'no_mailbox'>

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

  /**
   * Folds `sourceId` into `targetId` in one transaction: its emails, rounds
   * and history move over, the status becomes the latest event's, blank
   * details are filled from the source, and the source is deleted. Its
   * company name and domain are remembered as aliases of the target's
   * company, so later emails about them join the target.
   */
  mergeApplications(userId: string, sourceId: string, targetId: string): Op<void, ApplicationNotFound>
  /** Company links from earlier merges. Kept when applications are deleted or rescanned. */
  listCompanyAliases(userId: string): Op<Array<CompanyAlias>>

  /** Appends a round (round = max existing + 1). */
  addInterview(userId: string, input: NewInterview): Op<Interview, ApplicationNotFound>
  /** Fails with InterviewNotFound if no round of the user's has this id. */
  updateInterview(userId: string, id: string, patch: InterviewPatch): Op<void, InterviewNotFound>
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
