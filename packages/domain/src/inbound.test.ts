import { describe, expect, it } from 'vitest'

import { looksJobRelated, threadIdOf, unwrapManualForward } from './inbound'
import type { ParsedMessage } from './inbound'

const msg = (over: Partial<ParsedMessage> = {}): ParsedMessage => ({
  messageId: 'm1@example.com',
  inReplyTo: null,
  references: [],
  fromAddress: 'someone@example.com',
  fromName: null,
  subject: '',
  date: new Date('2026-09-01T10:00:00Z'),
  text: '',
  ...over,
})

describe('looksJobRelated', () => {
  it('treats ATS senders and job words as job-related, and newsletters as not', () => {
    expect(looksJobRelated(msg({ fromAddress: 'no-reply@us.greenhouse-mail.io', subject: 'Hello' }))).toBe(true)
    expect(looksJobRelated(msg({ subject: 'Your application to Acme' }))).toBe(true)
    expect(looksJobRelated(msg({ subject: 'Update', text: 'Unfortunately we will not be moving forward' }))).toBe(true)
    expect(looksJobRelated(msg({ subject: 'Weekly digest', text: 'Top stories this week' }))).toBe(false)
  })
})

describe('unwrapManualForward', () => {
  it('reads a Gmail-style forward', () => {
    const fwd = msg({
      fromAddress: 'henry@gmail.com',
      subject: 'Fwd: Your application to Acme',
      text: [
        'fyi',
        '',
        '---------- Forwarded message ---------',
        'From: Acme Recruiting <jobs@acme.com>',
        'Date: Mon, Sep 1, 2026 at 10:00 AM',
        'Subject: Your application to Acme',
        'To: <henry@gmail.com>',
        '',
        'Thank you for applying to Acme.',
      ].join('\n'),
    })
    const original = unwrapManualForward(fwd)
    expect(original).toMatchObject({
      fromAddress: 'jobs@acme.com',
      fromName: 'Acme Recruiting',
      subject: 'Your application to Acme',
      text: 'Thank you for applying to Acme.',
      messageId: 'm1@example.com',
    })
    expect(original?.date?.getFullYear()).toBe(2026)
  })

  it('reads an Outlook-style forward', () => {
    const fwd = msg({
      subject: 'FW: Interview with Acme',
      text: [
        '________________________________',
        'From: Jane Smith <jane@acme.com>',
        'Sent: Tuesday, September 2, 2026 9:15 AM',
        'To: Henry <henry@outlook.com>',
        'Subject: Interview with Acme',
        '',
        'Could you share your availability?',
      ].join('\r\n'),
    })
    expect(unwrapManualForward(fwd)).toMatchObject({
      fromAddress: 'jane@acme.com',
      subject: 'Interview with Acme',
      text: 'Could you share your availability?',
    })
  })

  it('returns null when there is no forwarded block', () => {
    expect(unwrapManualForward(msg({ subject: 'Fwd: hi', text: 'just text' }))).toBeNull()
  })
})

it('threads by the first reference, then In-Reply-To, then the message itself', () => {
  expect(threadIdOf({ messageId: 'c', inReplyTo: 'b', references: ['a', 'b'] })).toBe('a')
  expect(threadIdOf({ messageId: 'c', inReplyTo: 'b', references: [] })).toBe('b')
  expect(threadIdOf({ messageId: 'c', inReplyTo: null, references: [] })).toBe('c')
})
