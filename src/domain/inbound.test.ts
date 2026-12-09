import { describe, expect, it } from 'vitest'

import {
  TOKEN_LENGTH,
  gmailFilterQuery,
  gmailFilterXml,
  gmailForwardingConfirmation,
  inboxTokenFrom,
  looksJobRelated,
  newInboxToken,
  threadIdOf,
  unwrapManualForward,
} from './inbound'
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

describe('inbox addresses', () => {
  it('makes tokens that round-trip through an address', () => {
    const token = newInboxToken()
    expect(token).toHaveLength(TOKEN_LENGTH)
    expect(inboxTokenFrom(`${token}@inbox.example.com`, 'inbox.example.com')).toBe(token)
  })

  it('ignores case and +tags, and rejects other domains and junk', () => {
    const token = newInboxToken()
    expect(inboxTokenFrom(`${token.toUpperCase()}+gmail@Inbox.Example.com`, 'inbox.example.com')).toBe(token)
    expect(inboxTokenFrom(`${token}@elsewhere.com`, 'inbox.example.com')).toBeNull()
    expect(inboxTokenFrom('postmaster@inbox.example.com', 'inbox.example.com')).toBeNull()
    expect(inboxTokenFrom('no-at-sign', 'inbox.example.com')).toBeNull()
  })
})

describe('what to forward', () => {
  it('builds a Gmail filter query from the keywords and ATS domains', () => {
    const q = gmailFilterQuery()
    expect(q).toMatch(/^\{application OR /)
    expect(q).toContain('"next steps"')
    expect(q).toContain('from:greenhouse.io')
    expect(q).toContain('-category:promotions')
  })

  it('writes the filter as an importable Gmail filter file, escaped', () => {
    const xml = gmailFilterXml('abc@inbox.example.com')
    expect(xml).toContain("<apps:property name='forwardTo' value='abc@inbox.example.com'/>")
    expect(xml).toContain('&quot;next steps&quot;')
    expect(xml).not.toContain('"next steps"')
  })

  it('treats ATS senders and job words as job-related, and newsletters as not', () => {
    expect(looksJobRelated(msg({ fromAddress: 'no-reply@us.greenhouse-mail.io', subject: 'Hello' }))).toBe(true)
    expect(looksJobRelated(msg({ subject: 'Your application to Acme' }))).toBe(true)
    expect(looksJobRelated(msg({ subject: 'Update', text: 'Unfortunately we will not be moving forward' }))).toBe(true)
    expect(looksJobRelated(msg({ subject: 'Weekly digest', text: 'Top stories this week' }))).toBe(false)
  })
})

describe('gmailForwardingConfirmation', () => {
  const confirmation = msg({
    fromAddress: 'forwarding-noreply@google.com',
    subject: '(#612345678) Gmail Forwarding Confirmation - Receive Mail from henry@gmail.com',
    text: [
      'henry@gmail.com has requested to automatically forward mail to your email address abc@inbox.example.com.',
      'Confirmation code: 612345678',
      'To allow henry@gmail.com to automatically forward mail to your address, please click the link below to confirm the request:',
      'https://mail-settings.google.com/mail/vf-%5BANGjdJ8abc%5D-xyz',
    ].join('\n'),
  })

  it('reads the code, the link and who asked', () => {
    expect(gmailForwardingConfirmation(confirmation)).toEqual({
      code: '612345678',
      url: 'https://mail-settings.google.com/mail/vf-%5BANGjdJ8abc%5D-xyz',
      requestedBy: 'henry@gmail.com',
    })
  })

  it('ignores the same text from anyone but Google', () => {
    expect(gmailForwardingConfirmation({ ...confirmation, fromAddress: 'attacker@example.com' })).toBeNull()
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
