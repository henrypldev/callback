import { describe, expect, it } from 'vitest'

import { companyKey, extractJobDetails, guessInterviewKind, registrableDomain } from './jobEmail'

const email = (fromAddress: string, fromName: string | null, subject: string, text = '') => ({
  fromAddress,
  fromName,
  subject,
  text,
})

describe('extractJobDetails', () => {
  it.each([
    [email('no-reply@ashbyhq.com', 'Acme Hiring Team', 'Thank you for applying to Acme!'), 'Acme', null, null],
    [
      email('no-reply@us.greenhouse-mail.io', 'Stripe', 'Your application for Senior Mobile Engineer at Stripe'),
      'Stripe',
      'Senior Mobile Engineer',
      null,
    ],
    [email('jobs-noreply@linkedin.com', 'LinkedIn', 'Henry, your application was sent to Figma'), 'Figma', null, null],
    [email('talent@mail.notion.so', 'Notion Recruiting', 'Notion | Application received'), 'Notion', null, 'notion.so'],
    [email('careers@monzo.co.uk', null, 'Next steps'), 'Monzo', null, 'monzo.co.uk'],
    [
      email(
        'no-reply@hire.lever.co',
        'Talent at Linear',
        'Update on your application',
        'Thanks for applying for the React Native Engineer role.',
      ),
      'Linear',
      'React Native Engineer',
      null,
    ],
  ])('%# reads company, role and domain', (input, company, role, companyDomain) => {
    expect(extractJobDetails(input)).toEqual({ company, role, companyDomain })
  })

  it('doesn’t mistake a person for a company', () => {
    expect(extractJobDetails(email('jane@gmail.com', 'Jane Doe', 'Coffee?')).company).toBeNull()
  })
})

describe('helpers', () => {
  it('finds the registrable domain', () => {
    expect(registrableDomain('mail.careers.acme.com')).toBe('acme.com')
    expect(registrableDomain('jobs.acme.co.uk')).toBe('acme.co.uk')
  })
  it('normalises company names for matching', () => {
    expect(companyKey('Acme, Inc.')).toBe(companyKey('ACME'))
  })
  it('guesses the interview round type', () => {
    expect(guessInterviewKind('Next steps', 'Let’s set up a 30 min recruiter call')).toBe('recruiter_screen')
    expect(guessInterviewKind('Your take-home assignment', '')).toBe('take_home')
    expect(guessInterviewKind('Invitation: virtual onsite', '')).toBe('onsite')
    expect(guessInterviewKind('Chat?', 'Are you free next week?')).toBe('other')
  })
})
