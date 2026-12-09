import { describe, expect, it } from 'vitest'

import { parseFrom, toIncomingEmail, windowQuery } from './gmail'

const b64 = (s: string) =>
  btoa(String.fromCharCode(...new TextEncoder().encode(s)))
    .replaceAll('+', '-')
    .replaceAll('/', '_')

describe('Gmail message parsing', () => {
  it('reads headers, prefers the plain-text part and decodes UTF-8', () => {
    const email = toIncomingEmail({
      id: 'm1',
      threadId: 't1',
      internalDate: '1764590400000',
      snippet: 'We&#39;d like to chat',
      payload: {
        mimeType: 'multipart/alternative',
        headers: [
          { name: 'From', value: '"Acme Talent" <Jobs@Acme.com>' },
          { name: 'Subject', value: 'Interview — next steps' },
        ],
        parts: [
          { mimeType: 'text/html', body: { data: b64('<p>HTML</p>') } },
          { mimeType: 'text/plain', body: { data: b64('Héllo,\n\n\nwe’d like to chat') } },
        ],
      },
    })
    expect(email).toMatchObject({
      providerMessageId: 'm1',
      threadId: 't1',
      fromAddress: 'jobs@acme.com',
      fromName: 'Acme Talent',
      subject: 'Interview — next steps',
      snippet: "We'd like to chat",
      text: 'Héllo,\nwe’d like to chat',
    })
    expect(email.receivedAt.toISOString()).toBe('2025-12-01T12:00:00.000Z')
  })

  it('falls back to HTML with tags stripped', () => {
    const email = toIncomingEmail({
      id: 'm2',
      internalDate: '0',
      payload: {
        mimeType: 'text/html',
        headers: [{ name: 'From', value: 'jobs@acme.com' }],
        body: { data: b64('<style>p{}</style><p>Unfortunately&nbsp;we</p><p>won&#39;t</p>') },
      },
    })
    expect(email.text).toBe("Unfortunately we\nwon't")
  })

  it('parses bare and named From headers', () => {
    expect(parseFrom('a@b.com')).toEqual({ name: null, address: 'a@b.com' })
    expect(parseFrom('Acme <a@b.com>')).toEqual({ name: 'Acme', address: 'a@b.com' })
  })

  it('searches by epoch seconds and filters out promotions', () => {
    expect(windowQuery(new Date(1_000_000), new Date(2_000_500))).toMatch(
      /^after:1000 before:2000 .*-category:promotions/,
    )
  })
})
