import type { EmailIntent } from '@job-tracker/contracts/types'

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
