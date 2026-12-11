import { describe, expect, it } from 'vitest'

import { UNKNOWN_ROLE, planEmail } from './emailPlan'
import type { PlanInput } from './emailPlan'
import { DEFAULT_PREFERENCES } from './policy'

const input = (
  overrides: Partial<PlanInput> & { intent?: PlanInput['classification']['intent']; confidence?: number },
): PlanInput => ({
  email: { subject: 'Your application', text: '' },
  classification: {
    intent: overrides.intent ?? 'rejection',
    confidence: overrides.confidence ?? 0.95,
    applicationId: null,
    applicationConfidence: 0,
  },
  details: { company: 'Acme', role: null, companyDomain: 'acme.com' },
  threadApplicationId: null,
  applications: [],
  aliases: [],
  threshold: 0.85,
  inbox: DEFAULT_PREFERENCES.inbox,
  ...overrides,
})

describe('planEmail', () => {
  it('ignores email that isn’t about a job search', () => {
    expect(planEmail(input({ intent: 'other' }))).toEqual({ kind: 'ignore' })
  })

  it('creates an application we didn’t know about, in the status the email implies', () => {
    expect(planEmail(input({ intent: 'rejection' }))).toMatchObject({
      kind: 'record',
      target: { kind: 'create', company: 'Acme', role: UNKNOWN_ROLE, status: 'rejected' },
      statusIntent: 'rejection',
    })
  })

  it('matches by thread first, then classifier, then company domain or name', () => {
    const apps = [{ id: 'a1', company: 'Acme Inc', companyDomain: null, status: 'applied' as const }]
    expect(planEmail(input({ threadApplicationId: 't1', applications: apps })).kind === 'record').toBe(true)
    expect(planEmail(input({ threadApplicationId: 't1', applications: apps }))).toMatchObject({
      target: { kind: 'existing', applicationId: 't1', role: null },
    })
    expect(planEmail(input({ applications: apps }))).toMatchObject({
      target: { kind: 'existing', applicationId: 'a1', role: null },
    })
    const byDomain = [{ id: 'a2', company: 'Something else', companyDomain: 'acme.com', status: 'applied' as const }]
    expect(planEmail(input({ applications: byDomain }))).toMatchObject({ target: { applicationId: 'a2' } })
  })

  it('keeps unsure job emails for review without touching any status', () => {
    expect(planEmail(input({ confidence: 0.5 }))).toMatchObject({
      kind: 'record',
      target: { kind: 'none' },
      statusIntent: null,
      interviewKind: null,
      question: null,
    })
  })

  it('still files a follow-up in a known thread, without changing status', () => {
    expect(planEmail(input({ intent: 'other', threadApplicationId: 'a1' }))).toMatchObject({
      target: { kind: 'existing', applicationId: 'a1', role: null },
      statusIntent: null,
    })
  })

  it('adds an interview round for a confident invite', () => {
    const plan = planEmail(input({ intent: 'interview_invite', email: { subject: 'Technical interview', text: '' } }))
    expect(plan).toMatchObject({ interviewKind: 'technical', target: { status: 'interviewing' } })
  })

  it('uses a company link remembered from a merge', () => {
    const apps = [{ id: 'a1', company: 'Acme', companyDomain: null, status: 'applied' as const }]
    const aliases = [{ key: 'acmerobotics', label: 'Acme Robotics', company: 'Acme' }]
    const details = { company: 'Acme Robotics', role: null, companyDomain: 'acmerobotics.com' }
    expect(planEmail(input({ details, applications: apps, aliases }))).toMatchObject({
      target: { kind: 'existing', applicationId: 'a1' },
    })
    // A recruiter writing from the domain, with no company in the subject, is named after it.
    const fromDomain = { company: 'Acmerobotics', role: null, companyDomain: 'acmerobotics.com' }
    expect(planEmail(input({ details: fromDomain, applications: apps, aliases }))).toMatchObject({
      target: { kind: 'existing', applicationId: 'a1' },
    })
  })

  it('doesn’t let a merged agency claim every company it writes about', () => {
    const apps = [{ id: 'acme', company: 'Acme', companyDomain: null, status: 'applied' as const }]
    const aliases = [{ key: 'hays', label: 'Hays', company: 'Acme' }]
    const details = { company: 'Globex', role: 'Senior Engineer', companyDomain: 'hays.com' }
    expect(planEmail(input({ details, applications: apps, aliases }))).toMatchObject({
      target: { kind: 'create', company: 'Globex' },
    })
  })

  it('creates a new application under the linked company name', () => {
    const aliases = [{ key: 'acmerobotics', label: 'Acme Robotics', company: 'Acme' }]
    const details = { company: 'Acme Robotics', role: null, companyDomain: null, status: 'applied' as const }
    expect(planEmail(input({ details, aliases }))).toMatchObject({ target: { kind: 'create', company: 'Acme' } })
  })

  it('trusts a less sure classifier pick over creating a duplicate', () => {
    const apps = [{ id: 'a1', company: 'Acme', companyDomain: null, status: 'applied' as const }]
    const details = { company: 'Talent Team', role: null, companyDomain: null, status: 'applied' as const }
    const classification = {
      intent: 'rejection' as const,
      confidence: 0.95,
      applicationId: 'a1',
      applicationConfidence: 0.6,
    }
    expect(planEmail(input({ details, applications: apps, classification }))).toMatchObject({
      target: { kind: 'existing', applicationId: 'a1' },
      statusIntent: 'rejection',
    })
    const unsure = { ...classification, applicationConfidence: 0.3 }
    expect(planEmail(input({ details, applications: apps, classification: unsure }))).toMatchObject({
      target: { kind: 'create' },
    })
  })

  describe('questions', () => {
    const linear = [{ id: 'l1', company: 'Linear', companyDomain: 'linear.app', status: 'applied' as const }]
    const linearDetails = { company: 'Linear', role: null, companyDomain: 'linear.app' }

    it('asks when an unsure email would move an application', () => {
      const plan = planEmail(
        input({
          intent: 'interview_invite',
          confidence: 0.7,
          details: linearDetails,
          applications: linear,
          email: { subject: 'Chat?', text: 'Could you share your availability for a technical interview?' },
        }),
      )
      expect(plan).toMatchObject({
        target: { kind: 'existing', applicationId: 'l1' },
        statusIntent: null,
        interviewKind: null,
        question: {
          text: "Is Linear's email an interview invite?",
          yesLabel: 'Yes',
          noLabel: 'No',
          proposal: { kind: 'status', to: 'interviewing', interviewKind: 'technical' },
        },
        evidence: { hit: 'availability' },
      })
    })

    it('doesn’t ask when the email would change nothing, or is noise', () => {
      const talking = [{ ...linear[0]!, status: 'interviewing' as const }]
      const unsure = { intent: 'interview_invite' as const, confidence: 0.7, details: linearDetails }
      expect(planEmail(input({ ...unsure, applications: talking }))).toMatchObject({ question: null })
      expect(planEmail(input({ ...unsure, confidence: 0.4, applications: linear }))).toMatchObject({
        target: { kind: 'none' },
        question: null,
      })
    })

    it('asks whether you applied when an unsure receipt names a company you never logged', () => {
      const plan = planEmail(
        input({
          intent: 'application_confirmation',
          confidence: 0.6,
          details: { company: 'Vercel', role: 'Design Engineer', companyDomain: 'vercel.com' },
        }),
      )
      expect(plan).toMatchObject({
        target: { kind: 'none' },
        statusIntent: null,
        question: {
          text: 'Did you apply to Vercel?',
          yesLabel: 'Add it',
          noLabel: 'Ignore',
          proposal: { kind: 'create', company: 'Vercel', role: 'Design Engineer', status: 'applied' },
        },
      })
      // An unsure rejection from a company you never logged isn't worth a question.
      expect(planEmail(input({ confidence: 0.6 }))).toMatchObject({ target: { kind: 'none' }, question: null })
    })

    it('asks before marking a confident offer, as the inbox rules say', () => {
      expect(planEmail(input({ intent: 'offer', details: linearDetails, applications: linear }))).toMatchObject({
        target: { kind: 'existing', applicationId: 'l1' },
        statusIntent: null,
        question: { text: "Is Linear's email an offer?", proposal: { kind: 'status', to: 'offer' } },
      })
      expect(planEmail(input({ intent: 'offer' }))).toMatchObject({
        target: { kind: 'none' },
        question: { text: 'Did Acme make you an offer?', proposal: { kind: 'create', status: 'offer' } },
      })
    })

    it('leaves the status alone when the inbox rule is off', () => {
      const inbox = { ...DEFAULT_PREFERENCES.inbox, rejections: false, interviews: false }
      expect(planEmail(input({ inbox, applications: [{ ...linear[0]!, id: 'a1', company: 'Acme' }] }))).toMatchObject({
        target: { kind: 'existing', applicationId: 'a1' },
        statusIntent: null,
        question: null,
      })
      expect(planEmail(input({ inbox }))).toMatchObject({ target: { kind: 'none' }, question: null })
      const invite = planEmail(
        input({ inbox, intent: 'interview_invite', confidence: 0.7, details: linearDetails, applications: linear }),
      )
      expect(invite).toMatchObject({ question: null })
      const noApps = { ...DEFAULT_PREFERENCES.inbox, applications: false }
      expect(planEmail(input({ inbox: noApps, intent: 'application_confirmation' }))).toMatchObject({
        target: { kind: 'none' },
      })
    })
  })
})
