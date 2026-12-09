// Email forwarding, as pure functions: inbound addresses, what a forwarded
// message looks like once parsed, Gmail's "please confirm this forwarding
// address" email, and manual forwards ("Fwd: …") whose real sender is buried
// in the body. No MIME parsing here: server/inbound/mime.ts turns raw bytes
// into a ParsedMessage, in the Worker and in the browser (.mbox import).

/** A parsed email, reduced to what the tracker reads. */
export interface ParsedMessage {
  /** Message-ID header without angle brackets. Null when the sender didn't set one. */
  messageId: string | null
  inReplyTo: string | null
  /** References header: ids of earlier messages in the thread, oldest first. */
  references: Array<string>
  fromAddress: string
  fromName: string | null
  subject: string
  /** Date header. Null when missing or unparseable. */
  date: Date | null
  /** Plain-text body (or HTML stripped to text). */
  text: string
}

// Addresses

/**
 * Inbound address tokens: 12 characters from a 32-letter alphabet, so 60
 * random bits. The token is the only thing standing between a stranger and
 * your tracker (anyone who knows the address can email it), so it must be
 * unguessable, the same way an unlisted link is.
 */
const TOKEN_ALPHABET = 'abcdefghijkmnpqrstuvwxyz23456789' // no l, o, 0, 1: easy to read aloud
export const TOKEN_LENGTH = 12

export function newInboxToken(bytes: Uint8Array = crypto.getRandomValues(new Uint8Array(TOKEN_LENGTH))): string {
  // 256 is a multiple of 32, so `% 32` doesn't bias any letter.
  return Array.from(bytes, (b) => TOKEN_ALPHABET[b % TOKEN_ALPHABET.length]).join('')
}

export const inboxAddress = (token: string, domain: string) => `${token}@${domain}`

/**
 * The token from an envelope recipient, or null when it isn't one of ours.
 * Ignores case and "+tags" (token+gmail@… still reaches the token).
 */
const TOKEN_RE = new RegExp(`^[${TOKEN_ALPHABET}]{${TOKEN_LENGTH}}$`)

export function inboxTokenFrom(recipient: string, domain: string): string | null {
  const at = recipient.lastIndexOf('@')
  if (at < 0 || recipient.slice(at + 1).toLowerCase() !== domain.toLowerCase()) {
    return null
  }
  const local = (recipient.slice(0, at).toLowerCase().split('+')[0] ?? '').trim()
  return TOKEN_RE.test(local) ? local : null
}

// What to forward

/**
 * Words that show up in job-search email. Used twice, so the two stay in
 * step: the Gmail filter we suggest (only matching mail gets forwarded), and
 * the .mbox import's first pass (only matching messages get sent to the
 * server).
 */
export const JOB_KEYWORDS = [
  'application',
  'applying',
  'applied',
  'interview',
  'candidate',
  'candidacy',
  'recruiter',
  'recruiting',
  'position',
  'offer',
  'unfortunately',
  'next steps',
  'hiring',
  'role',
] as const

/** Sender domains of applicant tracking systems. Their mail is about jobs whatever the wording. */
export const ATS_DOMAINS = [
  'greenhouse.io',
  'greenhouse-mail.io',
  'lever.co',
  'ashbyhq.com',
  'myworkday.com',
  'smartrecruiters.com',
  'workablemail.com',
  'icims.com',
  'jobvite.com',
  'bamboohr.com',
  'teamtailor.com',
  'recruitee.com',
  'breezy.hr',
  'rippling.com',
] as const

/**
 * Gmail search for the "Has the words" box of a filter. Gmail search is
 * case-insensitive; quoted phrases match as phrases; OR must be upper case.
 */
export function gmailFilterQuery(): string {
  const words = JOB_KEYWORDS.map((w) => (w.includes(' ') ? `"${w}"` : w)).join(' OR ')
  const senders = ATS_DOMAINS.map((d) => `from:${d}`).join(' OR ')
  return `{${words} OR ${senders}} -category:promotions -category:social`
}

