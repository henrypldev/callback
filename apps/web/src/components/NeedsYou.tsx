import type { Question } from '@job-tracker/contracts/models'
import type { QuestionAnswer } from '@job-tracker/contracts/types'
import { actorName, ago, sure } from '@job-tracker/domain/format'
import { Button } from '@ui-sdk/react/button'
import { useState } from 'react'

import { errorMessage } from '~/lib/form'

import { EventTile } from './EventTile'
import { CheckIcon } from './ui/icons'

/** "Linear · Senior Product Engineer · Claude, 62% sure · 2h ago". */
export function questionMeta(q: Question, now: Date | null): string {
  const who = q.confidence === null ? actorName(q.askedBy) : `${actorName(q.askedBy)}, ${sure(q.confidence)}`
  return [q.company, q.role, who, now ? ago(q.createdAt, now) : null].filter(Boolean).join(' · ')
}

/**
 * Home's "Needs you": what the inbox or an agent wasn't sure enough to do.
 * Answering turns the button into a tick and folds the row away, then the
 * page refetches (the answer may move an application or add one).
 */
export function NeedsYou({
  questions,
  now,
  onAnswer,
}: {
  questions: ReadonlyArray<Question>
  now: Date | null
  onAnswer: (question: Question, answer: QuestionAnswer) => Promise<void>
}) {
  const [answered, setAnswered] = useState<Record<string, QuestionAnswer>>({})
  const [error, setError] = useState<string | null>(null)
  const open = questions.filter((q) => !answered[q.id]).length
  const inChat = questions.find((q) => q.alsoInChat && q.askedBy.kind === 'agent')

  async function answer(q: Question, value: QuestionAnswer) {
    setError(null)
    setAnswered((a) => ({ ...a, [q.id]: value }))
    try {
      await onAnswer(q, value)
    } catch (error_) {
      setAnswered(({ [q.id]: _, ...rest }) => rest)
      setError(errorMessage(error_))
    }
  }

  return (
    <section aria-labelledby="needs-heading">
      <h2 id="needs-heading" className="cb-section">
        Needs you{' '}
        <span className="cb-section__count" aria-live="polite">
          {open}
        </span>
      </h2>
      {error && (
        <p role="alert" className="cb-alert mb-3">
          {error}
        </p>
      )}
      <ul className="cb-feed">
        {questions.map((q, i) => {
          const given = answered[q.id]
          return (
            <li key={q.id} className="cb-question" data-answered={given ? '' : undefined} style={{ '--i': i }}>
              <div className="cb-question__inner">
                <EventTile tile="needs" />
                <div className="cb-row__main">
                  <p className="cb-row__title">{q.text}</p>
                  <p className="cb-row__meta">{questionMeta(q, now)}</p>
                </div>
                <div className="cb-question__actions">
                  {given ? (
                    <span
                      className="cb-question__done"
                      role="status"
                      aria-label={`Answered ${given === 'yes' ? q.yesLabel : q.noLabel}`}
                    >
                      <CheckIcon />
                    </span>
                  ) : (
                    <>
                      <Button
                        className="cb-btn cb-btn--secondary"
                        aria-label={`${q.noLabel}: ${q.text}`}
                        onClick={() => void answer(q, 'no')}
                      >
                        {q.noLabel}
                      </Button>
                      <Button
                        className="cb-btn cb-btn--primary"
                        aria-label={`${q.yesLabel}: ${q.text}`}
                        onClick={() => void answer(q, 'yes')}
                      >
                        {q.yesLabel}
                      </Button>
                    </>
                  )}
                </div>
              </div>
            </li>
          )
        })}
      </ul>
      {inChat && inChat.askedBy.kind === 'agent' && (
        <p className="cb-footnote">{inChat.askedBy.name} asked these in its own chat too. Answer either place.</p>
      )}
    </section>
  )
}
