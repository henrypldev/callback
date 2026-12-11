import type { ApplicationSummary } from '@job-tracker/contracts/models'
import { describe, expect, it } from 'vitest'

import { upcomingRounds } from './upcoming'

const now = new Date('2026-12-10T12:00:00Z')

const app = (
  id: string,
  status: ApplicationSummary['status'],
  rounds: ApplicationSummary['interviews'],
): ApplicationSummary => ({
  id,
  company: id,
  role: 'Engineer',
  status,
  source: 'manual',
  location: null,
  jobUrl: null,
  companyDomain: null,
  notes: null,
  salary: null,
  followUpAt: null,
  followUpLabel: null,
  appliedAt: now,
  lastActivityAt: now,
  createdAt: now,
  updatedAt: now,
  lastChange: null,
  question: null,
  interviews: rounds,
})

const round = (
  id: string,
  scheduledAt: string | null,
  outcome: 'scheduled' | 'completed' | 'cancelled' = 'scheduled',
) => ({
  id,
  round: 1,
  kind: 'technical' as const,
  outcome,
  scheduledAt: scheduledAt ? new Date(scheduledAt) : null,
})

describe('upcomingRounds', () => {
  it('lists scheduled rounds still ahead, soonest first', () => {
    const rounds = upcomingRounds(
      [
        app('late', 'interviewing', [round('b', '2026-12-15T10:00:00Z')]),
        app('soon', 'interviewing', [round('a', '2026-12-11T10:00:00Z'), round('past', '2026-12-09T10:00:00Z')]),
      ],
      now,
    )
    expect(rounds.map((r) => r.interview.id)).toEqual(['a', 'b'])
    expect(rounds[0]?.company).toBe('soon')
  })

  it('skips undated, finished and cancelled rounds, and closed applications', () => {
    const rounds = upcomingRounds(
      [
        app('x', 'interviewing', [
          round('undated', null),
          round('done', '2026-12-11T10:00:00Z', 'completed'),
          round('off', '2026-12-11T10:00:00Z', 'cancelled'),
        ]),
        app('gone', 'rejected', [round('closed', '2026-12-11T10:00:00Z')]),
      ],
      now,
    )
    expect(rounds).toEqual([])
  })
})
