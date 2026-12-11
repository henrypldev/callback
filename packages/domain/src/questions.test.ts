import { describe, expect, it } from 'vitest'

import { agentQuestion, inboxQuestion, possessive } from './questions'

describe('inboxQuestion', () => {
  it('asks about a status change in plain words', () => {
    expect(inboxQuestion({ kind: 'status', company: 'Linear', intent: 'interview_invite' })).toEqual({
      text: "Is Linear's email an interview invite?",
      yesLabel: 'Yes',
      noLabel: 'No',
    })
    expect(inboxQuestion({ kind: 'status', company: 'Stripe', intent: 'rejection' }).text).toBe(
      "Is Stripe's email a rejection?",
    )
  })

  it('asks whether to add an application', () => {
    expect(inboxQuestion({ kind: 'create', company: 'Vercel', intent: 'application_confirmation' })).toEqual({
      text: 'Did you apply to Vercel?',
      yesLabel: 'Add it',
      noLabel: 'Ignore',
    })
  })

  it('writes the possessive of names ending in s', () => {
    expect(possessive('Plaids')).toBe("Plaids'")
    expect(possessive('Figma')).toBe("Figma's")
  })
})

describe('agentQuestion', () => {
  it('asks about the status an agent wanted to set', () => {
    expect(agentQuestion({ kind: 'status', to: 'rejected', interviewKind: null }, 'Stripe', 'applied')).toEqual({
      text: 'Did Stripe turn you down?',
      yesLabel: 'Yes',
      noLabel: 'No',
    })
    expect(
      agentQuestion(
        { kind: 'create', company: 'Vercel', role: 'x', companyDomain: null, status: 'applied' },
        'Vercel',
        null,
      ),
    ).toMatchObject({ text: 'Did you apply to Vercel?', yesLabel: 'Add it' })
  })

  it('asks about the round when the status wouldn’t change', () => {
    expect(
      agentQuestion({ kind: 'status', to: 'interviewing', interviewKind: 'onsite' }, 'Shopify', 'interviewing').text,
    ).toBe('Add an onsite round at Shopify?')
  })
})
