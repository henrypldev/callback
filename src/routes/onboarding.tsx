import { createFileRoute, useNavigate, useRouteContext, useRouter } from '@tanstack/react-router'
import { useServerFn } from '@tanstack/react-start'
import { Button } from '@ui-sdk/react/button'
import { Schema } from 'effect'

import { Brand } from '~/components/Brand'
import {
  CopyField,
  DeliveryStatus,
  FilterChoices,
  ForwardingConfirmation,
  GMAIL_FORWARDING_SETTINGS,
  MboxImport,
} from '~/components/Forwarding'
import {
  ConnectGmail,
  GMAIL_ERRORS,
  GMAIL_STEP_TITLES,
  PickStartDate,
  Syncing,
  gmailStep,
} from '~/components/GmailApiOnboarding'
import { finishOnboarding } from '~/server/account'
import type { InboxView } from '~/server/account'

// Default onboarding: forward job emails to your own address.
//   1. Add the address as a Gmail forwarding address (we show Gmail's code).
//   2. Choose what to forward: a job-keyword filter, or everything.
//   3. Bring in past emails: Takeout .mbox import, or forward a few by hand.
// The step lives in the URL so a reload (or a trip to Gmail) keeps your place.
//
// Servers with the optional Gmail API sync on (and people who started that
// way, `?via=gmail`) get the OAuth flow instead.

const STEP_TITLES = [
  'Forward job emails to your tracker.',
  'Choose what Gmail forwards.',
  'Bring in jobs you’ve already applied to.',
]

export const Route = createFileRoute('/onboarding')({
  validateSearch: Schema.toStandardSchemaV1(
    Schema.Struct({
      step: Schema.optional(Schema.Literals([1, 2, 3])),
      via: Schema.optional(Schema.Literals(['gmail'])),
      error: Schema.optional(Schema.String),
    }),
  ),
  component: Onboarding,
})

function Onboarding() {
  const { viewer } = useRouteContext({ from: '__root__' })
  const search = Route.useSearch()
  if (viewer.gmailApi && (search.via === 'gmail' || viewer.mailbox)) {
    return <GmailApiFlow />
  }
  const step = search.step ?? 1
  const inbox = viewer.inbox

  return (
    <div className="mx-auto max-w-xl space-y-8">
      <Brand />
      <div>
        <p className="text-small text-secondary">Step {step} of 3</p>
        <h1 className="text-page-title mt-1">{STEP_TITLES[step - 1]}</h1>
      </div>
      {!inbox?.address ? (
        <NotConfigured />
      ) : step === 1 ? (
        <AddAddress inbox={inbox} address={inbox.address} gmailApi={viewer.gmailApi} />
      ) : step === 2 ? (
        <ChooseFilter inbox={inbox} address={inbox.address} />
      ) : (
        <PastEmails address={inbox.address} />
      )}
    </div>
  )
}

function NotConfigured() {
  return (
    <div className="space-y-4">
      <p className="cb-alert">
        This server isn’t set up to receive email yet (INBOUND_EMAIL_DOMAIN is empty). See “Email forwarding” in the
        README. You can still add jobs by hand.
      </p>
      <Finish label="Add jobs by hand" />
    </div>
  )
}

