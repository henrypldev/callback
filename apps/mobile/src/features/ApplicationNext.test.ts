import type { ApplicationSummary } from '@job-tracker/contracts/models'
import { describe, expect, test } from 'vitest'

import { rowNext } from './ApplicationNext'

const now = new Date(2026, 11, 9, 9, 0)
const daysAgo = (n: number) => new Date(now.getTime() - n * 86_400_000)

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
  appliedAt: daysAgo(0),
  lastActivityAt: daysAgo(0),
  createdAt: daysAgo(0),
  updatedAt: daysAgo(0),
  lastChange: null,
  question: null,
  interviews: [],
  ...over,
})

describe('the next step on a phone row', () => {
  test('an open question reads as needing you', () => {
    expect(rowNext(app({ question: { id: 'q', text: 'Did you apply?' } }), now)).toEqual({
      text: 'needs you',
      needs: true,
    })
  })

  test('a silent application warns how long it has been quiet', () => {
    expect(rowNext(app({ appliedAt: daysAgo(13), lastActivityAt: daysAgo(13) }), now)).toEqual({
      text: 'no reply in 13 days',
      needs: true,
    })
  })

  test('a fresh application says when it last moved', () => {
    expect(rowNext(app(), now)).toEqual({ text: 'today', needs: false })
    expect(rowNext(app({ lastActivityAt: daysAgo(3) }), now).text).toBe('3 days ago')
  })

  test('an offer with a deadline asks for a reply by that day', () => {
    const next = rowNext(
      app({ status: 'offer', followUpAt: new Date(2026, 11, 11), followUpLabel: 'Offer deadline' }),
      now,
    )
    expect(next.text).toMatch(/^reply by \S+ 11$/)
  })

  test('a round today says today and the time', () => {
    const at = new Date(2026, 11, 9, 15, 0)
    const next = rowNext(
      app({
        status: 'interviewing',
        interviews: [{ id: 'i', round: 1, kind: 'technical', outcome: 'scheduled', scheduledAt: at }],
      }),
      now,
    )
    expect(next.text).toMatch(/^today, /)
  })
})
