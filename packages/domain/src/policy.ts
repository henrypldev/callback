import type { AgentRules, InboxRules, Preferences } from '@job-tracker/contracts/models'
import type { ApplicationStatus } from '@job-tracker/contracts/types'

// What the inbox and agents may change on their own, and what becomes a
// question for you instead. Pure, so the rules read in one place and every
// way in (MCP tools, the email pipeline) asks the same function.

export const DEFAULT_PREFERENCES: Preferences = {
  agents: {
    minConfidence: 0.9,
    logApplications: true,
    markRejections: true,
    addInterviews: true,
    markOffers: false,
    askInChat: true,
    askHere: true,
  },
  inbox: { applications: true, interviews: true, rejections: true, offers: true },
  builtinAgent: { enabled: true, prepNotes: true, feedbackRequests: true, followUps: false },
}

/** The changes a rule can cover. Anything else (details, notes, contacts, follow-ups) an agent may always do. */
export type GuardedChange = { kind: 'create' } | { kind: 'status'; to: ApplicationStatus } | { kind: 'interview' }

/**
 * - `apply`: go ahead.
 * - `ask`: turn it into a question under Needs you.
 * - `refuse`: not allowed, and no question either (asking here is off, or
 *   only you can do it). The agent is told why and can ask in its chat.
 */
export type Decision = { kind: 'apply' } | { kind: 'ask'; reason: string } | { kind: 'refuse'; reason: string }

function agentRuleFor(rules: AgentRules, change: GuardedChange): boolean | 'never' {
  switch (change.kind) {
    case 'create':
      return rules.logApplications
    case 'interview':
      return rules.addInterviews
    case 'status':
      switch (change.to) {
        case 'withdrawn':
          return 'never'
        case 'rejected':
          return rules.markRejections
        case 'offer':
          return rules.markOffers
        case 'interviewing':
          return rules.addInterviews
        case 'applied':
          return rules.logApplications
      }
  }
}

/**
 * An agent's change. `confidence` is how sure the agent said it was; an
 * agent that didn't say is taken at its word (1), because the rule is about
 * guesses the agent admits to.
 */
export function decideAgentChange(rules: AgentRules, change: GuardedChange, confidence: number | null): Decision {
  const rule = agentRuleFor(rules, change)
  if (rule === 'never') {
    return { kind: 'refuse', reason: 'Only you can withdraw an application.' }
  }
  const ask = (reason: string): Decision =>
    rules.askHere ? { kind: 'ask', reason } : { kind: 'refuse', reason: `${reason} Ask in your chat instead.` }
  if (!rule) {
    return ask('Agents are set to ask before making this change.')
  }
  if ((confidence ?? 1) < rules.minConfidence) {
    return ask(`Below the ${Math.round(rules.minConfidence * 100)}% confidence agents may act on.`)
  }
  return { kind: 'apply' }
}

/** What the inbox may do with a confident email: track it, ask first (offers), or leave the status alone. */
export function inboxRuleFor(rules: InboxRules, change: GuardedChange): 'apply' | 'ask' | 'off' {
  switch (change.kind) {
    case 'create':
      return rules.applications ? 'apply' : 'off'
    case 'interview':
      return rules.interviews ? 'apply' : 'off'
    case 'status':
      switch (change.to) {
        case 'offer':
          return rules.offers ? 'ask' : 'off'
        case 'rejected':
          return rules.rejections ? 'apply' : 'off'
        case 'interviewing':
          return rules.interviews ? 'apply' : 'off'
        case 'applied':
          return rules.applications ? 'apply' : 'off'
        case 'withdrawn':
          return 'off'
      }
  }
}

/** Lines of your notes an agent may see: everything but lines starting with `//`. */
export function agentVisibleNotes(notes: string | null): string | null {
  if (notes === null) {
    return null
  }
  const visible = notes
    .split('\n')
    .filter((line) => !line.trimStart().startsWith('//'))
    .join('\n')
    .trim()
  return visible === '' ? null : visible
}

/** Notes an agent wrote, with your private lines kept at the end, so an agent can't erase what it can't see. */
export function mergeAgentNotes(current: string | null, fromAgent: string | null): string | null {
  const privateLines = (current ?? '').split('\n').filter((line) => line.trimStart().startsWith('//'))
  const merged = [fromAgent?.trim() ?? '', ...privateLines].filter((part) => part !== '').join('\n')
  return merged === '' ? null : merged
}

const STRICTNESS: Record<Decision['kind'], number> = { apply: 0, ask: 1, refuse: 2 }

/** One call that makes several guarded changes (a new application at "offer") gets the strictest answer. */
export function decideAgentChanges(
  rules: AgentRules,
  changes: ReadonlyArray<GuardedChange>,
  confidence: number | null,
): Decision {
  return changes
    .map((change) => decideAgentChange(rules, change, confidence))
    .reduce<Decision>((worst, d) => (STRICTNESS[d.kind] > STRICTNESS[worst.kind] ? d : worst), { kind: 'apply' })
}
