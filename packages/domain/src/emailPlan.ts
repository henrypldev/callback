import type { CompanyAlias, InboxRules, QuestionProposal } from '@job-tracker/contracts/models'
import type { ApplicationStatus, EmailIntent, InterviewKind } from '@job-tracker/contracts/types'

import { resolveCompany } from './duplicates'
import { findEvidence } from './evidence'
import type { Excerpt } from './evidence'
import { companyKey, guessInterviewKind } from './jobEmail'
import type { JobDetails } from './jobEmail'
import { inboxRuleFor } from './policy'
import { inboxQuestion } from './questions'
import type { QuestionWording } from './questions'
import { nextStatusForEmail } from './status'

// What should one incoming email do to the tracker? Decided here, as a pure
// function, so every rule is unit-testable and the store only executes the
// plan (atomically). The store still makes the final status call on the
// locked row with `nextStatusForEmail`, because only it sees the current
// status inside the transaction.

export type ApplicationTarget =
  /** `role` is what the email names, to fill in an application created without one. */
  | { kind: 'existing'; applicationId: string; role: string | null }
  | { kind: 'create'; company: string; role: string; companyDomain: string | null; status: ApplicationStatus }
  /** Job-related but we can't tell which application: stored for review. */
  | { kind: 'none' }

/** A change the inbox won't make on its own: it becomes a "Needs you" question about the email. */
export interface PlannedQuestion extends QuestionWording {
  proposal: QuestionProposal
  /** Who it's about, for the question's own company line when there's no application yet. */
  company: string
}

export type EmailPlan =
  /** Not about a job search. Nothing is stored. */
  | { kind: 'ignore' }
  | {
      kind: 'record'
      target: ApplicationTarget
      /** Set when we're confident enough to let the email move the status. */
      statusIntent: EmailIntent | null
      /** Set when the email is a confident interview invite. */
      interviewKind: InterviewKind | null
      /** Set when the change needs you first. */
      question: PlannedQuestion | null
      /** The words in the email that mean `intent`, for Activity and the question. Null for non-job mail. */
      evidence: Excerpt | null
    }

export interface MatchCandidate {
  id: string
  company: string
  companyDomain: string | null
  status: ApplicationStatus
}

export interface PlanInput {
  email: { subject: string; text: string }
  classification: {
    intent: EmailIntent
    confidence: number
    applicationId: string | null
    applicationConfidence: number
  }
  details: JobDetails
  /** Application of an earlier email in the same thread, if any. The strongest signal there is. */
  threadApplicationId: string | null
  /** Every application the person has, any status, for matching by company. */
  applications: ReadonlyArray<MatchCandidate>
  /** Company names and domains the person linked by merging applications. */
  aliases: ReadonlyArray<CompanyAlias>
  /** Confidence needed to act on the classifier alone. */
  threshold: number
  /** What the inbox may track on its own (Settings). */
  inbox: InboxRules
}

/**
 * When an email is confidently about a job but names no company we know, a
 * classifier pick this sure is enough to attach it. A wrong attach is one
 * merge away from fixed; a wrong create leaves the same job in two states.
 */
export const CLASSIFIER_PICK_OVER_CREATE = 0.5

/**
 * Below the threshold but at least this sure, a job email that would change
 * something becomes a question. Lower than this is noise: never asked about.
 */
export const QUESTION_FLOOR = 0.5

/** Status for an application we discover from an email. */
export const STATUS_FOR_NEW_APPLICATION: Record<Exclude<EmailIntent, 'other'>, ApplicationStatus> = {
  application_confirmation: 'applied',
  interview_invite: 'interviewing',
  rejection: 'rejected',
  offer: 'offer',
}

export const UNKNOWN_ROLE = 'Role not in email'

