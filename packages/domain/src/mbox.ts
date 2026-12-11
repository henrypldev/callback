import { looksJobRelated } from './inbound'
import type { ParsedMessage } from './inbound'
import { parseMessage } from './mime'

// Reading a Google Takeout .mbox on the client (the web app and the phone app).
//
// Why on the client and not on the server? A whole-mailbox export is often
// several gigabytes. A Worker can take at most 100 MB per request, and
// uploading gigabytes only to throw away 99% of them is slow and wasteful.
// The client can read the file from disk a chunk at a time, keep the few
// hundred job emails, and send just their text. Memory stays flat because
// we never hold more than one message plus the ones we keep.
//
// An .mbox is every message concatenated, each starting with a line that
// begins "From " (the "From_ line"). Lines in a body that begin "From " are
// escaped as ">From ", so a line starting with "From " always starts a new
// message.

const FROM_LINE = new TextEncoder().encode('\nFrom ')

/**
 * Where an .mbox comes from: a browser File reads it as a stream, the phone
 * reads it from disk in blocks. Either way it is a size and a run of chunks.
 */
export interface MboxSource {
  size: number
  chunks: () => AsyncIterable<Uint8Array>
}

/** A browser File or Blob as a source. */
export const blobSource = (blob: Blob): MboxSource => ({
  size: blob.size,
  async *chunks() {
    const reader = blob.stream().getReader()
    for (;;) {
      const { done, value } = await reader.read()
      if (done) {
        return
      }
      yield value
    }
  },
})

/** Splits an .mbox byte stream into raw messages (without their From_ line). */
export async function* splitMbox(chunks: AsyncIterable<Uint8Array>): AsyncGenerator<Uint8Array> {
  let pending: Uint8Array = new Uint8Array(0)
  let first = true
  for await (const chunk of chunks) {
    pending = concat(pending, chunk)
    let start = 0
    for (;;) {
      const at = indexOf(pending, FROM_LINE, start)
      if (at < 0) {
        break
      }
      if (!first || at > 0) {
        yield stripFromLine(pending.subarray(start, at + 1))
      }
      first = false
      start = at + 1
    }
    pending = pending.slice(start)
  }
  if (pending.length > 0) {
    yield stripFromLine(pending)
  }
}

function stripFromLine(msg: Uint8Array): Uint8Array {
  if (msg[0] !== 0x46 /* F */ || new TextDecoder().decode(msg.subarray(0, 5)) !== 'From ') {
    return msg
  }
  const eol = msg.indexOf(0x0a)
  return eol < 0 ? new Uint8Array(0) : msg.subarray(eol + 1)
}

function concat(a: Uint8Array, b: Uint8Array): Uint8Array {
  if (a.length === 0) {
    return b
  }
  const out = new Uint8Array(a.length + b.length)
  out.set(a)
  out.set(b, a.length)
  return out
}

function indexOf(haystack: Uint8Array, needle: Uint8Array, from: number) {
  const first = needle[0]
  outer: for (let i = haystack.indexOf(first ?? 0, from); i >= 0; i = haystack.indexOf(first ?? 0, i + 1)) {
    if (i + needle.length > haystack.length) {
      return -1
    }
    for (let j = 1; j < needle.length; j++) {
      if (haystack[i + j] !== needle[j]) {
        continue outer
      }
    }
    return i
  }
  return -1
}

/**
 * Takeout adds an `X-Gmail-Labels` header. Mail in these places is never a
 * job update from a company, so we skip it before paying for a full parse.
 */
const SKIP_LABELS = /\b(?:Spam|Trash|Chat|Sent|Drafts|Category Promotions|Category Social|Category Forums)\b/i

/** Reads just the header block: cheap enough to run on every message. */
export function peekHeaders(raw: Uint8Array) {
  const head = new TextDecoder().decode(raw.subarray(0, 32 * 1024))
  const end = head.search(/\r?\n\r?\n/)
  // Unfold continuation lines, then read the two headers we want.
  const block = (end < 0 ? head : head.slice(0, end)).replaceAll(/\r?\n[ \t]+/g, ' ')
  const header = (name: string) => new RegExp(`^${name}:[ \\t]*(.*)$`, 'im').exec(block)?.[1]?.trim() ?? null
  const dateText = header('Date')
  const date = dateText ? new Date(dateText) : null
  return { date: date && !Number.isNaN(date.getTime()) ? date : null, labels: header('X-Gmail-Labels') }
}

export interface MboxScan {
  /** Job-looking messages from `since` on, oldest first. */
  messages: Array<ParsedMessage>
  /** Messages read in total. */
  read: number
}

/** Reads the whole file and returns the messages worth sending to the server. */
export async function scanMbox(
  file: MboxSource,
  since: Date,
  onProgress: (p: { bytes: number; total: number; read: number; kept: number }) => void,
): Promise<MboxScan> {
  let bytes = 0
  const counted = (async function* () {
    for await (const chunk of file.chunks()) {
      bytes += chunk.length
      yield chunk
    }
  })()
  const kept: Array<ParsedMessage> = []
  let read = 0
  for await (const raw of splitMbox(counted)) {
    read++
    if (read % 200 === 0) {
      onProgress({ bytes, total: file.size, read, kept: kept.length })
    }
    const { date, labels } = peekHeaders(raw)
    if ((labels && SKIP_LABELS.test(labels)) || (date && date < since)) {
      continue
    }
    try {
      const msg = await parseMessage(raw)
      if (looksJobRelated(msg)) {
        kept.push(msg)
      }
    } catch {
      // One malformed message shouldn't stop the import.
    }
  }
  onProgress({ bytes: file.size, total: file.size, read, kept: kept.length })
  kept.sort((a, b) => (a.date?.getTime() ?? 0) - (b.date?.getTime() ?? 0))
  return { messages: kept, read }
}
