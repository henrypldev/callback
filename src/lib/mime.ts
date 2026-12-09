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
    text: (email.text?.trim() || htmlToText(email.html ?? '')).slice(0, MAX_TEXT),
  }
}

/** Good enough for classification: drop tags, scripts and styles, decode the common entities. */
export function htmlToText(html: string): string {
  return html
    .replaceAll(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replaceAll(/<br\s*\/?>|<\/(?:p|div|tr|li|h\d)>/gi, '\n')
    .replaceAll(/<[^>]+>/g, ' ')
    .replaceAll('&nbsp;', ' ')
    .replaceAll('&amp;', '&')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'")
    .replaceAll(/[ \t]+/g, ' ')
    .replaceAll(/\n\s*\n+/g, '\n\n')
    .trim()
}
