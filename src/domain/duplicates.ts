import { UNKNOWN_ROLE } from './emailPlan'
import { companyKey } from './jobEmail'
import type { Application, CompanyAlias } from './models'

// "Is this the same company?" Emails name one company many ways: "Acme",
// "Acme Robotics", a recruiter at acmehq.com. When the person merges two
// applications, we remember the losing name and domain as aliases of the
// winning company, so later emails resolve to it. Aliases are per company,
// not per application, so they survive a rescan that rebuilds applications.

export interface CompanyRef {
  company: string | null
  companyDomain: string | null
}

/** The company an email's sender and name resolve to, after the person's links. */
export function resolveCompany<T extends CompanyRef>(ref: T, aliases: ReadonlyArray<CompanyAlias>): T {
  const domain = ref.companyDomain?.toLowerCase()
  const key = ref.company ? companyKey(ref.company) : null
  const link =
    (domain && aliases.find((a) => a.kind === 'domain' && a.key === domain)) ||
    (key && aliases.find((a) => a.kind === 'name' && a.key === key)) ||
    null
  return link ? { ...ref, company: link.company } : ref
}

/**
 * Aliases to record when `source` is merged into `target`: the source's name
 * (when it differs) and its domain (when it has one the target doesn't).
 */
export function aliasesForMerge(
  source: { company: string; companyDomain: string | null },
  target: { company: string; companyDomain: string | null },
): Array<CompanyAlias> {
  const out: Array<CompanyAlias> = []
  const key = companyKey(source.company)
  if (key && key !== companyKey(target.company)) {
    out.push({ kind: 'name', key, label: source.company, company: target.company })
  }
  const domain = source.companyDomain?.toLowerCase()
  if (domain && domain !== target.companyDomain?.toLowerCase()) {
    out.push({ kind: 'domain', key: domain, label: domain, company: target.company })
  }
  return out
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
  'role' | 'companyDomain' | 'location' | 'jobUrl' | 'notes' | 'appliedAt' | 'lastActivityAt' | 'source'
>

/**
 * The target's details after `source` is merged into it. The target wins
 * where both have a value; blanks are filled from the source. Hand-made wins
 * over found-in-inbox, so a rescan (which rebuilds inbox-made applications)
 * keeps what the person merged.
 */
export function mergedFields(target: MergeFields, source: MergeFields): MergeFields {
  return {
    role: target.role === UNKNOWN_ROLE ? source.role : target.role,
    companyDomain: target.companyDomain ?? source.companyDomain,
    location: target.location ?? source.location,
    jobUrl: target.jobUrl ?? source.jobUrl,
    notes: [target.notes, source.notes].filter(Boolean).join('\n\n') || null,
    appliedAt: target.appliedAt < source.appliedAt ? target.appliedAt : source.appliedAt,
    lastActivityAt: target.lastActivityAt > source.lastActivityAt ? target.lastActivityAt : source.lastActivityAt,
    source: target.source === 'manual' || source.source === 'manual' ? 'manual' : 'email',
  }
}
