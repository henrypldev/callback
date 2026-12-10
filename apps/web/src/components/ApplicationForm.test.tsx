import type { ApplicationInput } from '@job-tracker/contracts/api'
// @vitest-environment jsdom
import { render, screen } from '@testing-library/react'
import { createAgent } from '@ui-sdk/react/agent'
import { expect, test, vi } from 'vitest'

import { ApplicationForm } from './ApplicationForm'

const agent = createAgent()

test('an agent can find and fill every field, then submit', async () => {
  const onSave = vi.fn<(values: ApplicationInput) => Promise<void>>(async () => {})
  render(<ApplicationForm submitLabel="Add application" onSave={onSave} onCancel={() => {}} />)

  const components = agent.snapshot().filter((entry) => !entry.offPage && entry.component !== 'more')
  for (const entry of components) {
    expect(entry.label, `${entry.component} ${entry.ref} has no name`).toBeTruthy()
  }
  const labels = components.map((entry) => entry.label)
  for (const label of [
    'Company',
    'Role',
    'Status',
    'Applied on',
    'Location',
    'Email domain',
    'Job posting URL',
    'Notes',
    'Add application',
    'Cancel',
  ]) {
    expect(labels, `${label} is missing from the snapshot`).toContain(label)
  }

  const result = await agent.act({
    steps: [
      { ref: 'Company', action: 'setValue', args: ['Acme'] },
      { ref: 'Role', action: 'setValue', args: ['Mobile Engineer'] },
      { ref: 'Status', action: 'setValue', args: ['Interviewing'] },
      { ref: 'Applied on', action: 'setValue', args: ['2026-11-02'] },
      { ref: 'Email domain', action: 'setValue', args: ['Acme.com'] },
      { ref: 'Add application', action: 'press' },
    ],
  })
  expect(result.ok, result.error?.message).toBe(true)

  await vi.waitFor(() => expect(onSave).toHaveBeenCalledOnce())
  expect(onSave.mock.calls[0]?.[0]).toMatchObject({
    company: 'Acme',
    role: 'Mobile Engineer',
    status: 'interviewing',
    companyDomain: 'acme.com',
    location: null,
    appliedAt: new Date('2026-11-02T12:00:00Z'),
  })
})

test('edit mode starts from the saved values and shows save errors', async () => {
  render(
    <ApplicationForm
      submitLabel="Save changes"
      initial={{ company: 'Linear', role: 'Engineer', status: 'offer', appliedAt: new Date('2026-10-01T12:00:00Z') }}
      onSave={() => Promise.reject(new Error('Database is down'))}
    />,
  )
  expect(screen.getByLabelText<HTMLInputElement>('Company').value).toBe('Linear')
  expect(screen.getByRole('combobox', { name: 'Status' }).textContent).toContain('Offer')

  screen.getByRole('button', { name: 'Save changes' }).click()
  expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'Database is down')
})
