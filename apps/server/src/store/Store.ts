import type { ActivityPage, SearchResults } from '@job-tracker/contracts/api'
import type {
  ActivityNotFound,
  ApplicationNotFound,
  CannotUndo,
  InterviewNotFound,
  QuestionNotFound,
} from '@job-tracker/contracts/errors'
import type {
  Actor,
  AgentRun,
  AgentToken,
  Application,
  ApplicationDetail,
  ApplicationSummary,
  CompanyAlias,
  Contact,
  Email,
  Evidence,
  Interview,
  Mailbox,
  Note,
  Preferences,
  Question,
  User,
} from '@job-tracker/contracts/models'
import type { AgentJob, AgentRunStatus, ApplicationStatus, QuestionAnswer } from '@job-tracker/contracts/types'
import type { EmailPlan } from '@job-tracker/domain/emailPlan'
import { Context } from 'effect'
import type { Effect } from 'effect'

import type { SavedImapLogin } from '../config'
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
// - every write that changes an application takes a `By` (who, how sure,
//   why) and appends its activity entry in the same transaction, so the
//   log never misses a change or shows one that didn't happen.

/** Who is making a change, and for the inbox or an agent, how sure it was and why. */
export interface By {
  actor: Actor
  confidence?: number | null
  evidence?: Evidence | null
}

export type NewApplication = Pick<Application, 'company' | 'role' | 'status' | 'appliedAt'> &
  Partial<Pick<Application, 'location' | 'jobUrl' | 'companyDomain' | 'notes' | 'salary' | 'source'>>

/** The fields an edit can change. Logged with their old and new values, so the edit can be undone. */
export const EDITABLE_FIELDS = [
  'company',
  'role',
  'location',
  'jobUrl',
  'companyDomain',
  'notes',
  'salary',
  'appliedAt',
] as const

export type ApplicationPatch = Partial<Pick<Application, (typeof EDITABLE_FIELDS)[number]>>

export type NewInterview = Pick<Interview, 'applicationId' | 'kind' | 'outcome'> &
  Partial<Pick<Interview, 'scheduledAt' | 'notes' | 'sourceEmailId'>>

export type InterviewPatch = Partial<Pick<Interview, 'kind' | 'outcome' | 'scheduledAt' | 'notes'>>

export type NewEmail = Omit<Email, 'id' | 'createdAt' | 'applicationId'>

/** Lean application row for matching an email to a company. */
export type MatchableApplication = Pick<Application, 'id' | 'company' | 'role' | 'companyDomain' | 'status'>

export interface StatusChange {
  applicationId: string
  to: ApplicationStatus
}

export interface FollowUp {
  at: Date | null
  label: string | null
}

export type NewContact = Pick<Contact, 'name' | 'role' | 'email'>
export type NewNote = Pick<Note, 'title' | 'body'>

/** A question for "Needs you". The store fills in company and role from the application. */
export type NewQuestion = Pick<Question, 'text' | 'yesLabel' | 'noLabel' | 'proposal' | 'alsoInChat'> & {
  applicationId: string | null
  /** For a question with no application yet ("Did you apply to Vercel?"). */
  company: string | null
  role: string | null
  askedBy: Actor
  confidence: number | null
  evidence: Evidence | null
}

export interface ActivityQuery {
  before?: Date
  limit: number
  applicationId?: string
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
      /** The question it asked instead of acting, if any (null too when the same question was already open). */
      questionId: string | null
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

export interface NewAgentRun {
  job: AgentJob
  applicationId: string | null
  trigger: AgentRun['trigger']
  /** What an automatic job is for, e.g. "prep_notes:<round id>". A run with this key never queues again. Null for jobs you start. */
  subjectKey: string | null
}

export interface AgentRunOutcome {
  status: Extract<AgentRunStatus, 'done' | 'failed'>
  summary: string | null
  error: string | null
  costUsd: number | null
  finishedAt: Date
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
    token: Pick<AgentToken, 'name' | 'hint' | 'access' | 'client'> & { userId: string; tokenHash: string },
  ): Op<AgentToken>
  listAgentTokens(userId: string): Op<Array<AgentToken>>
  /** The token's owner if the token exists, stamping when it was last used. Null for an unknown (or revoked) token. */
  useAgentToken(
    tokenHash: string,
    now: Date,
  ): Op<{ user: User; token: Pick<AgentToken, 'id' | 'name' | 'access' | 'client'> } | null>
  /** Revokes the token. Someone else's id is a no-op. */
  deleteAgentToken(userId: string, id: string): Op<void>
  /**
   * The built-in agent's own token (client `callback`): replaces its hash,
   * creating it the first time, and keeps its id so Activity still links to
   * it. listAgentTokens, deleteAgentToken and deleteEverything leave it out:
   * it isn't one you made, and the server makes a new secret on each start.
   */
  setBuiltinAgentToken(userId: string, token: { tokenHash: string; hint: string }): Op<void>

