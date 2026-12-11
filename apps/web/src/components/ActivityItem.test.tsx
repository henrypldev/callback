// @vitest-environment jsdom

import type { ActivityEntry } from '@job-tracker/contracts/models'
import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'

import { ApiError } from '~/lib/api'

import { ActivityItem } from './ActivityItem'

const api = vi.hoisted(() => vi.fn<() => Promise<void>>())
vi.mock('~/lib/api', async (original) => ({
  ...(await original<object>()),
  api,
}))

beforeEach(() => api.mockReset())

const entry = (over: Partial<ActivityEntry> = {}): ActivityEntry => ({
  id: 'e1',
  applicationId: 'a1',
  company: 'Stripe',
  role: 'Mobile Engineer',
  at: new Date(2026, 11, 9, 10, 2),
  actor: { kind: 'agent', name: 'Claude', client: 'claude', tokenId: null },
  change: { kind: 'status', from: 'applied', to: 'rejected' },
  confidence: 0.98,
  evidence: {
    emailId: 'm1',
    from: 'Stripe Recruiting',
    before: '…we’ve decided to ',
    hit: 'move forward with other candidates',
    after: '.',
  },
  undoneAt: null,
  undoable: true,
  unread: true,
  ...over,
})

const show = (e: ActivityEntry) =>
  render(
    <ul>
      <ActivityItem entry={e} now={new Date(2026, 11, 9, 12)} unread={e.unread} full linkToApplication={false} />
    </ul>,
  )

test('an agent’s change shows who, how sure, the phrase that mattered, and Undo', () => {
  show(entry())
  expect(screen.getByText('Stripe closed your application')).toBeTruthy()
  expect(screen.getByText('Claude').closest('p')?.textContent).toBe('Moved to Closed by Claude · 98% sure')
  expect(screen.getByText('move forward with other candidates').tagName).toBe('MARK')
  expect(screen.getByRole('img', { name: 'Unread' })).toBeTruthy()
  expect(
    screen.getByRole('button', {
      name: 'Undo: Stripe closed your application',
    }),
  ).toBeTruthy()
})

test('Undo calls the API; a refusal shows the server’s reason in its place', async () => {
  api.mockRejectedValueOnce(new ApiError('CannotUndo', 'Stripe has changed since, so this can’t be undone.'))
  show(entry())
  fireEvent.click(
    screen.getByRole('button', {
      name: 'Undo: Stripe closed your application',
    }),
  )
  expect(await screen.findByRole('alert')).toHaveProperty(
    'textContent',
    'Stripe has changed since, so this can’t be undone.',
  )
  expect(api).toHaveBeenCalledTimes(1)
  expect(screen.queryByRole('button', { name: /^Undo/ })).toBeNull()
})

test('your own changes and undone ones offer no Undo', () => {
  show(
    entry({
      undoable: false,
      undoneAt: new Date(),
      actor: { kind: 'you', via: null },
      unread: false,
    }),
  )
  expect(screen.queryByRole('button', { name: /^Undo/ })).toBeNull()
  expect(screen.getByText(/undone/)).toBeTruthy()
})
