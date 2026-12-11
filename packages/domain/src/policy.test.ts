import { describe, expect, it } from 'vitest'

import {
  DEFAULT_PREFERENCES,
  agentVisibleNotes,
  decideAgentChange,
  decideAgentChanges,
  inboxRuleFor,
  mergeAgentNotes,
} from './policy'

const rules = DEFAULT_PREFERENCES.agents

describe('decideAgentChange', () => {
  it('lets a sure agent make allowed changes', () => {
    expect(decideAgentChange(rules, { kind: 'create' }, 0.95)).toEqual({ kind: 'apply' })
    expect(decideAgentChange(rules, { kind: 'status', to: 'rejected' }, null)).toEqual({ kind: 'apply' })
  })

  it('asks below the confidence bar', () => {
    expect(decideAgentChange(rules, { kind: 'status', to: 'rejected' }, 0.7)).toMatchObject({ kind: 'ask' })
  })

  it('asks for changes the rules turned off, like offers', () => {
    expect(decideAgentChange(rules, { kind: 'status', to: 'offer' }, 1)).toMatchObject({ kind: 'ask' })
  })

  it('refuses instead of asking when questions here are off', () => {
    const decision = decideAgentChange({ ...rules, askHere: false }, { kind: 'status', to: 'offer' }, 1)
    expect(decision).toMatchObject({ kind: 'refuse' })
  })

  it('never lets an agent withdraw', () => {
    expect(decideAgentChange(rules, { kind: 'status', to: 'withdrawn' }, 1)).toEqual({
      kind: 'refuse',
      reason: 'Only you can withdraw an application.',
    })
  })
})

describe('decideAgentChanges', () => {
  it('takes the strictest answer', () => {
    expect(decideAgentChanges(rules, [{ kind: 'create' }, { kind: 'status', to: 'offer' }], 1)).toMatchObject({
      kind: 'ask',
    })
    expect(decideAgentChanges(rules, [{ kind: 'create' }, { kind: 'status', to: 'withdrawn' }], 1)).toMatchObject({
      kind: 'refuse',
    })
    expect(decideAgentChanges(rules, [], 0)).toEqual({ kind: 'apply' })
  })
})

describe('inboxRuleFor', () => {
  it('asks before offers, applies the rest, and stays off when turned off', () => {
    const inbox = DEFAULT_PREFERENCES.inbox
    expect(inboxRuleFor(inbox, { kind: 'status', to: 'offer' })).toBe('ask')
    expect(inboxRuleFor(inbox, { kind: 'status', to: 'rejected' })).toBe('apply')
    expect(inboxRuleFor({ ...inbox, rejections: false }, { kind: 'status', to: 'rejected' })).toBe('off')
    expect(inboxRuleFor(inbox, { kind: 'status', to: 'withdrawn' })).toBe('off')
  })
})

describe('private notes', () => {
  const notes = 'Great team\n// salary floor 150k\nAsk about on-call'

  it('hides lines starting with // from agents', () => {
    expect(agentVisibleNotes(notes)).toBe('Great team\nAsk about on-call')
    expect(agentVisibleNotes('// only private')).toBeNull()
  })

  it('keeps private lines when an agent rewrites the notes', () => {
    expect(mergeAgentNotes(notes, 'Rewritten')).toBe('Rewritten\n// salary floor 150k')
    expect(mergeAgentNotes(null, null)).toBeNull()
  })
})
