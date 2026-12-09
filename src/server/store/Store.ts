import { Context } from 'effect'
import type { Effect } from 'effect'

import type { Application, ApplicationDetail, ApplicationSummary, Email, Interview } from '~/domain/models'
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
// Rule for adapters: each method is one atomic unit of work. If it writes
// to more than one table, use a transaction.

export type NewApplication = Pick<Application, 'company' | 'role' | 'status' | 'appliedAt'> &
  Partial<Pick<Application, 'location' | 'jobUrl' | 'companyDomain' | 'notes'>>

export type ApplicationPatch = Partial<
  Pick<Application, 'company' | 'role' | 'location' | 'jobUrl' | 'companyDomain' | 'notes' | 'appliedAt'>
>

export type NewInterview = Pick<Interview, 'applicationId' | 'kind' | 'outcome'> &
  Partial<Pick<Interview, 'scheduledAt' | 'notes' | 'sourceEmailId'>>

export type InterviewPatch = Partial<Pick<Interview, 'kind' | 'outcome' | 'scheduledAt' | 'notes'>>

export type NewEmail = Omit<Email, 'id' | 'createdAt'>

export interface StatusChange {
  applicationId: string
  to: ApplicationStatus
  source: ChangeSource
  emailId?: string | null
}

type Op<A, E = never> = Effect.Effect<A, DatabaseError | E>

export interface StoreShape {
  listApplications(): Op<Array<ApplicationSummary>>
  /** Applications new email could still affect (applied / interviewing / offer). */
  listOpenApplications(): Op<Array<Application>>
  getApplication(id: string): Op<ApplicationDetail, ApplicationNotFound>
  /** Creates the application and its initial status event. */
  createApplication(input: NewApplication): Op<Application>
  updateApplication(id: string, patch: ApplicationPatch): Op<void>
  deleteApplication(id: string): Op<void>
  /**
   * Moves an application to a new status and appends a status event, in one
   * transaction. Returns null if it was already in that status.
   */
  changeStatus(change: StatusChange): Op<{ from: ApplicationStatus } | null, ApplicationNotFound>

  /** Appends a round (round = max existing + 1). */
  addInterview(input: NewInterview): Op<Interview, ApplicationNotFound>
  updateInterview(id: string, patch: InterviewPatch): Op<void>
  deleteInterview(id: string): Op<void>

  findEmail(provider: Email['provider'], providerMessageId: string): Op<Email | null>
  /** Stores an email; if `statusChange` is given, applies it in the same transaction. */
  recordEmail(email: NewEmail, statusChange?: Omit<StatusChange, 'emailId'>): Op<Email, ApplicationNotFound>
}

export class Store extends Context.Service<Store, StoreShape>()('job-tracker/server/store/Store') {}
