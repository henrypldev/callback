import type { ApplicationDetail, ApplicationSummary } from '@job-tracker/contracts/models'
import {
  INTERVIEW_KIND_LABELS,
  PIPELINE_GROUPS,
  PIPELINE_GROUP_LABELS,
  PIPELINE_GROUP_OF,
  STALE_AFTER_DAYS,
  STATUS_LABELS,
} from '@job-tracker/contracts/types'
import type { PipelineGroup } from '@job-tracker/contracts/types'
import { agentVisibleNotes } from '@job-tracker/domain/policy'
import { upcomingRounds } from '@job-tracker/domain/upcoming'

import { actorName, daysBetween, plural, weekdayDate, when } from './format'

// What the Applications page, Home's "Coming up" and the copy buttons say
// about applications. Pure, and tested in applications.test.ts.

/** The "Next" column, and the meta line on phones. `tone` colours it. */
export type Next =
  | { kind: 'question'; text: string; tone: 'needs' }
  | { kind: 'interview'; text: string; at: Date; tone: 'plain' }
  | { kind: 'follow_up'; text: string; at: Date; tone: 'plain' }
  | { kind: 'stale'; text: string; days: number; tone: 'needs' }
  | { kind: 'waiting'; text: string; tone: 'muted' }
  | { kind: 'none'; text: string; tone: 'muted' }

/** Days since anything happened to an applied application, when that's STALE_AFTER_DAYS or more. Null otherwise. */
export function staleDays(app: ApplicationSummary, now: Date): number | null {
  if (app.status !== 'applied') {
    return null
  }
  const days = daysBetween(app.lastActivityAt, now)
  return days >= STALE_AFTER_DAYS ? days : null
}

/** What happens next: an open question, the next round, a follow-up, or the wait. */
export function nextStep(app: ApplicationSummary, now: Date): Next {
  if (app.question) {
    return { kind: 'question', text: `${app.question.text} Answer on Home`, tone: 'needs' }
  }
  const round = nextRound(app.interviews, now)
  if (round) {
    return {
      kind: 'interview',
      text: `${INTERVIEW_KIND_LABELS[round.kind]} · ${when(round.at)}`,
      at: round.at,
      tone: 'plain',
    }
  }
  if (app.followUpAt && app.followUpAt >= startOfToday(now)) {
    return {
      kind: 'follow_up',
      text: `${app.followUpLabel ?? 'Follow up'} · ${weekdayDate(app.followUpAt)}`,
      at: app.followUpAt,
      tone: 'plain',
    }
  }
  const stale = staleDays(app, now)
  if (stale !== null) {
    return { kind: 'stale', text: `No reply in ${stale} days`, days: stale, tone: 'needs' }
  }
  if (app.status === 'applied' || app.status === 'interviewing') {
    return { kind: 'waiting', text: 'Waiting', tone: 'muted' }
  }
  return { kind: 'none', text: app.status === 'offer' ? 'Decide' : STATUS_LABELS[app.status], tone: 'muted' }
}

/** The soonest scheduled round that hasn't started, with its date. */
export function nextRound<I extends { outcome: string; scheduledAt: Date | null }>(
  interviews: ReadonlyArray<I>,
  now: Date,
): (I & { at: Date }) | undefined {
  return interviews
    .flatMap((i) =>
      i.outcome === 'scheduled' && i.scheduledAt && i.scheduledAt >= now ? [{ ...i, at: i.scheduledAt }] : [],
    )
    .toSorted((a, b) => a.at.getTime() - b.at.getTime())[0]
}

const startOfToday = (now: Date) => new Date(now.getFullYear(), now.getMonth(), now.getDate())

/** The Applications page's filter chips. */
export type AppFilter = 'all' | PipelineGroup | 'stale'

export const matchesFilter = (filter: AppFilter, app: ApplicationSummary, now: Date) =>
  filter === 'all' ? true : filter === 'stale' ? staleDays(app, now) !== null : PIPELINE_GROUP_OF[app.status] === filter

/** The order the page lists groups in: what's moving first, closed last. */
export const GROUP_ORDER: ReadonlyArray<PipelineGroup> = ['talking', 'offer', 'applied', 'closed']

/** Applications split by pipeline group, newest change first within each, empty groups left out. */
export function grouped(apps: ReadonlyArray<ApplicationSummary>) {
  return GROUP_ORDER.flatMap((group) => {
    const inGroup = apps
      .filter((a) => PIPELINE_GROUP_OF[a.status] === group)
      .toSorted((a, b) => changedAt(b).getTime() - changedAt(a).getTime())
    return inGroup.length > 0 ? [{ group, apps: inGroup }] : []
  })
}

export const changedAt = (app: ApplicationSummary) => app.lastChange?.at ?? app.lastActivityAt

export function groupCounts(apps: ReadonlyArray<ApplicationSummary>): Record<PipelineGroup, number> {
  const counts = { offer: 0, talking: 0, applied: 0, closed: 0 }
  for (const app of apps) {
    counts[PIPELINE_GROUP_OF[app.status]]++
  }
  return counts
}

/** One thing on Home's "Coming up": a round or a follow-up date ahead. */
export type Upcoming = {
  key: string
  applicationId: string
  at: Date
  title: string
  meta: string
  tile: 'interview' | 'offer' | 'applied'
}

