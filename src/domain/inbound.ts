// Raw email, as pure functions: what a message looks like once parsed, which
// messages look like job mail, and manual forwards ("Fwd: …") whose real
// sender is buried in the body. No MIME parsing here: lib/mime.ts turns raw
// bytes into a ParsedMessage, on the server (IMAP) and in the browser (.mbox
// import).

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

// Which mail is worth classifying

/**
 * Words that show up in job-search email. The IMAP sync and the .mbox import
 * both skip messages without one of these (or an ATS sender), so newsletters
 * and receipts never cost a classifier call.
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

const KEYWORD_RE = new RegExp(
  String.raw`\b(?:${JOB_KEYWORDS.map((w) => w.replace(' ', String.raw`\s+`)).join('|')})\b`,
  'i',
)

/** True when a message mentions a job word or comes from an applicant tracking system. */
export function looksJobRelated(msg: Pick<ParsedMessage, 'fromAddress' | 'subject' | 'text'>): boolean {
  const domain = msg.fromAddress.split('@')[1]?.toLowerCase() ?? ''
  if (ATS_DOMAINS.some((d) => domain === d || domain.endsWith(`.${d}`))) {
    return true
  }
  return KEYWORD_RE.test(msg.subject) || KEYWORD_RE.test(msg.text.slice(0, 5000))
}

/** Messages per .mbox import call. Each may need a classifier call, so small batches keep requests short. */
export const IMPORT_BATCH = 15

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
