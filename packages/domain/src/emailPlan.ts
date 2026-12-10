import type { CompanyAlias } from '@job-tracker/contracts/models'
import type { ApplicationStatus, EmailIntent, InterviewKind } from '@job-tracker/contracts/types'

import { resolveCompany } from './duplicates'
import { companyKey, guessInterviewKind } from './jobEmail'
import type { JobDetails } from './jobEmail'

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
    }

export interface MatchCandidate {
  id: string
  company: string
  companyDomain: string | null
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
}

/**
 * When an email is confidently about a job but names no company we know, a
 * classifier pick this sure is enough to attach it. A wrong attach is one
 * merge away from fixed; a wrong create leaves the same job in two states.
 */
export const CLASSIFIER_PICK_OVER_CREATE = 0.5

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
  const { classification: c, threshold } = input
  const details = resolveCompany(input.details, input.aliases)
  const confident = c.confidence >= threshold
  const jobRelated = c.intent !== 'other'
  const classifierPick = (min: number) => (c.applicationId && c.applicationConfidence >= min ? c.applicationId : null)

  const existing =
    input.threadApplicationId ??
    classifierPick(threshold) ??
    (jobRelated && confident
      ? (matchByCompany(details, input.applications) ?? classifierPick(CLASSIFIER_PICK_OVER_CREATE))
      : null)

  const statusIntent = confident && jobRelated ? c.intent : null
  const interviewKind =
    statusIntent === 'interview_invite' ? guessInterviewKind(input.email.subject, input.email.text) : null

  if (existing) {
    return {
      kind: 'record',
      target: { kind: 'existing', applicationId: existing, role: details.role },
      statusIntent,
      interviewKind,
    }
  }
  if (c.intent !== 'other' && confident && details.company) {
    return {
      kind: 'record',
      target: {
        kind: 'create',
        company: details.company,
        role: details.role ?? UNKNOWN_ROLE,
        companyDomain: details.companyDomain,
        status: STATUS_FOR_NEW_APPLICATION[c.intent],
      },
      statusIntent,
      interviewKind,
    }
  }
  if (jobRelated) {
    return { kind: 'record', target: { kind: 'none' }, statusIntent: null, interviewKind: null }
  }
  return { kind: 'ignore' }
}
