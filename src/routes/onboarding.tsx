import { Link, createFileRoute, useRouteContext } from '@tanstack/react-router'

import { Brand } from '~/components/Brand'
import { ConfigureMailbox, PickStartDate, STEP_TITLES, Syncing, onboardingStep } from '~/components/MailboxOnboarding'

// Three steps, each shown only once the one before it is done:
//   1. a mailbox: IMAP settings live in .env, so this step only explains
//      them (or that the server refused them);
//   2. a start date;
//   3. the first scan, which you can watch or leave to the background sync.

export const Route = createFileRoute('/onboarding')({
  component: Onboarding,
})

function Onboarding() {
  const { viewer } = useRouteContext({ from: '__root__' })
  const mailbox = viewer.mailbox
  const step = onboardingStep(mailbox)
  return (
    <div className="mx-auto max-w-xl space-y-8">
      <Brand />
      <div>
        <p className="text-small text-secondary">Step {step} of 3</p>
        <h1 className="text-page-title mt-1">{STEP_TITLES[step - 1]}</h1>
      </div>
      {step === 1 && <ConfigureMailbox mailbox={mailbox} />}
      {step === 2 && mailbox && <PickStartDate address={mailbox.user} />}
      {step === 3 && mailbox && <Syncing initial={mailbox} />}
      {step > 1 && (
        <p className="text-meta text-secondary">
          Applied to jobs from another account?{' '}
          <Link to="/import" className="text-accent-text underline underline-offset-2">
            Import a Takeout file
          </Link>{' '}
          any time.
        </p>
      )}
    </div>
  )
}
