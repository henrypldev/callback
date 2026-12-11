import type { EmailIntent } from '@job-tracker/contracts/types'

// The phrases that give an email's meaning away. The heuristic classifier
// decides an intent from them, and the evidence finder quotes the one that
// matched, so "why did this change?" shows the words that mattered.

export const INTENT_PATTERNS: ReadonlyArray<{
  intent: Exclude<EmailIntent, 'other'>
  patterns: ReadonlyArray<RegExp>
}> = [
  {
    intent: 'rejection',
    patterns: [
      /move forward with other candidates/i,
      /unfortunately/i,
      /not (?:to )?(?:move|moving) forward/i,
      /decided to (?:pursue|proceed with) other candidates/i,
      /no longer (?:being )?considered/i,
      /position has been filled/i,
    ],
  },
  { intent: 'offer', patterns: [/pleased to (?:extend|offer)/i, /offer letter/i, /formal offer/i] },
  {
    intent: 'interview_invite',
    patterns: [
      /schedule (?:a|an|your) (?:call|interview|chat)/i,
      /next (?:step|round)/i,
      /availability/i,
      /calendly\.com|goodtime\.io/i,
    ],
  },
  {
    intent: 'application_confirmation',
    patterns: [/thank you for (?:your )?appl/i, /application (?:has been )?received/i],
  },
]

/** The first intent whose phrases appear in the text, or null. */
export function intentFromPhrases(text: string): Exclude<EmailIntent, 'other'> | null {
  return INTENT_PATTERNS.find((r) => r.patterns.some((p) => p.test(text)))?.intent ?? null
}

/** A quote split so a client can highlight `hit`. */
export interface Excerpt {
  before: string
  hit: string
  after: string
}

/** Characters of context kept on each side of the phrase. */
export const EXCERPT_CONTEXT = 120

const squash = (text: string) => text.replaceAll(/\s+/g, ' ').trim()

/** Cuts `text` to about `max` characters at a word boundary, from the start or the end, marking the cut with "…". */
function clip(text: string, max: number, keep: 'start' | 'end'): string {
  if (text.length <= max) {
    return text
  }
  if (keep === 'end') {
    const tail = text.slice(-max)
    const space = tail.indexOf(' ')
    return `…${space > 0 && space < max / 3 ? tail.slice(space + 1) : tail}`
  }
  const head = text.slice(0, max)
  const space = head.lastIndexOf(' ')
  return `${space > (max * 2) / 3 ? head.slice(0, space) : head}…`
}

/**
 * The phrase in an email that supports `intent`, with up to
 * EXCERPT_CONTEXT characters either side. Looks in the body, then the
 * subject. Without a match it falls back to the start of the body (or the
 * subject) with no highlight.
 */
export function findEvidence(email: { subject: string; text: string }, intent: EmailIntent): Excerpt {
  const patterns = INTENT_PATTERNS.find((r) => r.intent === intent)?.patterns ?? []
  for (const source of [squash(email.text), squash(email.subject)]) {
    for (const pattern of patterns) {
      const match = pattern.exec(source)
      if (match) {
        const start = match.index
        const end = start + match[0].length
        return {
          before: clip(source.slice(0, start), EXCERPT_CONTEXT, 'end'),
          hit: match[0],
          after: clip(source.slice(end), EXCERPT_CONTEXT, 'start'),
        }
      }
    }
  }
  const fallback = squash(email.text) || squash(email.subject)
  return { before: clip(fallback, EXCERPT_CONTEXT * 2, 'start'), hit: '', after: '' }
}