function matchByCompany(details: JobDetails, apps: ReadonlyArray<MatchCandidate>): string | null {
  if (details.companyDomain) {
    const byDomain = apps.find((a) => a.companyDomain?.toLowerCase() === details.companyDomain)
    if (byDomain) {
      return byDomain.id
    }
  }
  if (details.company) {
    const key = companyKey(details.company)
    return (key && apps.find((a) => companyKey(a.company) === key)?.id) || null
  }
  return null
}

export function planEmail(input: PlanInput): EmailPlan {
  const { classification: c, threshold, inbox } = input
  const details = resolveCompany(input.details, input.aliases)
  const intent = c.intent === 'other' ? null : c.intent
  const confident = intent !== null && c.confidence >= threshold
  const askable = intent !== null && c.confidence >= QUESTION_FLOOR
  const classifierPick = (min: number) => (c.applicationId && c.applicationConfidence >= min ? c.applicationId : null)

  const existing =
    input.threadApplicationId ??
    classifierPick(threshold) ??
    (askable
      ? (matchByCompany(details, input.applications) ??
        (confident ? classifierPick(CLASSIFIER_PICK_OVER_CREATE) : null))
      : null)

  const evidence = intent ? findEvidence(input.email, intent) : null
  const record = (
    target: ApplicationTarget,
    statusIntent: EmailIntent | null,
    interviewKind: InterviewKind | null,
    question: PlannedQuestion | null = null,
  ): EmailPlan => ({ kind: 'record', target, statusIntent, interviewKind, question, evidence })
  const roundKind = () =>
    intent === 'interview_invite' ? guessInterviewKind(input.email.subject, input.email.text) : null

  if (existing) {
    const target: ApplicationTarget = { kind: 'existing', applicationId: existing, role: details.role }
    const app = input.applications.find((a) => a.id === existing)
    const next = app && intent ? nextStatusForEmail(app.status, intent) : null
    const rule = next ? inboxRuleFor(inbox, { kind: 'status', to: next }) : 'apply'
    const ask = (): PlannedQuestion | null =>
      app && next && intent
        ? {
            ...inboxQuestion({ kind: 'status', company: app.company, intent }),
            company: app.company,
            proposal: {
              kind: 'status',
              to: next,
              interviewKind: inboxRuleFor(inbox, { kind: 'interview' }) === 'apply' ? roundKind() : null,
            },
          }
        : null
    if (confident) {
      if (rule === 'apply') {
        const rounds = inboxRuleFor(inbox, { kind: 'interview' }) === 'apply'
        return record(target, intent, rounds ? roundKind() : null)
      }
      return record(target, null, null, rule === 'ask' ? ask() : null)
    }
    return record(target, null, null, askable && rule !== 'off' ? ask() : null)
  }

  if (intent && askable && details.company) {
    const status = STATUS_FOR_NEW_APPLICATION[intent]
    const created = {
      kind: 'create' as const,
      company: details.company,
      role: details.role ?? UNKNOWN_ROLE,
      companyDomain: details.companyDomain,
      status,
    }
    const createRule = inboxRuleFor(inbox, { kind: 'create' })
    const statusRule = inboxRuleFor(inbox, { kind: 'status', to: status })
    const question = (): PlannedQuestion => ({
      ...inboxQuestion({ kind: 'create', company: created.company, intent }),
      company: created.company,
      proposal: created,
    })
    if (createRule === 'off' || statusRule === 'off') {
      return record({ kind: 'none' }, null, null)
    }
    if (confident && statusRule === 'apply') {
      const rounds = inboxRuleFor(inbox, { kind: 'interview' }) === 'apply'
      return record(created, intent, rounds ? roundKind() : null)
    }
    // Unsure, only a receipt is worth asking about: "Did you apply to Vercel?"
    // An unsure rejection from a company you never logged is noise.
    if (confident || intent === 'application_confirmation') {
      return record({ kind: 'none' }, null, null, question())
    }
  }
  if (intent) {
    return record({ kind: 'none' }, null, null)
  }
  return { kind: 'ignore' }
}
