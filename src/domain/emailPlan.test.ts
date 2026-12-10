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
})
