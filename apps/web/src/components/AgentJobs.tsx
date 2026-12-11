import type { AgentRun, ApplicationDetail } from '@job-tracker/contracts/models'
import { AGENT_JOB_LABELS } from '@job-tracker/contracts/types'
import type { AgentJob } from '@job-tracker/contracts/types'
import { ago } from '@job-tracker/domain/format'
import { useRouter } from '@tanstack/react-router'
import { Button } from '@ui-sdk/react/button'
import { useState } from 'react'

import { APP_NAME } from '~/brand'
import { api } from '~/lib/api'
import { errorMessage } from '~/lib/form'

import { AgentMark } from './Actor'
import { useNowDate } from './Shell'

type AppJob = Exclude<AgentJob, 'tidy'>

const JOBS: ReadonlyArray<AppJob> = ['prep_notes', 'feedback_request', 'follow_up']

/** One line about a run: "Working…", "Added prep notes with 4 questions · 2h ago · $0.04", or its error. */
export function runLine(run: AgentRun, now: Date): string {
  switch (run.status) {
    case 'queued':
      return 'Waiting to start…'
    case 'running':
      return 'Working…'
    case 'done':
      return [run.summary ?? 'Done', ago(run.finishedAt ?? run.createdAt, now), cost(run)].filter(Boolean).join(' · ')
    case 'failed':
      return [`Failed: ${run.error ?? 'unknown error'}`, ago(run.finishedAt ?? run.createdAt, now)].join(' · ')
  }
}

const cost = (run: AgentRun) => (run.costUsd === null ? null : `$${run.costUsd.toFixed(2)}`)

/**
 * The built-in agent's jobs for this application, started by hand. It runs
 * one job at a time on the server; its changes show in Activity by Callback.
 */
export function AgentJobs({
  app,
  runs,
  running,
}: {
  app: ApplicationDetail
  runs: ReadonlyArray<AgentRun>
  running: AgentRun | null
}) {
  const router = useRouter()
  const [error, setError] = useState<string | null>(null)
  const [starting, setStarting] = useState<AppJob | null>(null)
  const now = useNowDate()

  async function start(job: AppJob) {
    setError(null)
    setStarting(job)
    try {
      await api((c) => c.agent.run({ payload: { job, applicationId: app.id } }))
      await router.invalidate()
    } catch (error_) {
      setError(errorMessage(error_))
    } finally {
      setStarting(null)
    }
  }

  return (
    <section aria-labelledby="agent-jobs" className="space-y-3">
      <h2 id="agent-jobs" className="cb-section">
        Ask {APP_NAME}
      </h2>
      <ul className="cb-group">
        {JOBS.map((job) => {
          const latest = runs.find((r) => r.job === job)
          const busy = latest?.status === 'queued' || latest?.status === 'running'
          return (
            <li key={job} className="cb-row cb-job" data-working={busy ? '' : undefined}>
              <AgentMark client="callback" size="md" />
              <div className="cb-row__main">
                <p className="text-body font-medium">{AGENT_JOB_LABELS[job].title}</p>
                <p className={`cb-row__meta ${latest?.status === 'failed' ? 'text-warning' : ''}`}>
                  {latest && now ? runLine(latest, now) : AGENT_JOB_LABELS[job].note}
                </p>
              </div>
              <Button
                className="cb-btn cb-btn--secondary"
                disabled={busy || starting !== null}
                aria-label={`${AGENT_JOB_LABELS[job].title} for ${app.company}`}
                onClick={() => void start(job)}
              >
                {busy ? 'Working…' : latest?.status === 'done' ? 'Run again' : 'Run'}
              </Button>
            </li>
          )
        })}
      </ul>
      {running && running.applicationId !== app.id && (
        <p className="cb-footnote">
          {APP_NAME} is busy with {running.company ?? 'another job'}; yours starts after it.
        </p>
      )}
      {error && (
        <p role="alert" className="cb-alert">
          {error}
        </p>
      )}
      <p className="cb-footnote">It writes in your tracker only. It never sends email for you.</p>
    </section>
  )
}
