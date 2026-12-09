import { describe, expect, it } from 'vitest'

import { nextStatusForEmail, shouldRequestFeedback } from './status'

describe('nextStatusForEmail', () => {
  it('moves applied → rejected on a rejection email', () => {
    expect(nextStatusForEmail('applied', 'rejection')).toBe('rejected')
  })
  it('moves interviewing → rejected on a rejection email', () => {
    expect(nextStatusForEmail('interviewing', 'rejection')).toBe('rejected')
  })
  it('moves applied → interviewing on an invite', () => {
    expect(nextStatusForEmail('applied', 'interview_invite')).toBe('interviewing')
  })
  it('does not demote an offer on a stray rejection', () => {
    expect(nextStatusForEmail('offer', 'rejection')).toBeNull()
  })
  it('never touches withdrawn applications', () => {
    expect(nextStatusForEmail('withdrawn', 'offer')).toBeNull()
    expect(nextStatusForEmail('withdrawn', 'rejection')).toBeNull()
  })
  it('ignores confirmations and noise', () => {
    expect(nextStatusForEmail('applied', 'application_confirmation')).toBeNull()
    expect(nextStatusForEmail('interviewing', 'other')).toBeNull()
  })
})

describe('shouldRequestFeedback', () => {
  it('only fires after 2+ completed rounds and a rejection', () => {
    expect(shouldRequestFeedback({ newStatus: 'rejected', completedInterviewRounds: 2 })).toBe(true)
    expect(shouldRequestFeedback({ newStatus: 'rejected', completedInterviewRounds: 1 })).toBe(false)
    expect(shouldRequestFeedback({ newStatus: 'offer', completedInterviewRounds: 3 })).toBe(false)
  })
})
