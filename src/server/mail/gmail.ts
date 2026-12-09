import { Effect, Layer, Schema } from 'effect'

import { GoogleOAuth } from '../auth/google'
import { MailAuthError, MailError } from '../errors'
import { MailProvider } from './types'
import type { IncomingEmail, MailReader } from './types'

// Gmail REST API over fetch. Two calls do all the work:
//   users.messages.list  search → message ids (cheap: 5 quota units)
//   users.messages.get   one message, full MIME tree (5 units)
// Quota is 250 units per user per second, far above what a sync step uses.
// https://developers.google.com/workspace/gmail/api/reference/rest

/**
 * Search filter applied to every list. Skipping Promotions, Social and
 * Forums removes most newsletters and job-alert spam before we pay to
 * classify anything. Application emails land in Primary or Updates. A guess
 * worth revisiting with real data: if some ATS ever lands in Promotions,
 * drop that clause.
 */
export const GMAIL_FILTER = '-in:chats -in:sent -in:drafts -category:promotions -category:social -category:forums'

/** Max body text kept for classification. Jev bills by input tokens; the first few KB say what an email is. */
const MAX_TEXT = 4000

const ListResponse = Schema.Struct({
  messages: Schema.optional(Schema.Array(Schema.Struct({ id: Schema.String, threadId: Schema.String }))),
  nextPageToken: Schema.optional(Schema.String),
})

interface Part {
  readonly mimeType?: string | undefined
  readonly headers?: ReadonlyArray<{ readonly name: string; readonly value: string }> | undefined
  readonly body?: { readonly data?: string | undefined } | undefined
  readonly parts?: ReadonlyArray<Part> | undefined
}
const PartSchema: Schema.Codec<Part> = Schema.Struct({
  mimeType: Schema.optional(Schema.String),
  headers: Schema.optional(Schema.Array(Schema.Struct({ name: Schema.String, value: Schema.String }))),
  body: Schema.optional(Schema.Struct({ data: Schema.optional(Schema.String) })),
  parts: Schema.optional(Schema.Array(Schema.suspend((): Schema.Codec<Part> => PartSchema))),
})

const MessageResponse = Schema.Struct({
  id: Schema.String,
  threadId: Schema.optional(Schema.String),
  internalDate: Schema.String,
  snippet: Schema.optional(Schema.String),
  payload: PartSchema,
})

const ENTITIES = new Map([
  ['amp', '&'],
  ['lt', '<'],
  ['gt', '>'],
  ['quot', '"'],
  ['apos', "'"],
  ['nbsp', ' '],
])
export const decodeEntities = (s: string) =>
  s.replaceAll(/&(#\d+|#x[\da-f]+|\w+);/gi, (m, e: string) => {
    const named = ENTITIES.get(e.toLowerCase())
    if (named) {
      return named
    }
    const code = e.startsWith('#x')
      ? Number.parseInt(e.slice(2), 16)
      : e.startsWith('#')
        ? Number.parseInt(e.slice(1), 10)
        : Number.NaN
    return Number.isFinite(code) ? String.fromCodePoint(code) : m
  })

const htmlToText = (html: string) =>
  decodeEntities(
    html
      .replaceAll(/<(style|script|head)[\s\S]*?<\/\1>/gi, ' ')
      .replaceAll(/<br\s*\/?>|<\/(p|div|tr|li|h\d)>/gi, '\n')
      .replaceAll(/<[^>]+>/g, ' '),
  )

const decodeBody = (data: string) => {
  const bin = atob(data.replaceAll('-', '+').replaceAll('_', '/'))
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)))
}

/** Depth-first search for the first part of a MIME type, skipping attachments. */
function findPart(part: Part, mimeType: string): string | null {
  if (part.mimeType === mimeType && part.body?.data) {
    return decodeBody(part.body.data)
  }
  for (const child of part.parts ?? []) {
    const found = findPart(child, mimeType)
    if (found !== null) {
      return found
    }
  }
  return null
}

/** `"Acme Talent" <jobs@acme.com>` → { name: 'Acme Talent', address: 'jobs@acme.com' } */
export function parseFrom(header: string) {
  const m = /^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/.exec(header)
  if (m) {
    return { name: m[1]?.trim() || null, address: (m[2] ?? '').trim().toLowerCase() }
  }
  return { name: null as string | null, address: header.trim().toLowerCase() }
}

export function toIncomingEmail(msg: typeof MessageResponse.Type): IncomingEmail {
  const header = (name: string) =>
    msg.payload.headers?.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value ?? ''
  const from = parseFrom(header('From'))
  const plain = findPart(msg.payload, 'text/plain')
  const html = plain === null ? findPart(msg.payload, 'text/html') : null
  const text = (plain ?? (html ? htmlToText(html) : ''))
    .replaceAll(/[ \t]+/g, ' ')
    .replaceAll(/ ?\n[\s]*/g, '\n')
    .trim()
    .slice(0, MAX_TEXT)
  return {
    provider: 'gmail',
    providerMessageId: msg.id,
    threadId: msg.threadId ?? null,
    fromAddress: from.address,
    fromName: from.name,
    subject: header('Subject'),
    snippet: decodeEntities(msg.snippet ?? ''),
    text,
    receivedAt: new Date(Number(msg.internalDate)),
  }
}

/** Gmail's search takes epoch seconds for after:/before:, which avoids its local-timezone date parsing. */
export const windowQuery = (after: Date, before: Date) =>
  `after:${Math.floor(after.getTime() / 1000)} before:${Math.floor(before.getTime() / 1000)} ${GMAIL_FILTER}`

export const makeGmailReader = (accessToken: string, http: typeof fetch = fetch): MailReader => {
  const call = <A>(operation: string, path: string, schema: Schema.Codec<A>) =>
    Effect.gen(function* () {
      const res = yield* Effect.tryPromise({
        try: () =>
          http(`https://gmail.googleapis.com/gmail/v1/users/me/${path}`, {
            headers: { authorization: `Bearer ${accessToken}` },
          }),
        catch: (cause) => new MailError({ operation, cause }),
      })
      if (res.status === 401 || res.status === 403) {
        // 403 here usually means the gmail.readonly scope was removed.
        return yield* new MailAuthError({
          cause: `${operation}: ${res.status} ${yield* Effect.promise(() => res.text())}`,
        })
      }
      if (!res.ok) {
        return yield* new MailError({ operation, cause: `${res.status} ${yield* Effect.promise(() => res.text())}` })
      }
      const body = yield* Effect.tryPromise({
        try: () => res.json<unknown>(),
        catch: (cause) => new MailError({ operation, cause }),
      })
      return yield* Schema.decodeUnknownEffect(schema)(body).pipe(
        Effect.mapError((cause) => new MailError({ operation, cause })),
      )
    })

  return {
    list: (window, max) =>
      call(
        'messages.list',
        `messages?${new URLSearchParams({ q: windowQuery(window.after, window.before), maxResults: String(max) })}`,
        ListResponse,
      ).pipe(Effect.map((r) => ({ ids: (r.messages ?? []).map((m) => m.id), more: !!r.nextPageToken }))),
    get: (id) =>
      call('messages.get', `messages/${encodeURIComponent(id)}?format=full`, MessageResponse).pipe(
        Effect.map(toIncomingEmail),
      ),
  }
}

export const GmailProviderLive = Layer.effect(
  MailProvider,
  Effect.gen(function* () {
    const google = yield* GoogleOAuth
    return MailProvider.of({
      provider: 'gmail',
      open: (refreshToken) => google.accessToken(refreshToken).pipe(Effect.map((token) => makeGmailReader(token))),
    })
  }),
)
