import { describe, expect, it } from 'vitest'

import { EXCERPT_CONTEXT, findEvidence, intentFromPhrases } from './evidence'

describe('findEvidence', () => {
  it('quotes the phrase that means the intent, with context either side', () => {
    const text =
      'Hi Henry,\n\nThanks for your time. After careful thought we’ve decided to move forward with other candidates for the Mobile Engineer role.'
    expect(findEvidence({ subject: 'Your application', text }, 'rejection')).toEqual({
      before: 'Hi Henry, Thanks for your time. After careful thought we’ve decided to ',
      hit: 'move forward with other candidates',
      after: ' for the Mobile Engineer role.',
    })
  })

  it('trims long context at a word and marks the cut', () => {
    const filler = 'lorem ipsum dolor sit amet '.repeat(20)
    const found = findEvidence({ subject: '', text: `${filler}formal offer${filler}` }, 'offer')
    expect(found.hit).toBe('formal offer')
    expect(found.before.startsWith('…')).toBe(true)
    expect(found.after.endsWith('…')).toBe(true)
    expect(found.before.length).toBeLessThanOrEqual(EXCERPT_CONTEXT + 1)
    expect(found.after.length).toBeLessThanOrEqual(EXCERPT_CONTEXT + 1)
  })

  it('looks in the subject when the body has nothing, then falls back to the text', () => {
    expect(findEvidence({ subject: 'Application received', text: 'Hello' }, 'application_confirmation')).toMatchObject({
      hit: 'Application received',
    })
    expect(findEvidence({ subject: 'Hi', text: 'See you soon' }, 'offer')).toEqual({
      before: 'See you soon',
      hit: '',
      after: '',
    })
  })
})

describe('intentFromPhrases', () => {
  it('reads an intent from its phrases', () => {
    expect(intentFromPhrases('Unfortunately, no')).toBe('rejection')
    expect(intentFromPhrases('Please share your availability')).toBe('interview_invite')
    expect(intentFromPhrases('Lunch?')).toBeNull()
  })
})
