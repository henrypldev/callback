// @vitest-environment jsdom

import type { Question } from '@job-tracker/contracts/models'
import { fireEvent, render, screen } from '@testing-library/react'
import { expect, test, vi } from 'vitest'

import { NeedsYou, questionMeta } from './NeedsYou'

const now = new Date(2026, 11, 9, 9, 0)

const question = (over: Partial<Question> = {}): Question => ({
  id: 'q1',
  applicationId: 'a1',
  company: 'Linear',
  role: 'Senior Product Engineer',
  askedBy: { kind: 'agent', name: 'Claude', client: 'claude', tokenId: null },
  text: 'Is Linear’s email an interview invite?',
  yesLabel: 'Yes',
  noLabel: 'No',
  proposal: { kind: 'none' },
  confidence: 0.62,
  evidence: null,
  alsoInChat: true,
  createdAt: new Date(now.getTime() - 2 * 3_600_000),
  answer: null,
  answeredAt: null,
  answeredBy: null,
  ...over,
})

test('the meta line names the company, role, who asked, how sure, and when', () => {
  expect(questionMeta(question(), now)).toBe('Linear · Senior Product Engineer · Claude, 62% sure · 2h ago')
})

test('answering sends the answer, folds the row, and ticks the count down', async () => {
  const onAnswer = vi.fn(async () => {})
  const { container } = render(
    <NeedsYou
      questions={[
        question(),
        question({
          id: 'q2',
          text: 'Did you apply to Vercel?',
          yesLabel: 'Add it',
          noLabel: 'Ignore',
        }),
      ]}
      now={now}
      onAnswer={onAnswer}
    />,
  )
  expect(screen.getByText('Claude asked these in its own chat too. Answer either place.')).toBeTruthy()

  fireEvent.click(screen.getByRole('button', { name: 'Add it: Did you apply to Vercel?' }))
  await vi.waitFor(() => expect(onAnswer).toHaveBeenCalledWith(expect.objectContaining({ id: 'q2' }), 'yes'))
  expect(container.querySelectorAll('[data-answered]')).toHaveLength(1)
  expect(screen.getByRole('status', { name: 'Answered Add it' })).toBeTruthy()
  expect(screen.getByText('1', { selector: '.cb-section__count' })).toBeTruthy()
})

test('a failed answer puts the buttons back and says why', async () => {
  const onAnswer = vi.fn(async () => {
    throw new Error('That question was already answered')
  })
  const { container } = render(<NeedsYou questions={[question()]} now={now} onAnswer={onAnswer} />)
  fireEvent.click(screen.getByRole('button', { name: `No: ${question().text}` }))
  expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'That question was already answered')
  expect(container.querySelectorAll('[data-answered]')).toHaveLength(0)
  expect(screen.getByRole('button', { name: `Yes: ${question().text}` })).toBeTruthy()
})
