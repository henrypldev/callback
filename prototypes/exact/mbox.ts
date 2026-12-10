import PostalMime from 'postal-mime';

// Reading a Google Takeout .mbox on the phone, the way the web app does in the
// browser (apps/web/src/lib/mbox.ts): split the file into messages a chunk at
// a time, skip what can't be job mail, parse the rest, and keep the ones that
// look job-related. The word lists below are copied from
// packages/domain/src/inbound.ts, which this app can't import.

export type Imported = {
  messageId: string | null;
  inReplyTo: string | null;
  references: string[];
  fromAddress: string;
  fromName: string | null;
  subject: string;
  date: string | null;
  text: string;
};

const JOB_KEYWORDS = ['application', 'applying', 'applied', 'interview', 'candidate', 'candidacy', 'recruiter', 'recruiting', 'position', 'offer', 'unfortunately', 'next steps', 'hiring', 'role'];
const ATS_DOMAINS = ['greenhouse.io', 'greenhouse-mail.io', 'lever.co', 'ashbyhq.com', 'myworkday.com', 'smartrecruiters.com', 'workablemail.com', 'icims.com', 'jobvite.com', 'bamboohr.com', 'teamtailor.com', 'recruitee.com', 'breezy.hr', 'rippling.com'];
const KEYWORD_RE = new RegExp(`\\b(?:${JOB_KEYWORDS.map((w) => w.replace(' ', '\\s+')).join('|')})\\b`, 'i');
const SKIP_LABELS = /\b(?:Spam|Trash|Chat|Sent|Drafts|Category Promotions|Category Social|Category Forums)\b/i;
const MAX_TEXT = 8000;

const looksJobRelated = (m: { fromAddress: string; subject: string; text: string }) => {
  const domain = m.fromAddress.split('@')[1]?.toLowerCase() ?? '';
  if (ATS_DOMAINS.some((d) => domain === d || domain.endsWith(`.${d}`))) return true;
  return KEYWORD_RE.test(m.subject) || KEYWORD_RE.test(m.text.slice(0, 5000));
};

const FROM_LINE = new TextEncoder().encode('\nFrom ');
const CHUNK = 1 << 20;

function indexOf(hay: Uint8Array, needle: Uint8Array, from: number): number {
  outer: for (let i = hay.indexOf(needle[0] ?? 0, from); i >= 0; i = hay.indexOf(needle[0] ?? 0, i + 1)) {
    if (i + needle.length > hay.length) return -1;
    for (let j = 1; j < needle.length; j++) if (hay[i + j] !== needle[j]) continue outer;
    return i;
  }
  return -1;
}

const concat = (a: Uint8Array, b: Uint8Array) => {
  if (a.length === 0) return b;
  const out = new Uint8Array(a.length + b.length);
  out.set(a);
  out.set(b, a.length);
  return out;
};

function stripFromLine(msg: Uint8Array): Uint8Array {
  if (msg[0] !== 0x46 || new TextDecoder().decode(msg.subarray(0, 5)) !== 'From ') return msg;
  const eol = msg.indexOf(0x0a);
  return eol < 0 ? new Uint8Array(0) : msg.subarray(eol + 1);
}

/** Splits the file into raw messages (without their From_ line), reading `read(position, length)` a chunk at a time. */
export async function* splitMbox(size: number, read: (position: number, length: number) => Promise<Uint8Array>): AsyncGenerator<Uint8Array> {
  let pending: Uint8Array = new Uint8Array(0);
  let first = true;
  for (let position = 0; ; position += CHUNK) {
    const done = position >= size;
    if (!done) pending = concat(pending, await read(position, Math.min(CHUNK, size - position)));
    let start = 0;
    for (;;) {
      const at = indexOf(pending, FROM_LINE, start);
      if (at < 0) break;
      if (!first || at > 0) yield stripFromLine(pending.subarray(start, at + 1));
      first = false;
      start = at + 1;
    }
    pending = pending.slice(start);
    if (done) {
      if (pending.length > 0) yield stripFromLine(pending);
      return;
    }
  }
}

/** The Date and X-Gmail-Labels headers: cheap enough to read on every message. */
function peekHeaders(raw: Uint8Array) {
  const head = new TextDecoder().decode(raw.subarray(0, 32 * 1024));
  const end = head.search(/\r?\n\r?\n/);
  const block = (end < 0 ? head : head.slice(0, end)).replaceAll(/\r?\n[ \t]+/g, ' ');
  const header = (name: string) => new RegExp(`^${name}:[ \\t]*(.*)$`, 'im').exec(block)?.[1]?.trim() ?? null;
  const dateText = header('Date');
  const ms = dateText ? Date.parse(dateText) : NaN;
  return { ms: Number.isNaN(ms) ? null : ms, labels: header('X-Gmail-Labels') };
}

const unbracket = (id: string) => id.trim().replaceAll(/^<|>$/g, '');

async function parse(raw: Uint8Array): Promise<Imported & { ms: number }> {
  const email = await PostalMime.parse(raw, { attachmentEncoding: 'arraybuffer' });
  const ms = email.date ? Date.parse(email.date) : NaN;
  const plain = email.text?.trim() ?? '';
  const fromHtml = email.html ? email.html.replaceAll(/<(script|style|head)[^>]*>[\s\S]*?<\/\1>/gi, ' ').replaceAll(/<br\s*\/?>|<\/(?:p|div|tr|td|li|h\d|table)>/gi, '\n').replaceAll(/<[^>]+>/g, ' ').replaceAll(/[ \t]+/g, ' ').trim() : '';
  const body = plain.length >= 200 || plain.length * 2 >= fromHtml.length ? plain || fromHtml : fromHtml;
  return {
    messageId: email.messageId ? unbracket(email.messageId) : null,
    inReplyTo: email.inReplyTo ? unbracket(email.inReplyTo) : null,
    references: (email.references ?? '').split(/\s+/).filter(Boolean).map(unbracket),
    fromAddress: (email.from?.address ?? '').toLowerCase(),
    fromName: email.from?.name || null,
    subject: email.subject ?? '',
    date: Number.isNaN(ms) ? null : new Date(ms).toISOString(),
    text: body.slice(0, MAX_TEXT),
    ms: Number.isNaN(ms) ? 0 : ms,
  };
}

/** The job-looking messages from `since` (epoch ms) on, oldest first, and how many messages the file held. */
export async function scanMbox(size: number, read: (position: number, length: number) => Promise<Uint8Array>, since: number): Promise<{ messages: Imported[]; read: number }> {
  const kept: Array<Imported & { ms: number }> = [];
  let count = 0;
  for await (const raw of splitMbox(size, read)) {
    count++;
    const { ms, labels } = peekHeaders(raw);
    if ((labels && SKIP_LABELS.test(labels)) || (ms !== null && ms < since)) continue;
    try {
      const msg = await parse(raw);
      if (looksJobRelated(msg)) kept.push(msg);
    } catch {
      // One malformed message shouldn't stop the import.
    }
  }
  kept.sort((a, b) => a.ms - b.ms);
  return { messages: kept.map(({ ms: _ms, ...m }) => m), read: count };
}
