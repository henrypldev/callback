import type { Application, CompanyAlias } from '@job-tracker/contracts/models'
import type { ApplicationStatus } from '@job-tracker/contracts/types'

import { UNKNOWN_ROLE } from './emailPlan'
import { companyKey } from './jobEmail'

// "Is this the same company?" Emails name one company many ways: "Acme",
// "Acme Robotics", "Acmerobotics" (from a recruiter at acmerobotics.com).
// When the person merges two applications, we remember the losing name as an
// alias of the winning company, so later emails resolve to it. Aliases are
// per company, not per application, so they survive a rescan that rebuilds
// applications. Domains are deliberately not aliased: a recruiting agency
// writes about many companies from one domain.

export interface CompanyRef {
  company: string | null
  companyDomain: string | null
}

/** The company an email's sender and name resolve to, after the person's links. */
export function resolveCompany<T extends CompanyRef>(ref: T, aliases: ReadonlyArray<CompanyAlias>): T {
  const key = ref.company ? companyKey(ref.company) : null
  const link = key ? aliases.find((a) => a.key === key) : undefined
  return link ? { ...ref, company: link.company } : ref
}

/** The alias to record when `source` is merged into `target`, if their names differ. */
export function aliasForMerge(source: { company: string }, target: { company: string }): CompanyAlias | null {
  const key = companyKey(source.company)
  return key && key !== companyKey(target.company) ? { key, label: source.company, company: target.company } : null
}

/**
 * Status after a merge. Not "whichever changed last": a hand-made row's
 * events are dated when you made it, an email's by when it arrived, so time
 * order across the two is meaningless. Precedence follows the email rules
 * (status.ts): withdrawn sticks, an offer outranks a rejection, and a closed
 * outcome outranks the stages before it.
 */
const STATUS_PRECEDENCE: ReadonlyArray<ApplicationStatus> = [
  'withdrawn',
  'offer',
  'rejected',
  'interviewing',
  'applied',
]

export function mergedStatus(a: ApplicationStatus, b: ApplicationStatus): ApplicationStatus {
  return STATUS_PRECEDENCE.indexOf(a) <= STATUS_PRECEDENCE.indexOf(b) ? a : b
}

interface DuplicateCandidate {
  id: string
  company: string
  companyDomain: string | null
}

/**
 * Applications that look like the same company as `app`, for the person to
 * confirm. Looser than email matching on purpose: "Acme" and "Acme Robotics"
 * are suggested here, but an email naming one never joins the other on its own.
 */
export function likelyDuplicates<T extends DuplicateCandidate>(
  app: DuplicateCandidate,
  others: ReadonlyArray<T>,
  aliases: ReadonlyArray<CompanyAlias>,
): Array<T> {
  const keyOf = (a: DuplicateCandidate) => companyKey(resolveCompany(a, aliases).company)
  const key = keyOf(app)
  const domain = app.companyDomain?.toLowerCase()
  return others.filter((o) => {
    if (o.id === app.id) {
      return false
    }
    const k = keyOf(o)
    const [short, long] = k.length < key.length ? [k, key] : [key, k]
    return (
      (domain && o.companyDomain?.toLowerCase() === domain) ||
      (short.length >= 4 && long.startsWith(short)) ||
      (short.length > 0 && short === long)
    )
  })
}

type MergeFields = Pick<
  Application,
  | 'role'
  | 'location'
  | 'jobUrl'
  | 'notes'
  | 'salary'
  | 'followUpAt'
  | 'followUpLabel'
  | 'appliedAt'
  | 'lastActivityAt'
  | 'source'
>

/**
 * The target's details after `source` is merged into it. The target wins
 * where both have a value; blanks are filled from the source. The domain is
 * not copied, for the same reason domains aren't aliased. Hand-made wins
 * over found-in-inbox, so a rescan (which rebuilds inbox-made applications)
 * keeps what the person merged.
 */
export function mergedFields(target: MergeFields, source: MergeFields): MergeFields {
  return {
    role: target.role === UNKNOWN_ROLE ? source.role : target.role,
    location: target.location ?? source.location,
    jobUrl: target.jobUrl ?? source.jobUrl,
    notes: [target.notes, source.notes].filter(Boolean).join('\n\n') || null,
    salary: target.salary ?? source.salary,
    // The follow-up travels as a pair: a date with the other one's label would mean nothing.
    ...(target.followUpAt || !source.followUpAt
      ? { followUpAt: target.followUpAt, followUpLabel: target.followUpLabel }
      : { followUpAt: source.followUpAt, followUpLabel: source.followUpLabel }),
    appliedAt: target.appliedAt < source.appliedAt ? target.appliedAt : source.appliedAt,
    lastActivityAt: target.lastActivityAt > source.lastActivityAt ? target.lastActivityAt : source.lastActivityAt,
    source: target.source === 'manual' || source.source === 'manual' ? 'manual' : 'email',
  }
}
