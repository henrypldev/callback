// @vitest-environment jsdom

import type { Interview } from '@job-tracker/contracts/models'
import { render, screen } from '@testing-library/react'
import { createAgent } from '@ui-sdk/react/agent'
import { expect, test, vi } from 'vitest'

import { Interviews } from './Interviews'
import type { NewRound } from './Interviews'

const agent = createAgent()

const round = (over: Partial<Interview>): Interview => ({
  id: 'r1',
  applicationId: 'a1',
  round: 1,
  kind: 'recruiter_screen',
  outcome: 'scheduled',
  scheduledAt: null,
  notes: null,
  sourceEmailId: null,
  createdAt: new Date(),
  updatedAt: new Date(),
  ...over,
})

function setup(interviews: Array<Interview>) {
  const handlers = {
    onAdd: vi.fn<(r: NewRound) => Promise<void>>(async () => {}),
    onOutcome: vi.fn<(i: Interview, o: Interview['outcome']) => Promise<void>>(async () => {}),
    onRemove: vi.fn<(i: Interview) => Promise<void>>(async () => {}),
  }
  render(<Interviews interviews={interviews} {...handlers} />)
  return handlers
}

test('an agent can change a round’s outcome and remove a round', async () => {
  const first = round({})
  const second = round({ id: 'r2', round: 2, kind: 'technical' })
  const { onOutcome, onRemove } = setup([first, second])

  const labels = agent
    .snapshot()
    .filter((entry) => !entry.offPage)
    .map((entry) => entry.label)
  for (const label of ['Outcome of round 1', 'Outcome of round 2', 'Remove round 1', 'Remove round 2', 'Add round']) {
    expect(labels, `${label} is missing from the snapshot`).toContain(label)
  }

  const result = await agent.act({
    steps: [
      { ref: 'Outcome of round 2', action: 'setValue', args: ['Completed'] },
      { ref: 'Remove round 1', action: 'press' },
    ],
  })
  expect(result.ok, result.error?.message).toBe(true)
  await vi.waitFor(() => expect(onRemove).toHaveBeenCalledWith(first))
  expect(onOutcome).toHaveBeenCalledWith(second, 'completed')
})

test('adding a round sends its kind, time and notes, then closes the dialog', async () => {
  const { onAdd } = setup([])
  expect(screen.getByText(/No rounds yet/)).toBeTruthy()

  const result = await agent.act({
    steps: [
      { ref: 'Add round', action: 'open' },
      { ref: 'Kind', action: 'setValue', args: ['Hiring manager'] },
      { ref: 'When', action: 'setValue', args: ['2026-12-15T14:30'] },
      { ref: 'Round notes', action: 'setValue', args: ['Bring questions'] },
      { ref: 'Save round', action: 'press' },
    ],
  })
  expect(result.ok, result.error?.message).toBe(true)

  await vi.waitFor(() => expect(onAdd).toHaveBeenCalledOnce())
  expect(onAdd.mock.calls[0]?.[0]).toEqual({
    kind: 'hiring_manager',
    scheduledAt: new Date('2026-12-15T14:30'),
    notes: 'Bring questions',
  })
  await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
})

test('a failed outcome change shows why and puts the old outcome back', async () => {
  const { onOutcome } = setup([round({})])
  onOutcome.mockImplementationOnce(async () => {
    await new Promise((resolve) => {
      setTimeout(resolve, 50)
    })
    throw new Error('Network down')
  })

  const result = await agent.act({ steps: [{ ref: 'Outcome of round 1', action: 'setValue', args: ['Cancelled'] }] })
  expect(result.ok, result.error?.message).toBe(true)

  expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'Network down')
  await vi.waitFor(() =>
    expect(screen.getByRole('combobox', { name: 'Outcome of round 1' }).textContent).toContain('Scheduled'),
  )
})
