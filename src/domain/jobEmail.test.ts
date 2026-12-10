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

  it.each([
    // Greenhouse
    [
      'Thank you for applying to Acme',
      'Hi Henry,\n\nThanks for your interest in Acme! We received your application for Senior Software Engineer, Mobile and will be in touch.',
      'Senior Software Engineer',
    ],
    // Lever / Ashby
    [
      'Thanks for applying!',
      'Thank you for your interest in the React Native Developer position at Acme.',
      'React Native Developer',
    ],
    [
      'Acme - Application received',
      'We’re reviewing your application to the Staff Engineer (Platform) role.',
      'Staff Engineer (Platform)',
    ],
    // The role only in the subject
    ['Senior iOS Engineer at Acme - Update', 'Unfortunately we won’t be moving forward.', 'Senior iOS Engineer'],
    ['Application received: Product Designer', 'Thanks!', 'Product Designer'],
    ['Interview Invitation – Mobile Engineer II', 'Please pick a time.', 'Mobile Engineer II'],
    ['Your Application For Frontend Developer', '', 'Frontend Developer'],
    // LinkedIn puts the job on its own line
    [
      'Henry, your application was sent to Acme',
      'Your application was sent to Acme\n\nReact Native Engineer\nAcme · London (Remote)',
      'React Native Engineer',
    ],
    ['Next steps', 'Position: Head of Mobile\nLocation: Remote', 'Head of Mobile'],
    ['Next steps', 'We’d love to talk about the Software engineer opening.', 'Software engineer'],
  ])('%# finds the role in %s', (subject, text, role) => {
    expect(extractJobDetails(email('no-reply@ashbyhq.com', 'Acme Hiring Team', subject, text)).role).toBe(role)
  })

  it.each([
    ['Thank you for applying to Acme', 'Best,\nJane Doe\nSenior Technical Recruiter'],
    ['Next steps', 'You’ll meet the Hiring Manager and two of our engineers.'],
    ['Update on your application', 'Thanks for applying to Acme. Unfortunately we won’t move forward.'],
  ])('%# finds no role where there is none', (subject, text) => {
    expect(extractJobDetails(email('no-reply@ashbyhq.com', 'Acme Hiring Team', subject, text)).role).toBeNull()
  })

  it('splits "Role at Company - Update" subjects', () => {
    expect(
      extractJobDetails(email('careers@orbit.dev', 'Orbit Recruiting', 'Staff Mobile Engineer at Orbit - Update')),
    ).toEqual({
      company: 'Orbit',
      role: 'Staff Mobile Engineer',
      companyDomain: 'orbit.dev',
    })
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
