import { PIPELINE_GROUP_LABELS, PIPELINE_GROUP_OF } from '@job-tracker/contracts/types'
import { nextStep } from '@job-tracker/domain/applications'
import { plural } from '@job-tracker/domain/format'
import { Link, createFileRoute } from '@tanstack/react-router'
import { Button } from '@ui-sdk/react/button'
import { useState } from 'react'

import { AgentMark } from '~/components/Actor'
import { Brand } from '~/components/Brand'
import { ConfigureMailbox, PickStartDate, Syncing, onboardingStep } from '~/components/MailboxOnboarding'
import { useNowDate } from '~/components/Shell'
import { StatusTile } from '~/components/status'
import { ArrowRightIcon, CheckIcon, PlugIcon } from '~/components/ui/icons'
import { useMaybeRootData } from '~/lib/root'
import { useViewer } from '~/lib/viewer'

// Three steps, as the header shows them:
//   1. Connect your inbox: your email and an app password (or again, if the
//      server refused them), then a start date;
//   2. First scan: watch applications appear, or leave it to the background;
//   3. Connect an agent: optional, and skippable.

export const Route = createFileRoute('/onboarding')({
  component: Onboarding,
})

const STEPS = ['Connect your inbox', 'First scan', 'Connect an agent'] as const

function Onboarding() {
  const viewer = useViewer()
  const mailbox = viewer.mailbox
  const inboxStep = onboardingStep(mailbox)
  const [agents, setAgents] = useState(false)
  const current = agents ? 3 : inboxStep === 3 ? 2 : 1

  return (
    <div className="mx-auto max-w-xl space-y-8">
      <div className="flex justify-center">
        <Brand />
      </div>
      <ol className="cb-stepper" aria-label="Steps">
        {STEPS.map((label, i) => {
          const n = i + 1
          const state = n < current ? 'done' : n === current ? 'current' : 'todo'
          return (
            <li
              key={label}
              className="cb-stepper__step"
              data-state={state}
              aria-current={state === 'current' ? 'step' : undefined}
            >
              <span className="cb-stepper__num">{state === 'done' ? <CheckIcon /> : n}</span>
              {label}
            </li>
          )
        })}
      </ol>

      {current === 1 && inboxStep === 1 && (
        <Card title="Let your inbox do the tracking.">
          <ConfigureMailbox mailbox={mailbox} login={viewer.imapLogin} />
        </Card>
      )}
      {current === 1 && inboxStep === 2 && mailbox && (
        <Card title="How far back should we look?">
          <PickStartDate address={mailbox.user} />
        </Card>
      )}
      {current === 2 && mailbox && <FirstScan onContinue={() => setAgents(true)} />}
      {current === 3 && <ConnectAgent />}

      {current === 2 && (
        <p className="text-meta text-secondary text-center">
          You can leave this page. The scan keeps going and your list will be ready when you’re back.
        </p>
      )}
      {current === 1 && inboxStep === 2 && (
        <p className="text-meta text-secondary text-center">
          Applied to jobs from another account?{' '}
          <Link to="/import" className="cb-link">
            Import a Takeout file
          </Link>{' '}
          any time.
        </p>
      )}
    </div>
  )
}

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="cb-onboard space-y-5">
      <h1 className="text-card-title">{title}</h1>
      {children}
    </section>
  )
}

/** Step 2: the scan's progress, what it found so far, and how many emails it will ask about. */
function FirstScan({ onContinue }: { onContinue: () => void }) {
  const viewer = useViewer()
  const root = useMaybeRootData()
  const now = useNowDate()
  const mailbox = viewer.mailbox
  const apps = root?.apps ?? []
  const questions = root?.questions ?? []
  const newest = apps.toSorted((a, b) => b.createdAt.getTime() - a.createdAt.getTime()).slice(0, 5)
  if (!mailbox) {
    return null
  }
  return (
    <section className="cb-onboard space-y-6" aria-labelledby="scan-heading">
      <div>
        <p className="text-meta text-secondary" id="scan-heading">
          Reading your job emails
        </p>
        <p className="cb-onboard__count">
          <span>{apps.length}</span> {apps.length === 1 ? 'application' : 'applications'} so far
        </p>
      </div>
      <Syncing initial={mailbox} />

      {newest.length > 0 && (
        <div>
          <h2 className="text-small text-secondary mb-1">Just found</h2>
          <ul className="cb-found">
            {newest.map((a, i) => (
              <li key={a.id} className="cb-found__row" style={{ '--i': i }}>
                <StatusTile status={a.status} size="md" />
                <span className="min-w-0">
                  <span className="block truncate font-medium">
                    {a.company} — {a.role}
                  </span>
                  <span className="text-meta text-secondary block truncate">
                    {PIPELINE_GROUP_LABELS[PIPELINE_GROUP_OF[a.status]]}
                    {now && ` · ${nextStep(a, now).text}`}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {questions.length > 0 && (
        <p className="cb-callout">
          <span className="cb-tile cb-tile--md cb-tile--needs" aria-hidden="true">
            ?
          </span>
          <span>
            We’ll ask about <b>{plural(questions.length, 'email')}</b> we aren’t sure of. They’re on Home under Needs
            you.
          </span>
        </p>
      )}

      <div className="flex flex-wrap justify-end gap-2">
        <Button render={<Link to="/" />} className="cb-btn cb-btn--secondary">
          Skip agents for now
        </Button>
        <Button className="cb-btn cb-btn--primary" onClick={onContinue}>
          Continue
          <ArrowRightIcon />
        </Button>
      </div>
    </section>
  )
}

/** Step 3: agents are optional; this says what they add and where to connect them. */
function ConnectAgent() {
  return (
    <Card title="Connect an agent (optional)">
      <p className="text-body text-body-2">
        Claude, ChatGPT or any MCP client can keep your applications up to date from their own chats, and ask you when
        they aren’t sure. You can skip this: the tracker works on its own.
      </p>
      <ul className="cb-group">
        <li className="cb-row">
          <AgentMark client="claude" size="md" />
          <span className="cb-row__main text-body">Claude</span>
        </li>
        <li className="cb-row">
          <AgentMark client="chatgpt" size="md" />
          <span className="cb-row__main text-body">ChatGPT</span>
        </li>
        <li className="cb-row">
          <span className="cb-tile cb-tile--md cb-tile--outline" aria-hidden="true">
            <PlugIcon />
          </span>
          <span className="cb-row__main text-body">Claude Code, Cursor, Codex, or your own</span>
        </li>
      </ul>
      <div className="flex flex-wrap justify-end gap-2">
        <Button render={<Link to="/" />} className="cb-btn cb-btn--secondary">
          Skip for now
        </Button>
        <Button render={<Link to="/agents" />} className="cb-btn cb-btn--primary">
          Connect an agent
          <ArrowRightIcon />
        </Button>
      </div>
    </Card>
  )
}
