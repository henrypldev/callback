import type { ApplicationStatus, EmailIntent } from '@job-tracker/contracts/types'

/**
 * Pure state machine: given an application's current status and what an
 * email means, what should the status become? Returns null for "no change".
 *
 * Lives outside the DB layer so the email sync (later) and the manual UI
 * share the same rules, and so it is trivially unit-testable.
 */
export function nextStatusForEmail(current: ApplicationStatus, intent: EmailIntent): ApplicationStatus | null {
  // Terminal-ish states are never changed automatically. If you withdrew,
  // a late "we'd like to interview you" email shouldn't resurrect it.
  if (current === 'withdrawn') {
    return null
  }

  switch (intent) {
    case 'rejection':
      // An offer followed by a "rejection" is almost certainly a
      // misclassification (or a rescinded offer: rare, keep it manual).
      return current === 'offer' || current === 'rejected' ? null : 'rejected'
    case 'interview_invite':
      return current === 'applied' ? 'interviewing' : null
    case 'offer':
      return current === 'offer' ? null : 'offer'
    case 'application_confirmation':
    case 'other':
      return null
  }
}

/**
 * The hook for the "ask for feedback" feature: a rejection after real
 * interview effort is worth a feedback request. Threshold is a guess.
 */
export function shouldRequestFeedback(opts: {
  newStatus: ApplicationStatus
  completedInterviewRounds: number
}): boolean {
  return opts.newStatus === 'rejected' && opts.completedInterviewRounds >= 2
}
