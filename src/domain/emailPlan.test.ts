import { describe, expect, it } from 'vitest'

import { UNKNOWN_ROLE, planEmail } from './emailPlan'
import type { PlanInput } from './emailPlan'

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
    const apps = [{ id: 'a1', company: 'Acme Inc', companyDomain: null }]
    expect(planEmail(input({ threadApplicationId: 't1', applications: apps })).kind === 'record').toBe(true)
    expect(planEmail(input({ threadApplicationId: 't1', applications: apps }))).toMatchObject({
      target: { kind: 'existing', applicationId: 't1', role: null },
    })
    expect(planEmail(input({ applications: apps }))).toMatchObject({
      target: { kind: 'existing', applicationId: 'a1', role: null },
    })
    const byDomain = [{ id: 'a2', company: 'Something else', companyDomain: 'acme.com' }]
    expect(planEmail(input({ applications: byDomain }))).toMatchObject({ target: { applicationId: 'a2' } })
  })

  it('keeps unsure job emails for review without touching any status', () => {
    expect(planEmail(input({ confidence: 0.5 }))).toEqual({
      kind: 'record',
      target: { kind: 'none' },
      statusIntent: null,
      interviewKind: null,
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
    const apps = [{ id: 'a1', company: 'Acme', companyDomain: null }]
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
    const apps = [{ id: 'acme', company: 'Acme', companyDomain: null }]
    const aliases = [{ key: 'hays', label: 'Hays', company: 'Acme' }]
    const details = { company: 'Globex', role: 'Senior Engineer', companyDomain: 'hays.com' }
    expect(planEmail(input({ details, applications: apps, aliases }))).toMatchObject({
      target: { kind: 'create', company: 'Globex' },
    })
  })

  it('creates a new application under the linked company name', () => {
    const aliases = [{ key: 'acmerobotics', label: 'Acme Robotics', company: 'Acme' }]
    const details = { company: 'Acme Robotics', role: null, companyDomain: null }
    expect(planEmail(input({ details, aliases }))).toMatchObject({ target: { kind: 'create', company: 'Acme' } })
  })

  it('trusts a less sure classifier pick over creating a duplicate', () => {
    const apps = [{ id: 'a1', company: 'Acme', companyDomain: null }]
    const details = { company: 'Talent Team', role: null, companyDomain: null }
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
})
