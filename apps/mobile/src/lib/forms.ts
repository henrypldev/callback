import type { ApplicationInput, InterviewInput } from '@job-tracker/contracts/api'
import type { ApplicationStatus, InterviewKind, InterviewOutcome } from '@job-tracker/contracts/types'

// Turning what someone typed into the API's payloads. Pure, so the rules
// (required fields, dates) are tested without a screen.

export type Parsed<T> = { ok: true; value: T } | { ok: false; error: string }

const orNull = (text: string) => text.trim() || null

const DAY = /^\d{4}-\d{2}-\d{2}$/

/** "2026-03-14" for a Date, in the local calendar. */
export const isoDay = (d: Date = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

/** The calendar day an application was applied on, as stored (noon UTC) read back in UTC. */
export const appliedDay = (d: Date) => d.toISOString().slice(0, 10)

/** "2026-03-14 15:30" for a Date, in the local time zone: what the round time field shows and accepts. */
export const localDateTime = (d: Date) =>
  `${isoDay(d)} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`

export interface ApplicationDraft {
  company: string
  role: string
  status: ApplicationStatus
  /** YYYY-MM-DD */
  appliedAt: string
  location: string
  companyDomain: string
  jobUrl: string
  notes: string
  /** Not on the form yet; kept as it was. */
  salary?: string | null
}

export function parseApplication(draft: ApplicationDraft): Parsed<ApplicationInput> {
  const company = draft.company.trim()
  const role = draft.role.trim()
  if (!company) {
    return { ok: false, error: 'Add the company name.' }
  }
  if (!role) {
    return { ok: false, error: 'Add the role.' }
  }
  const day = draft.appliedAt.trim()
  // Noon UTC so the calendar day never shifts across time zones.
  const appliedAt = DAY.test(day) ? new Date(`${day}T12:00:00Z`) : null
  if (!appliedAt || Number.isNaN(appliedAt.getTime())) {
    return { ok: false, error: 'Write the date applied as YYYY-MM-DD, like 2026-03-14.' }
  }
  const jobUrl = orNull(draft.jobUrl)
  if (jobUrl && !/^https?:\/\/\S+$/i.test(jobUrl)) {
    return { ok: false, error: 'The job posting link should start with https://' }
  }
  return {
    ok: true,
    value: {
      company,
      role,
      status: draft.status,
      location: orNull(draft.location),
      jobUrl,
      companyDomain: orNull(draft.companyDomain)?.toLowerCase() ?? null,
      notes: orNull(draft.notes),
      salary: draft.salary ?? null,
      appliedAt,
    },
  }
}

export interface RoundDraft {
  kind: InterviewKind
  outcome: InterviewOutcome
  /** "YYYY-MM-DD HH:mm" in local time, or empty for not scheduled. */
  scheduledAt: string
  notes: string
}

export function parseRound(draft: RoundDraft): Parsed<InterviewInput> {
  const text = draft.scheduledAt.trim()
  let scheduledAt: Date | null = null
  if (text) {
    const match = /^(\d{4}-\d{2}-\d{2})(?:[ T](\d{1,2}):(\d{2}))?$/.exec(text)
    const hours = Number(match?.[2] ?? 9)
    const minutes = Number(match?.[3] ?? 0)
    if (!match || hours > 23 || minutes > 59) {
      return { ok: false, error: 'Write the time as YYYY-MM-DD HH:mm, like 2026-03-14 15:30, or leave it empty.' }
    }
    const [y, mo, d] = (match[1] ?? '').split('-').map(Number)
    scheduledAt = new Date(y ?? 0, (mo ?? 1) - 1, d, hours, minutes)
    if (Number.isNaN(scheduledAt.getTime()) || isoDay(scheduledAt) !== match[1]) {
      return { ok: false, error: 'That date doesn’t exist.' }
    }
  }
  return { ok: true, value: { kind: draft.kind, outcome: draft.outcome, scheduledAt, notes: orNull(draft.notes) } }
}
