import type { ActivityEntry } from '@job-tracker/contracts/models'
import { expect, test } from 'vitest'

import { byDay, describe, matchesActor, metaLine } from './describe'
import { interviewIcs } from './ics'

const claude = { kind: 'agent', name: 'Claude', client: 'claude', tokenId: null } as const

const entry = (over: Partial<ActivityEntry>): ActivityEntry => ({
  id: 'e1',
  applicationId: 'a1',
  company: 'Stripe',
  role: 'Mobile Engineer',
  at: new Date(2026, 11, 9, 10, 2),
  actor: claude,
  change: { kind: 'status', from: 'applied', to: 'rejected' },
  confidence: 0.98,
  evidence: null,
  undoneAt: null,
  undoable: true,
  unread: true,
  ...over,
})

test('a rejection reads as a closed application, in grey, never red', () => {
  const e = entry({
    evidence: { emailId: null, from: 'Stripe Recruiting', before: '', hit: 'other candidates', after: '' },
  })
  expect(describe(e)).toMatchObject({ title: 'Stripe closed your application', tile: 'closed' })
  expect(metaLine(e)).toBe('Moved to Closed by Claude · 98% sure · from Stripe Recruiting')
})

test('the inbox is named with "from", and your own changes carry no confidence', () => {
  expect(
    metaLine(entry({ actor: { kind: 'inbox' }, change: { kind: 'created', status: 'applied' }, confidence: null })),
  ).toBe('Added from Inbox · Mobile Engineer')
  expect(
    metaLine(
      entry({ actor: { kind: 'you', via: null }, change: { kind: 'status', from: 'applied', to: 'withdrawn' } }),
    ),
  ).toBe('Changed by You')
})

test('a booked round is a blue interview tile with its date', () => {
  const d = describe(
    entry({
      change: {
        kind: 'interview_added',
        interviewId: 'i',
        round: 2,
        interviewKind: 'technical',
        scheduledAt: new Date(2026, 11, 11, 15, 0),
      },
    }),
  )
  expect(d.title).toBe('Stripe booked your technical round')
  expect(d.tile).toBe('interview')
  expect(d.details[0]).toMatch(/11/)
})

test('actor filters match by kind, and agents by name', () => {
  expect(matchesActor('agent:Claude', claude)).toBe(true)
  expect(matchesActor('agent:ChatGPT', claude)).toBe(false)
  expect(matchesActor('inbox', { kind: 'inbox' })).toBe(true)
  expect(matchesActor('everyone', { kind: 'you', via: null })).toBe(true)
})

test('entries group by calendar day, newest first', () => {
  const now = new Date(2026, 11, 9, 12)
  const days = byDay(
    [
      { id: 'a', at: new Date(2026, 11, 9, 9) },
      { id: 'b', at: new Date(2026, 11, 9, 1) },
      { id: 'c', at: new Date(2026, 11, 8, 23) },
    ],
    now,
  )
  expect(days.map((d) => [d.key, d.entries.map((e) => e.id)])).toEqual([
    [0, ['a', 'b']],
    [1, ['c']],
  ])
})

test('the calendar file escapes text and spans an hour by default', () => {
  const ics = interviewIcs({
    uid: 'i1',
    title: 'Figma, technical; round 2',
    start: new Date(Date.UTC(2026, 11, 11, 15)),
    now: new Date(Date.UTC(2026, 11, 9)),
  })
  expect(ics).toContain(String.raw`SUMMARY:Figma\, technical\; round 2`)
  expect(ics).toContain('DTSTART:20261211T150000Z')
  expect(ics).toContain('DTEND:20261211T160000Z')
})
