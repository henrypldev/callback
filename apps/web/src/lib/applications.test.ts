import type { ApplicationDetail, ApplicationSummary } from '@job-tracker/contracts/models'
import { describe, expect, test } from 'vitest'

import { applicationAsText, comingUp, grouped, matchesFilter, nextStep, roundOf, toCsv } from './applications'

const now = new Date(2026, 11, 9, 9, 0)
const daysAgo = (n: number) => new Date(now.getTime() - n * 86_400_000)
const inDays = (n: number) => new Date(now.getTime() + n * 86_400_000)

const app = (over: Partial<ApplicationSummary> = {}): ApplicationSummary => ({
  id: 'a1',
  company: 'Figma',
  role: 'Product Designer',
  status: 'applied',
  source: 'email',
  location: null,
  jobUrl: null,
  companyDomain: null,
  notes: null,
  salary: null,
  followUpAt: null,
  followUpLabel: null,
  appliedAt: daysAgo(3),
  lastActivityAt: daysAgo(3),
  createdAt: daysAgo(3),
  updatedAt: daysAgo(3),
  lastChange: null,
  question: null,
  interviews: [],
  ...over,
})

describe('the Next column', () => {
  test('an open question comes first, pointing at Home', () => {
    const next = nextStep(app({ question: { id: 'q', text: 'Did you apply?' } }), now)
    expect(next).toMatchObject({ kind: 'question', tone: 'needs', text: 'Did you apply? Answer on Home' })
  })

  test('then the next scheduled round, ignoring past and cancelled ones', () => {
    const next = nextStep(
      app({
        status: 'interviewing',
        interviews: [
          { id: 'i1', round: 1, kind: 'recruiter_screen', outcome: 'scheduled', scheduledAt: daysAgo(1) },
          { id: 'i2', round: 2, kind: 'technical', outcome: 'cancelled', scheduledAt: inDays(1) },
          { id: 'i3', round: 3, kind: 'onsite', outcome: 'scheduled', scheduledAt: inDays(4) },
        ],
      }),
      now,
    )
    expect(next.kind).toBe('interview')
    expect(next.text).toMatch(/^Onsite · /)
  })

  test('then a follow-up date, then the wait', () => {
    expect(nextStep(app({ followUpAt: inDays(2), followUpLabel: 'Reply by' }), now).text).toMatch(/^Reply by · /)
    expect(nextStep(app(), now)).toMatchObject({ kind: 'waiting', text: 'Waiting' })
  })

  test('an applied application quiet for 10+ days says how long', () => {
    const quiet = app({ lastActivityAt: daysAgo(13) })
    expect(nextStep(quiet, now)).toMatchObject({ kind: 'stale', text: 'No reply in 13 days', tone: 'needs' })
    expect(matchesFilter('stale', quiet, now)).toBe(true)
    expect(matchesFilter('stale', app({ lastActivityAt: daysAgo(9) }), now)).toBe(false)
    expect(matchesFilter('stale', app({ status: 'interviewing', lastActivityAt: daysAgo(30) }), now)).toBe(false)
  })
})

test('groups go Talking, Offer, Applied, Closed, latest change first, empty ones dropped', () => {
  const apps = [
    app({ id: 'old', lastActivityAt: daysAgo(9) }),
    app({ id: 'new', lastActivityAt: daysAgo(1) }),
    app({ id: 'rej', status: 'rejected' }),
    app({ id: 'wd', status: 'withdrawn' }),
    app({ id: 'talk', status: 'interviewing' }),
  ]
  expect(grouped(apps).map((g) => [g.group, g.apps.map((a) => a.id)])).toEqual([
    ['talking', ['talk']],
    ['applied', ['new', 'old']],
    ['closed', ['rej', 'wd']],
  ])
})

test('Coming up mixes rounds and follow-ups by date and skips closed ones', () => {
  const items = comingUp(
    [
      app({
        id: 'a',
        status: 'interviewing',
        interviews: [{ id: 'i', round: 2, kind: 'technical', outcome: 'scheduled', scheduledAt: inDays(3) }],
      }),
      app({ id: 'b', status: 'offer', followUpAt: inDays(1), followUpLabel: 'Offer deadline' }),
      app({ id: 'c', status: 'rejected', followUpAt: inDays(2) }),
    ],
    now,
  )
  expect(items.map((i) => [i.applicationId, i.title])).toEqual([
    ['b', 'Figma · Offer deadline'],
    ['a', 'Figma · Technical'],
  ])
})

const round = (
  n: number,
  outcome: 'scheduled' | 'completed' | 'cancelled',
): ApplicationDetail['interviews'][number] => ({
  id: `i${n}`,
  applicationId: 'a1',
  round: n,
  kind: 'technical',
  outcome,
  scheduledAt: null,
  notes: null,
  sourceEmailId: null,
  createdAt: now,
  updatedAt: now,
})

test('round N of M counts live rounds and points at the next scheduled one', () => {
  expect(roundOf([round(1, 'completed'), round(2, 'scheduled'), round(3, 'cancelled'), round(4, 'scheduled')])).toEqual(
    { round: 2, of: 3 },
  )
  expect(roundOf([round(1, 'completed')])).toEqual({ round: 1, of: 1 })
  expect(roundOf([])).toBeNull()
})

test('the CSV quotes cells with commas and quotes', () => {
  const csv = toCsv([app({ role: 'Engineer, "Mobile"' })], now)
  const [header, row] = csv.split('\n')
  expect(header).toMatch(/^Company,Role,Status/)
  expect(row).toContain('"Engineer, ""Mobile"""')
})

test('the copy for an agent leaves out private // note lines', () => {
  const detail: ApplicationDetail = {
    ...app({ notes: 'Ask about the team size.\n// my number is £135k' }),
    interviews: [],
    emails: [],
    contacts: [],
    prepNotes: [],
    activity: [],
    questions: [],
  }
  const text = applicationAsText(detail)
  expect(text).toContain('Ask about the team size.')
  expect(text).not.toContain('135k')
})