function AddAddress({ inbox, address, gmailApi }: { inbox: InboxView; address: string; gmailApi: boolean }) {
  const navigate = useNavigate({ from: '/onboarding' })
  return (
    <div className="space-y-6">
      <p className="text-body text-body-2">
        This is your tracker’s own email address. Job emails forwarded here are read for you: confirmations add an
        application, interview invites add a round, rejections close it.
      </p>
      <CopyField value={address} what="forwarding address" />
      <div className="cb-group">
        <div className="cb-group__body">
          <ol className="cb-steps">
            <li>
              <span>
                Open{' '}
                <a href={GMAIL_FORWARDING_SETTINGS} target="_blank" rel="noreferrer noopener">
                  Gmail’s forwarding settings
                </a>{' '}
                and click <b>Add a forwarding address</b>.
              </span>
            </li>
            <li>
              <span>Paste the address above and click Next, then Proceed.</span>
            </li>
            <li>
              <span>Gmail emails us a confirmation code. It appears here:</span>
            </li>
          </ol>
        </div>
        <ForwardingConfirmation inbox={inbox} />
      </div>
      <p className="text-meta text-secondary">
        Not on Gmail? Outlook, iCloud, Fastmail and Proton can forward too: add a forwarding rule that sends job emails
        to this address. There’s no code to wait for, so skip ahead.
      </p>
      <div className="space-y-3">
        <Button className="cb-btn cb-btn--primary w-full" onClick={() => void navigate({ search: { step: 2 } })}>
          {inbox.forwardingRequest ? 'I’ve confirmed it, next' : 'Next'}
        </Button>
        {gmailApi && (
          <Button className="cb-btn cb-btn--ghost w-full" onClick={() => void navigate({ search: { via: 'gmail' } })}>
            Connect Gmail with Google sign-in instead
          </Button>
        )}
        <Finish label="Skip for now, I’ll add jobs by hand" ghost />
      </div>
    </div>
  )
}

function ChooseFilter({ inbox, address }: { inbox: InboxView; address: string }) {
  const navigate = useNavigate({ from: '/onboarding' })
  return (
    <div className="space-y-6">
      <FilterChoices address={address} />
      <div className="cb-group">
        <DeliveryStatus inbox={inbox} poll />
      </div>
      <div className="flex gap-2">
        <Button className="cb-btn cb-btn--secondary" onClick={() => void navigate({ search: { step: 1 } })}>
          Back
        </Button>
        <Button className="cb-btn cb-btn--primary flex-1" onClick={() => void navigate({ search: { step: 3 } })}>
          Next
        </Button>
      </div>
    </div>
  )
}

function PastEmails({ address }: { address: string }) {
  const navigate = useNavigate({ from: '/onboarding' })
  return (
    <div className="space-y-6">
      <p className="text-body text-body-2">
        Forwarding only sends new email. For applications you sent before today, import your mail or forward a few by
        hand.
      </p>
      <MboxImport />
      <div className="cb-group">
        <div className="cb-group__body space-y-2">
          <p className="cb-row__title">Or forward them one by one</p>
          <p className="text-meta text-secondary">
            Open a confirmation or rejection email, click Forward, and send it to <b className="text-ink">{address}</b>.
            We read the original sender and date from the forwarded message, so it lands on the right application.
          </p>
        </div>
      </div>
      <div className="flex gap-2">
        <Button className="cb-btn cb-btn--secondary" onClick={() => void navigate({ search: { step: 2 } })}>
          Back
        </Button>
        <Finish label="Go to my tracker" />
      </div>
    </div>
  )
}

function Finish({ label, ghost }: { label: string; ghost?: boolean }) {
  const navigate = useNavigate()
  const router = useRouter()
  const finish = useServerFn(finishOnboarding)
  return (
    <Button
      className={ghost ? 'cb-btn cb-btn--ghost w-full' : 'cb-btn cb-btn--primary flex-1'}
      onClick={async () => {
        await finish()
        await router.invalidate()
        await navigate({ to: '/' })
      }}
    >
      {label}
    </Button>
  )
}

function GmailApiFlow() {
  const { viewer } = useRouteContext({ from: '__root__' })
  const { error } = Route.useSearch()
  const mailbox = viewer.mailbox
  const step = gmailStep(mailbox)
  return (
    <div className="mx-auto max-w-xl space-y-8">
      <Brand />
      <div>
        <p className="text-small text-secondary">Step {step} of 3</p>
        <h1 className="text-page-title mt-1">{GMAIL_STEP_TITLES[step - 1]}</h1>
      </div>
      {error && (
        <p role="alert" className="cb-alert">
          {GMAIL_ERRORS.get(error) ?? GMAIL_ERRORS.get('failed')}
        </p>
      )}
      {step === 1 && <ConnectGmail configured={viewer.googleConfigured} reconnect={!!mailbox} />}
      {step === 2 && mailbox && <PickStartDate address={mailbox.address} />}
      {step === 3 && mailbox && <Syncing initial={mailbox} />}
    </div>
  )
}
