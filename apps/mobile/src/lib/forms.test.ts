import { describe, expect, it } from 'vitest'

import { appliedDay, localDateTime, parseApplication, parseRound } from './forms'
import type { ApplicationDraft } from './forms'

const draft: ApplicationDraft = {
  company: ' Acme ',
  role: 'Engineer',
  status: 'applied',
  appliedAt: '2026-03-14',
  location: '',
  companyDomain: 'ACME.com',
  jobUrl: '',
  notes: '  ',
}

describe('parseApplication', () => {
  it('trims, nulls empty fields and lowercases the domain', () => {
    const result = parseApplication(draft)
    expect(result).toMatchObject({
      ok: true,
      value: { company: 'Acme', location: null, jobUrl: null, notes: null, companyDomain: 'acme.com' },
    })
  })

  it('stores the applied day at noon UTC so it reads back the same everywhere', () => {
    const result = parseApplication(draft)
    expect(result.ok && result.value.appliedAt.toISOString()).toBe('2026-03-14T12:00:00.000Z')
    expect(result.ok && appliedDay(result.value.appliedAt)).toBe('2026-03-14')
  })

  it.each([
    [{ company: ' ' }, 'company'],
    [{ role: '' }, 'role'],
    [{ appliedAt: '14/03/2026' }, 'YYYY-MM-DD'],
    [{ appliedAt: '2026-13-40' }, 'YYYY-MM-DD'],
    [{ jobUrl: 'acme.com/jobs' }, 'https://'],
  ])('rejects %j', (change, mention) => {
    const result = parseApplication({ ...draft, ...change })
    expect(!result.ok && result.error).toContain(mention)
  })
})

describe('parseRound', () => {
  const round = { kind: 'technical', outcome: 'scheduled', scheduledAt: '', notes: '' } as const

  it('accepts no date', () => {
    expect(parseRound(round)).toEqual({
      ok: true,
      value: { kind: 'technical', outcome: 'scheduled', scheduledAt: null, notes: null },
    })
  })

  it('reads a local date and time and round-trips it', () => {
    const result = parseRound({ ...round, scheduledAt: '2026-03-14 15:30' })
    expect(result.ok && localDateTime(result.value.scheduledAt ?? new Date(0))).toBe('2026-03-14 15:30')
  })

  it('rejects impossible times', () => {
    expect(parseRound({ ...round, scheduledAt: '2026-03-14 25:00' }).ok).toBe(false)
    expect(parseRound({ ...round, scheduledAt: '2026-02-30' }).ok).toBe(false)
    expect(parseRound({ ...round, scheduledAt: 'tomorrow' }).ok).toBe(false)
  })
})