  /** Records that onboarding is done. Keeps the first timestamp if called again. */
  markOnboarded(userId: string, at: Date): Op<void>

  /** The agent and inbox rules; the defaults until they're first saved. */
  getPreferences(userId: string): Op<Preferences>
  setPreferences(userId: string, preferences: Preferences): Op<Preferences>

  /**
   * Erases the person's job search: applications (with their rounds, notes
   * and contacts), emails, activity, questions, company links, rules and
   * tokens, and forgets the mailbox's start date and progress. The user row
   * and their sessions stay, so whoever asked stays signed in.
   */
  deleteEverything(userId: string): Op<void>

  /** Applications (by company, role, location) and emails (by sender, subject, snippet) containing `q`. At most 20 of each. */
  search(userId: string, q: string): Op<typeof SearchResults.Type>

  // Mailbox
  /** The IMAP login saved from the app, or null to use the environment's. */
  getImapLogin(userId: string): Op<SavedImapLogin | null>
  /** Saves (or replaces) the IMAP login. The caller has already tried it. */
  saveImapLogin(userId: string, login: SavedImapLogin): Op<void>
  getMailbox(userId: string): Op<Mailbox | null>
  /**
   * Creates the user's mailbox, or refreshes it: the same address keeps its
   * progress and a refused login goes back to active (the config may have
   * been fixed), but a paused one stays paused; a different address
   * replaces it (keeping the start date), so the sync starts over.
   */
  connectMailbox(connection: MailboxConnection): Op<Mailbox>
  /** Pauses or resumes the sync. Resuming also clears a refused login, to try again. */
  setMailboxPaused(userId: string, paused: boolean): Op<void>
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
   * Starts over from the start date: deletes every stored email, the
   * applications email created and the inbox's activity and questions, then
   * resets the sync position. Applications you added by hand stay. "busy" when a sync run holds the lease, so a
   * run in flight can't save progress over the reset.
   */
  rescanMailbox(userId: string, now: Date): Op<'started' | 'busy' | 'no_mailbox'>

  // Applications
  listApplications(userId: string): Op<Array<ApplicationSummary>>
  /** Every application, any status, lean. For matching emails to companies. */
  listApplicationsForMatching(userId: string): Op<Array<MatchableApplication>>
  getApplication(userId: string, id: string): Op<ApplicationDetail, ApplicationNotFound>
  /** Creates the application (source "manual" unless given) and logs it. */
  createApplication(userId: string, input: NewApplication, by: By): Op<Application>
  /** Changes the given fields; logs the ones that actually changed (nothing changed: no entry). */
  updateApplication(userId: string, id: string, patch: ApplicationPatch, by: By): Op<void, ApplicationNotFound>
  /** Deletes it with its rounds, notes and contacts. Its activity stays, named by company and role. */
  deleteApplication(userId: string, id: string, by: By): Op<void>
  /**
   * Moves an application to a new status and logs it, in one transaction.
   * Returns null if it was already in that status.
   */
  changeStatus(
    userId: string,
    change: StatusChange,
    by: By,
  ): Op<{ from: ApplicationStatus } | null, ApplicationNotFound>
  /** Sets or clears the next deadline or reminder. */
  setFollowUp(userId: string, applicationId: string, followUp: FollowUp, by: By): Op<void, ApplicationNotFound>

  /**
   * Folds `sourceId` into `targetId` in one transaction: its emails, rounds,
   * notes, contacts and activity move over, the status follows the email
   * rules, blank details are filled from the source, and the source is
   * deleted. Its company name and domain are remembered as aliases of the
   * target's company, so later emails about them join the target.
   */
  mergeApplications(userId: string, sourceId: string, targetId: string, by: By): Op<void, ApplicationNotFound>
  /** Company links from earlier merges. Kept when applications are deleted or rescanned. */
  listCompanyAliases(userId: string): Op<Array<CompanyAlias>>

