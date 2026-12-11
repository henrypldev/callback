import type { QuestionProposal } from '@job-tracker/contracts/models'
import { INTERVIEW_KIND_LABELS } from '@job-tracker/contracts/types'
import type { ApplicationStatus, EmailIntent } from '@job-tracker/contracts/types'

// The words of a "Needs you" question the inbox asks. Pure, so the wording
// is tested once and every client shows the same sentence.

export interface QuestionWording {
  text: string
  yesLabel: string
  noLabel: string
}

/** "Linear's", "Atlassian's", "Plaids'". */
export function possessive(name: string): string {
  return /s$/i.test(name) ? `${name}'` : `${name}'s`
}

const WHAT_IT_IS: Record<Exclude<EmailIntent, 'other'>, string> = {
  application_confirmation: 'an application receipt',
  interview_invite: 'an interview invite',
  rejection: 'a rejection',
  offer: 'an offer',
}

/**
 * The inbox wasn't sure enough to act on an email (or the rules say to ask).
 * `status`: should this application move? `create`: is this a job you applied to?
 */
export function inboxQuestion(question: {
  kind: 'status' | 'create'
  company: string
  intent: Exclude<EmailIntent, 'other'>
}): QuestionWording {
  if (question.kind === 'status') {
    return {
      text: `Is ${possessive(question.company)} email ${WHAT_IT_IS[question.intent]}?`,
      yesLabel: 'Yes',
      noLabel: 'No',
    }
  }
  switch (question.intent) {
    case 'application_confirmation':
      return { text: `Did you apply to ${question.company}?`, yesLabel: 'Add it', noLabel: 'Ignore' }
    case 'offer':
      return { text: `Did ${question.company} make you an offer?`, yesLabel: 'Add it', noLabel: 'Ignore' }
    case 'interview_invite':
      return { text: `Are you interviewing with ${question.company}?`, yesLabel: 'Add it', noLabel: 'Ignore' }
    case 'rejection':
      return { text: `Did ${question.company} turn you down?`, yesLabel: 'Add it', noLabel: 'Ignore' }
  }
}

const ASK_ABOUT_STATUS: Record<ApplicationStatus, (company: string) => string> = {
  applied: (company) => `Did you apply to ${company}?`,
  interviewing: (company) => `Are you interviewing with ${company}?`,
  offer: (company) => `Did ${company} make you an offer?`,
  rejected: (company) => `Did ${company} turn you down?`,
  withdrawn: (company) => `Did you withdraw from ${company}?`,
}

/**
 * An agent's change that the rules turned into a question. `current` is the
 * application's status now: a new round for an application already at that
 * status asks about the round, not the status.
 */
export function agentQuestion(
  proposal: Exclude<QuestionProposal, { kind: 'none' }>,
  company: string,
  current: ApplicationStatus | null,
): QuestionWording {
  if (proposal.kind === 'create') {
    return { text: ASK_ABOUT_STATUS[proposal.status](company), yesLabel: 'Add it', noLabel: 'Ignore' }
  }
  if (proposal.interviewKind && proposal.to === current) {
    const round = INTERVIEW_KIND_LABELS[proposal.interviewKind].toLowerCase()
    const article = /^[aeiou]/.test(round) ? 'an' : 'a'
    return { text: `Add ${article} ${round} round at ${company}?`, yesLabel: 'Add it', noLabel: 'No' }
  }
  return { text: ASK_ABOUT_STATUS[proposal.to](company), yesLabel: 'Yes', noLabel: 'No' }
}