export function comingUp(apps: ReadonlyArray<ApplicationSummary>, now: Date): Array<Upcoming> {
  const rounds = upcomingRounds(apps, now).map(({ applicationId, company, interview }): Upcoming => ({
    key: interview.id,
    applicationId,
    at: interview.scheduledAt,
    title: `${company} · ${INTERVIEW_KIND_LABELS[interview.kind]}`,
    meta: `${when(interview.scheduledAt)} · round ${interview.round}`,
    tile: 'interview',
  }))
  const followUps = apps.flatMap((a): Array<Upcoming> => {
    const at = a.followUpAt
    if (!at || at < startOfToday(now) || PIPELINE_GROUP_OF[a.status] === 'closed') {
      return []
    }
    return [
      {
        key: `follow-up:${a.id}`,
        applicationId: a.id,
        at,
        title: `${a.company} · ${a.followUpLabel ?? 'Follow up'}`,
        meta: weekdayDate(at),
        tile: a.status === 'offer' ? 'offer' : 'applied',
      },
    ]
  })
  return [...rounds, ...followUps].toSorted((a, b) => a.at.getTime() - b.at.getTime())
}

/** "Talking · round 2 of 4": the round you're on (the next scheduled, else the last done) of all live rounds. */
export function roundOf(interviews: ApplicationDetail['interviews']): { round: number; of: number } | null {
  const live = interviews.filter((i) => i.outcome !== 'cancelled').toSorted((a, b) => a.round - b.round)
  if (live.length === 0) {
    return null
  }
  const current = live.find((i) => i.outcome === 'scheduled') ?? live.at(-1)
  if (!current) {
    return null
  }
  return { round: live.indexOf(current) + 1, of: live.length }
}

const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : '')

const csvCell = (value: string) => (/[",\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value)

/** Every application as CSV, one row each, for "Export CSV". Dates as YYYY-MM-DD. */
export function toCsv(apps: ReadonlyArray<ApplicationSummary>, now: Date): string {
  const header = [
    'Company',
    'Role',
    'Status',
    'Group',
    'Next',
    'Applied',
    'Last change',
    'By',
    'Location',
    'Salary',
    'Job post',
  ]
  const rows = apps.map((a) => [
    a.company,
    a.role,
    STATUS_LABELS[a.status],
    PIPELINE_GROUP_LABELS[PIPELINE_GROUP_OF[a.status]],
    nextStep(a, now).text,
    day(a.appliedAt),
    day(changedAt(a)),
    a.lastChange ? actorName(a.lastChange.actor) : '',
    a.location ?? '',
    a.salary ?? '',
    a.jobUrl ?? '',
  ])
  return [header, ...rows].map((row) => row.map(csvCell).join(',')).join('\n')
}

/** All applications as plain text for "Copy for any AI": grouped, one line each. */
export function applicationsAsText(apps: ReadonlyArray<ApplicationSummary>, now: Date): string {
  const sections = PIPELINE_GROUPS.flatMap((group) => {
    const inGroup = apps.filter((a) => PIPELINE_GROUP_OF[a.status] === group)
    if (inGroup.length === 0) {
      return []
    }
    const lines = inGroup.map((a) => {
      const next = nextStep(a, now)
      return `- ${a.company}, ${a.role} (${STATUS_LABELS[a.status]}). Next: ${next.text}.`
    })
    return [`${PIPELINE_GROUP_LABELS[group]} (${inGroup.length})`, ...lines]
  })
  return [`My job search: ${plural(apps.length, 'application')}.`, '', ...sections].join('\n')
}

/** One application as plain text for "Copy for an agent". Private `//` note lines are left out. */
export function applicationAsText(app: ApplicationDetail): string {
  const lines = [
    `${app.company}: ${app.role}`,
    `Status: ${STATUS_LABELS[app.status]}`,
    `Applied: ${app.appliedAt.toISOString().slice(0, 10)}`,
  ]
  if (app.location) {
    lines.push(`Location: ${app.location}`)
  }
  if (app.salary) {
    lines.push(`Salary: ${app.salary}`)
  }
  if (app.jobUrl) {
    lines.push(`Job post: ${app.jobUrl}`)
  }
  if (app.followUpAt) {
    lines.push(`Follow-up: ${app.followUpLabel ?? 'Follow up'} on ${app.followUpAt.toISOString().slice(0, 10)}`)
  }
  for (const i of app.interviews.toSorted((a, b) => a.round - b.round)) {
    const at = i.scheduledAt ? ` on ${i.scheduledAt.toISOString().slice(0, 16).replace('T', ' ')}` : ''
    lines.push(`Round ${i.round}: ${INTERVIEW_KIND_LABELS[i.kind]}${at} (${i.outcome})`)
  }
  for (const c of app.contacts) {
    lines.push(`Contact: ${c.name}${c.role ? `, ${c.role}` : ''}${c.email ? ` <${c.email}>` : ''}`)
  }
  const notes = agentVisibleNotes(app.notes)
  if (notes) {
    lines.push('', 'Notes:', notes)
  }
  for (const note of app.prepNotes) {
    lines.push('', `${note.title ?? 'Prep notes'}:`, note.body)
  }
  return lines.join('\n')
}

/** Starts a download of `text` as a file, in the browser. */
export function download(filename: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }))
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}
