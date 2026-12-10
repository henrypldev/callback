import PostalMime from 'postal-mime'

import type { ParsedMessage } from '~/domain/inbound'

// Raw RFC 822 bytes → ParsedMessage. postal-mime is a dependency-free MIME
// parser that runs in Workers and in browsers, so the Email Worker and the
// .mbox import (which parses in your browser) share this one function.

/** Keep this much body text. Plenty for classification; we never store bodies. */
export const MAX_TEXT = 8000

const unbracket = (id: string) => id.trim().replaceAll(/^<|>$/g, '')

export async function parseMessage(raw: ReadableStream | ArrayBuffer | Uint8Array | string): Promise<ParsedMessage> {
  const email = await PostalMime.parse(raw, { attachmentEncoding: 'arraybuffer' })
  const date = email.date ? new Date(email.date) : null
  return {
    messageId: email.messageId ? unbracket(email.messageId) : null,
    inReplyTo: email.inReplyTo ? unbracket(email.inReplyTo) : null,
    references: (email.references ?? '').split(/\s+/).filter(Boolean).map(unbracket),
    fromAddress: (email.from?.address ?? '').toLowerCase(),
    fromName: email.from?.name || null,
    subject: email.subject ?? '',
    date: date && !Number.isNaN(date.getTime()) ? date : null,
    text: bodyText(email.text, email.html).slice(0, MAX_TEXT),
  }
}

/**
 * The plain-text part when it has the content. Many ATS emails ship a stub
 * text part ("View this email in your browser") with everything in the HTML,
 * so a text part much shorter than the HTML's text loses to it.
 */
function bodyText(text: string | undefined, html: string | undefined): string {
  const plain = text?.trim() ?? ''
  const fromHtml = html ? htmlToText(html) : ''
  return plain.length >= 200 || plain.length * 2 >= fromHtml.length ? plain || fromHtml : fromHtml
}

const ENTITIES = new Map([
  ['nbsp', ' '],
  ['amp', '&'],
  ['lt', '<'],
  ['gt', '>'],
  ['quot', '"'],
  ['apos', "'"],
  ['rsquo', '’'],
  ['lsquo', '‘'],
  ['rdquo', '”'],
  ['ldquo', '“'],
  ['ndash', '–'],
  ['mdash', '—'],
  ['middot', '·'],
  ['hellip', '…'],
  ['bull', '•'],
])

/** Good enough for classification: drop tags, scripts and styles, decode the common entities. */
export function htmlToText(html: string): string {
  return html
    .replaceAll(/<(script|style|head)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replaceAll(/<br\s*\/?>|<\/(?:p|div|tr|td|li|h\d|table)>/gi, '\n')
    .replaceAll(/<!--[\s\S]*?-->/g, ' ')
    .replaceAll(/<[^>]+>/g, ' ')
    .replaceAll(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (whole, dec?: string, hex?: string, name?: string) => {
      const code = dec ? Number(dec) : hex ? Number.parseInt(hex, 16) : null
      if (code !== null) {
        return code > 0 && code < 0x11_00_00 ? String.fromCodePoint(code) : ' '
      }
      return ENTITIES.get(name?.toLowerCase() ?? '') ?? whole
    })
    .replaceAll(/[\u00a0\u200b-\u200d\u2060\ufeff]/g, ' ')
    .replaceAll(/[ \t]+/g, ' ')
    .replaceAll(/ *\n */g, '\n')
    .replaceAll(/\n{3,}/g, '\n\n')
    .trim()
}