const xmlAttr = (v: string) =>
  v
    .replaceAll('&', '&amp;')
    .replaceAll("'", '&apos;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')

const xmlProp = (name: string, value: string) => `    <apps:property name='${name}' value='${xmlAttr(value)}'/>`

/**
 * The same filter as a Gmail filter-export file. Gmail Settings → Filters →
 * Import filters reads this format, so setting up the filter (search words
 * *and* "forward to <address>") is a download and two clicks instead of
 * copying text between tabs. Gmail only accepts a forwardTo address that's
 * already confirmed, which is why this comes after adding the address.
 */
export function gmailFilterXml(address: string): string {
  return [
    "<?xml version='1.0' encoding='UTF-8'?>",
    "<feed xmlns='http://www.w3.org/2005/Atom' xmlns:apps='http://schemas.google.com/apps/2006'>",
    '  <title>Mail Filters</title>',
    '  <entry>',
    "    <category term='filter'></category>",
    '    <title>Mail Filter</title>',
    '    <content></content>',
    xmlProp('hasTheWord', gmailFilterQuery()),
    xmlProp('forwardTo', address),
    xmlProp('sizeOperator', 's_sl'),
    xmlProp('sizeUnit', 's_smb'),
    '  </entry>',
    '</feed>',
    '',
  ].join('\n')
}

const KEYWORD_RE = new RegExp(
  String.raw`\b(?:${JOB_KEYWORDS.map((w) => w.replace(' ', String.raw`\s+`)).join('|')})\b`,
  'i',
)

/** Same test as the Gmail filter, applied to a parsed message. */
export function looksJobRelated(msg: Pick<ParsedMessage, 'fromAddress' | 'subject' | 'text'>): boolean {
  const domain = msg.fromAddress.split('@')[1]?.toLowerCase() ?? ''
  if (ATS_DOMAINS.some((d) => domain === d || domain.endsWith(`.${d}`))) {
    return true
  }
  return KEYWORD_RE.test(msg.subject) || KEYWORD_RE.test(msg.text.slice(0, 5000))
}

/**
 * Messages per .mbox import call. Each may need a classifier call, and a
 * Worker gets 50 outbound requests per invocation on the free plan.
 */
export const IMPORT_BATCH = 15

// Gmail's forwarding confirmation

export interface ForwardingConfirmation {
  /** The numeric code Gmail asks for in Settings → Forwarding. */
  code: string | null
  /** Opening this link confirms too. */
  url: string | null
  /** The Gmail address that wants to forward to us. */
  requestedBy: string | null
}

/**
 * When you add a forwarding address, Gmail emails it a code and a link,
 * from forwarding-noreply@google.com, with a subject like
 * "(#123456789) Gmail Forwarding Confirmation - Receive Mail from you@gmail.com".
 * The person has to see that code, so we catch the email and show it in
 * onboarding instead of running it through the classifier.
 */
