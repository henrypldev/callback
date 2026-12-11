import { expect, test } from 'vitest'

import { interviewIcs } from './ics'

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
