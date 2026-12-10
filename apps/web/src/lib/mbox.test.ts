import { parseMessage } from '@job-tracker/domain/mime'
import { describe, expect, it } from 'vitest'

import { peekHeaders, scanMbox, splitMbox } from './mbox'

const raw = (over: { from?: string; subject?: string; date?: string; labels?: string; body?: string; id?: string }) =>
  [
    `From: ${over.from ?? 'Acme Hiring <jobs@acme.com>'}`,
    `To: henry@gmail.com`,
    `Subject: ${over.subject ?? 'Your application to Acme'}`,
    `Date: ${over.date ?? 'Mon, 1 Sep 2026 10:00:00 +0000'}`,
    `Message-ID: <${over.id ?? 'a1@acme.com'}>`,
    ...(over.labels ? [`X-Gmail-Labels: ${over.labels}`] : []),
    'Content-Type: text/plain; charset=utf-8',
    '',
    over.body ?? 'Thank you for applying to Acme.',
    '',
  ].join('\r\n')

const mbox = (...messages: Array<string>) =>
  messages.map((m, i) => `From 17${i}@xxx Mon Sep 01 10:00:00 +0000 2026\r\n${m}`).join('')

/** A stream that hands out the text in tiny chunks, so From_ lines get split across reads. */
const chunked = (text: string, size = 7) => {
  const bytes = new TextEncoder().encode(text)
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (let i = 0; i < bytes.length; i += size) {
        controller.enqueue(bytes.slice(i, i + size))
      }
      controller.close()
    },
  })
}

describe('splitMbox', () => {
  it('splits on From_ lines, even across chunk boundaries, and drops them', async () => {
    const parts: Array<string> = []
    for await (const m of splitMbox(chunked(mbox(raw({ id: 'a' }), raw({ id: 'b', body: '>From the team' }))))) {
      parts.push(new TextDecoder().decode(m))
    }
    expect(parts).toHaveLength(2)
    expect(parts[0]).toMatch(/^From: Acme Hiring/)
    expect(parts[1]).toContain('<b>')
    expect(parts[1]).toContain('>From the team')
  })
})

describe('peekHeaders', () => {
  it('reads Date and X-Gmail-Labels without parsing the body', () => {
    const h = peekHeaders(new TextEncoder().encode(raw({ labels: 'Inbox,Category Promotions' })))
    expect(h.date?.toISOString()).toBe('2026-09-01T10:00:00.000Z')
    expect(h.labels).toBe('Inbox,Category Promotions')
  })
})

describe('parseMessage', () => {
  it('turns raw MIME into a ParsedMessage', async () => {
    const m = await parseMessage(raw({}))
    expect(m).toMatchObject({
      messageId: 'a1@acme.com',
      fromAddress: 'jobs@acme.com',
      fromName: 'Acme Hiring',
      subject: 'Your application to Acme',
      text: 'Thank you for applying to Acme.',
    })
  })
})

describe('scanMbox', () => {
  it('keeps job emails from the start date on, oldest first, and skips promotions', async () => {
    const file = new Blob([
      mbox(
        raw({ id: 'late', subject: 'Interview with Acme', date: 'Wed, 10 Sep 2026 10:00:00 +0000' }),
        raw({ id: 'early', date: 'Tue, 2 Sep 2026 10:00:00 +0000' }),
        raw({ id: 'too-old', date: 'Fri, 1 Aug 2025 10:00:00 +0000' }),
        raw({ id: 'promo', labels: 'Category Promotions', subject: 'Apply now: 50% off' }),
        raw({ id: 'news', subject: 'Weekly digest', body: 'Top stories' }),
      ),
    ])
    const progress: Array<number> = []
    const scan = await scanMbox(file, new Date('2026-08-01'), (p) => progress.push(p.bytes))
    expect(scan.read).toBe(5)
    expect(scan.messages.map((m) => m.messageId)).toEqual(['early', 'late'])
    expect(progress.at(-1)).toBe(file.size)
  })
})