  /** Appends a round (round = max existing + 1). */
  addInterview(userId: string, input: NewInterview, by: By): Op<Interview, ApplicationNotFound>
  /** Fails with InterviewNotFound if no round of the user's has this id. Logged when the outcome or date changed. */
  updateInterview(userId: string, id: string, patch: InterviewPatch, by: By): Op<void, InterviewNotFound>
  deleteInterview(userId: string, id: string): Op<void>

  addNote(userId: string, applicationId: string, note: NewNote, by: By): Op<Note, ApplicationNotFound>
  deleteNote(userId: string, id: string): Op<void>
  addContact(userId: string, applicationId: string, contact: NewContact, by: By): Op<Contact, ApplicationNotFound>
  deleteContact(userId: string, id: string): Op<void>

  // Activity
  /** Newest first. `undoable` and `unread` are worked out as of `now`. */
  listActivity(userId: string, query: ActivityQuery, now: Date): Op<typeof ActivityPage.Type>
  /** Everything up to `at` is read. */
  markActivitySeen(userId: string, at: Date): Op<void>
  /**
   * Reverses a change the inbox or an agent made, in one transaction: the
   * entry is marked undone and the reversal is logged as `by`'s own change.
   * CannotUndo says why not (made by you, too old, already undone, or what
   * it changed has changed again since).
   */
  undoActivity(userId: string, id: string, by: By, now: Date): Op<void, ActivityNotFound | CannotUndo>

  // Questions
  /** Logs it as asked. Returns null when the same question is already open, so a retry never asks twice. */
  askQuestion(userId: string, question: NewQuestion): Op<Question | null, ApplicationNotFound>
  /** Open questions, oldest first, then (with `answeredSince`) those answered since then, newest first. */
  listQuestions(userId: string, options?: { answeredSince?: Date }): Op<Array<Question>>
  /**
   * Answers an open question. "yes" makes the proposed change in the same
   * transaction, as you (`by` is you, or the agent you told in its chat).
   * QuestionNotFound for an unknown or already answered one.
   */
  answerQuestion(
    userId: string,
    id: string,
    answer: QuestionAnswer,
    by: Actor,
  ): Op<Question, QuestionNotFound | ApplicationNotFound>

  // Built-in agent jobs
  /**
   * Queues a job, unless it's already waiting: a queued or running run of
   * the same job for the same application is returned instead (`created`
   * false), and so is any earlier run with the same subjectKey, so an
   * automatic job happens once per subject.
   */
  queueAgentRun(
    userId: string,
    run: NewAgentRun,
    now: Date,
  ): Op<{ run: AgentRun; created: boolean }, ApplicationNotFound>
  /** Newest first. */
  listAgentRuns(
    userId: string,
    query: { applicationId?: string; status?: AgentRunStatus; limit: number },
  ): Op<Array<AgentRun>>
  /** Moves the oldest queued run (anyone's) to running and returns it with its owner. Null when nothing is waiting. */
  claimAgentRun(now: Date): Op<{ userId: string; run: AgentRun } | null>
  finishAgentRun(id: string, outcome: AgentRunOutcome): Op<void>
  /** On start: a run still marked running was cut off when the server stopped, so it failed. */
  failInterruptedAgentRuns(now: Date): Op<void>

  // Emails
  /** Which of these provider message ids are already stored for the user. */
  knownMessageIds(userId: string, provider: Email['provider'], ids: ReadonlyArray<string>): Op<Set<string>>
  /** The application an earlier email in this thread was attached to. */
  findThreadApplication(userId: string, provider: Email['provider'], threadId: string): Op<string | null>
  /**
   * Executes an EmailPlan in one transaction, as the inbox: stores the email
   * (a no-op returning "duplicate" if it's already stored), creates or
   * updates the application, applies `nextStatusForEmail` to the locked
   * row, adds an interview round unless this thread already produced one,
   * or asks the plan's question. Each change is logged with the email as
   * its evidence.
   */
  applyEmail(userId: string, email: NewEmail, plan: Extract<EmailPlan, { kind: 'record' }>): Op<ApplyEmailResult>
}

export class Store extends Context.Service<Store, StoreShape>()('job-tracker/server/store/Store') {}