export function gmailForwardingConfirmation(msg: ParsedMessage): ForwardingConfirmation | null {
  if (msg.fromAddress.toLowerCase() !== 'forwarding-noreply@google.com') {
    return null
  }
  const code = /\(#(\d{5,})\)/.exec(msg.subject)?.[1] ?? /confirmation code:\s*(\d{5,})/i.exec(msg.text)?.[1] ?? null
  const url = /https:\/\/mail(?:-settings)?\.google\.com\/mail\/[^\s<>"')\]]+/.exec(msg.text)?.[0] ?? null
  const requestedBy =
    /receive mail from\s+(\S+@\S+?)[\s.]*$/i.exec(msg.subject)?.[1] ??
    /(\S+@\S+)\s+has requested to automatically forward/i.exec(msg.text)?.[1] ??
    null
  return code || url ? { code, url, requestedBy } : null
}

// Manual forwards

/**
 * A forward done by hand ("Fwd: …") comes from the person themselves, with
 * the original email quoted in the body under a header block like
 *
 *   ---------- Forwarded message ---------
 *   From: Acme Recruiting <jobs@acme.com>
 *   Date: Mon, Sep 1, 2026 at 10:00 AM
 *   Subject: Your application to Acme
 *   To: <you@gmail.com>
 *
 * (Gmail), or "From: … Sent: … To: … Subject: …" (Outlook), or
 * "Begin forwarded message:" (Apple Mail). Returns the original sender,
 * subject, date and body, or null if there's no such block.
 */
export function unwrapManualForward(msg: ParsedMessage): ParsedMessage | null {
  const lines = msg.text.replaceAll('\r\n', '\n').split('\n')
  const start = lines.findIndex(
    (l, i) =>
      /^-{2,}\s*(?:Forwarded message|Original Message)\s*-{2,}$/i.test(l.trim()) ||
      /^Begin forwarded message:?$/i.test(l.trim()) ||
      // Outlook has no marker line, just "From:" then "Sent:" right after.
      (/^\*?From:\*?\s/i.test(l.trim()) && /^\*?Sent:\*?\s/i.test(lines[i + 1]?.trim() ?? '')),
  )
  if (start < 0) {
    return null
  }
  const headers = new Map<string, string>()
  let i = /^\*?From:/i.test(lines[start]?.trim() ?? '') ? start : start + 1
  for (; i < lines.length; i++) {
    const line = (lines[i] ?? '').trim().replaceAll('*', '')
    if (line === '') {
      if (headers.size > 0) {
        break // blank line after the header block: the body starts
      }
      continue
    }
    const m = /^([A-Za-z-]+):\s*(.*)$/.exec(line)
    if (!m?.[1]) {
      break
    }
    headers.set(m[1].toLowerCase(), m[2] ?? '')
  }
  const from = parseAddress(headers.get('from') ?? '')
  if (!from) {
    return null
  }
  const dateText = headers.get('date') ?? headers.get('sent')
  return {
    // The original Message-ID isn't in the quote. Keep the forward's own, so
    // forwarding the same email twice is still recognised as one email.
    messageId: msg.messageId,
    inReplyTo: null,
    references: [],
    fromAddress: from.address,
    fromName: from.name,
    subject: headers.get('subject') ?? msg.subject.replace(/^(?:fwd?|fw):\s*/i, ''),
    date: (dateText && parseLooseDate(dateText)) || msg.date,
    text: lines
      .slice(i + 1)
      .join('\n')
      .trim(),
  }
}

/** "Acme Recruiting <jobs@acme.com>", "<jobs@acme.com>", "jobs@acme.com", "Acme [mailto:jobs@acme.com]". */
export function parseAddress(value: string): { address: string; name: string | null } | null {
  const address = /[\w.+'-]+@[\w-]+(?:\.[\w-]+)+/.exec(value)?.[0]
  if (!address) {
    return null
  }
  const name = value
    .replaceAll(/<[^>]*>|\[mailto:[^\]]*\]/g, '')
    .replace(address, '')
    .replaceAll('"', '')
    .trim()
  return { address: address.toLowerCase(), name: name || null }
}

/** Gmail writes "Mon, Sep 1, 2026 at 10:00 AM"; Date can't read the " at ". */
function parseLooseDate(text: string): Date | null {
  const d = new Date(text.replace(/\s+at\s+/i, ' ').replace(/\s*\([^)]*\)\s*$/, ''))
  return Number.isNaN(d.getTime()) ? null : d
}

/**
 * Thread id for an inbound message: the first id in References (the thread's
 * root), else In-Reply-To, else its own id. Replies in one conversation then
 * share an id, which is what Store.findThreadApplication keys on.
 */
export const threadIdOf = (msg: Pick<ParsedMessage, 'messageId' | 'inReplyTo' | 'references'>) =>
  msg.references[0] ?? msg.inReplyTo ?? msg.messageId
