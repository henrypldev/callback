import type { MailboxView, Viewer } from '@job-tracker/contracts/api'
import type { InboxRules } from '@job-tracker/contracts/models'
import { toCsv } from '@job-tracker/domain/applications'
import { ago, daysBetween, shortDate } from '@job-tracker/domain/format'
import { Link, createFileRoute, useNavigate, useRouter } from '@tanstack/react-router'
import {
  AlertDialog,
  AlertDialogBackdrop,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@ui-sdk/react/alert-dialog'
import { Button } from '@ui-sdk/react/button'
import { useState } from 'react'

import { APP_NAME } from '~/brand'
import { MailboxLogin, PickStartDate } from '~/components/MailboxOnboarding'
import { Page, useNowDate } from '~/components/Shell'
import { StatusPicker } from '~/components/status'
import { DownloadIcon, MailIcon } from '~/components/ui/icons'
import { SwitchRow } from '~/components/ui/SwitchRow'
import { api } from '~/lib/api'
import { download } from '~/lib/download'
import { errorMessage } from '~/lib/form'
import { usePreferences } from '~/lib/preferences'
import { useRootData } from '~/lib/root'
import { setTheme, useTheme } from '~/lib/theme'
import type { ThemeChoice } from '~/lib/theme'
import { useViewer } from '~/lib/viewer'

export const Route = createFileRoute('/settings')({
  loader: () => api((c) => c.account.preferences()),
  component: Settings,
})

const TRACK: ReadonlyArray<{ key: keyof InboxRules; label: string; note: string }> = [
  { key: 'applications', label: 'Applications', note: 'Receipts from Ashby, Greenhouse, Lever and others' },
  { key: 'interviews', label: 'Interviews', note: 'Invites and calendar confirmations' },
  { key: 'rejections', label: 'Rejections', note: 'Moves the application to Closed' },
  { key: 'offers', label: 'Offers', note: 'Always asks you before moving to Offer' },
]

const THEMES: ReadonlyArray<{ value: ThemeChoice; label: string }> = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
  { value: 'system', label: 'System' },
]

function Settings() {
  const viewer = useViewer()
  const saved = Route.useLoaderData()
  const { apps } = useRootData()
  const { preferences, update, error } = usePreferences(saved)
  const router = useRouter()
  const navigate = useNavigate()
  const theme = useTheme()

  return (
    <Page crumbs={[{ label: 'Settings' }]}>
      <div className="space-y-12">
        <h1 className="text-page-title">Settings</h1>

        <section aria-labelledby="inbox-heading" className="space-y-3">
          <h2 id="inbox-heading" className="cb-section">
            Inbox
          </h2>
          {viewer.mailbox ? (
            <Inbox mailbox={viewer.mailbox} login={viewer.imapLogin} />
          ) : (
            <MailboxLogin login={viewer.imapLogin} />
          )}
          <p className="cb-footnote">{APP_NAME} reads job emails only and never sends anything from your account.</p>
        </section>

        <section aria-labelledby="track-heading" className="space-y-3">
          <h2 id="track-heading" className="cb-section">
            What to track
          </h2>
          <div className="cb-group">
            {TRACK.map((t) => (
              <SwitchRow
                key={t.key}
                label={t.label}
                note={t.note}
                checked={preferences.inbox[t.key]}
                onCheckedChange={(v) => void update((p) => ({ ...p, inbox: { ...p.inbox, [t.key]: v } }))}
              />
            ))}
          </div>
          {error && (
            <p role="alert" className="cb-alert">
              {error}
            </p>
          )}
          <Classifier classifier={viewer.classifier} />
        </section>

        <section aria-labelledby="look-heading" className="space-y-3">
          <h2 id="look-heading" className="cb-section">
            Appearance
          </h2>
          <div className="cb-group">
            <div className="cb-row cb-setting">
              <div className="cb-row__main">
                <p className="text-body font-medium">Theme</p>
                <p className="cb-row__meta">Follows your device unless you choose</p>
              </div>
              <StatusPicker label="Theme" options={THEMES} value={theme} onValueChange={setTheme} />
            </div>
          </div>
        </section>

        <section aria-labelledby="data-heading" className="space-y-3">
          <h2 id="data-heading" className="cb-section">
            Your data
          </h2>
          <div className="cb-group">
            <div className="cb-row cb-setting">
              <div className="cb-row__main">
                <p className="text-body font-medium">Export</p>
                <p className="cb-row__meta">Every application, as CSV</p>
              </div>
              <Button
                className="cb-btn cb-btn--secondary"
                aria-label="Export applications as CSV"
                disabled={apps.length === 0}
                onClick={() => download('applications.csv', toCsv(apps, new Date()), 'text/csv')}
              >
                <DownloadIcon />
                Export
              </Button>
            </div>
            <div className="cb-row cb-setting">
              <div className="cb-row__main">
                <p className="text-body font-medium">Past emails</p>
                <p className="cb-row__meta">Import a Google Takeout file, for mail the sync can’t see</p>
              </div>
              <Button render={<Link to="/import" />} className="cb-btn cb-btn--secondary">
                Import
              </Button>
            </div>
            <div className="cb-row cb-setting">
              <div className="cb-row__main">
                <p className="text-body font-medium">Delete everything</p>
                <p className="cb-row__meta">Disconnects your inbox and agents, then erases your data</p>
              </div>
              <AlertDialog pendingAnnouncement="Deleting everything">
                <AlertDialogTrigger className="cb-btn cb-btn--secondary">Delete…</AlertDialogTrigger>
                <AlertDialogBackdrop className="cb-backdrop" />
                <AlertDialogContent className="cb-dialog cb-dialog--sm">
                  <AlertDialogTitle className="cb-dialog__title">Delete everything?</AlertDialogTitle>
                  <AlertDialogDescription className="cb-dialog__body">
                    This erases {apps.length} {apps.length === 1 ? 'application' : 'applications'}, their emails,
                    history and questions, revokes every agent token, and forgets how far the inbox scan got. You stay
                    signed in. It can’t be undone.
                  </AlertDialogDescription>
                  <AlertDialogClose
                    value="confirm"
                    data-agent-confirm="Erase every application, email, change and token"
                    action={async () => {
                      await api((c) => c.account.deleteEverything())
                      await router.invalidate()
                      await navigate({ to: '/' })
                    }}
                    render={(props, state) => (
                      <div className="mt-6 space-y-3">
                        {state.error !== undefined && state.error !== null && (
                          <p role="alert" className="cb-alert">
                            {errorMessage(state.error)}
                          </p>
                        )}
                        <div className="flex justify-end gap-2">
                          <AlertDialogClose className="cb-btn cb-btn--secondary">Keep my data</AlertDialogClose>
                          <button type="button" {...props} className="cb-btn cb-btn--final">
                            {state.pending ? 'Deleting…' : 'Delete everything'}
                          </button>
                        </div>
                      </div>
                    )}
                  />
                </AlertDialogContent>
              </AlertDialog>
            </div>
          </div>
        </section>

        {viewer.passwordRequired && (
          <section aria-labelledby="device-heading" className="space-y-3">
            <h2 id="device-heading" className="cb-section">
              This device
            </h2>
            <div className="cb-group">
              <div className="cb-row">
                <div className="cb-row__main">
                  <p className="text-body font-medium">Signed in</p>
                  <p className="cb-row__meta">With the password from APP_PASSWORD</p>
                </div>
                <Button
                  className="cb-btn cb-btn--secondary"
                  onClick={async () => {
                    await api((c) => c.session.signOut())
                    await router.invalidate()
                    await navigate({ to: '/signin' })
                  }}
                >
                  Sign out
                </Button>
              </div>
            </div>
          </section>
        )}
      </div>
    </Page>
  )
}

/** "2 years", "3 months", "12 days": how far back the scan reads. */
function span(from: Date, now: Date): string {
  const days = daysBetween(from, now)
  if (days >= 365) {
    const years = Math.round(days / 365)
    return `${years} ${years === 1 ? 'year' : 'years'}`
  }
  if (days >= 45) {
    return `${Math.round(days / 30)} months`
  }
  return `${days} days`
}

function Inbox({ mailbox, login }: { mailbox: MailboxView; login: Viewer['imapLogin'] }) {
  const router = useRouter()
  const now = useNowDate()
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [changingDate, setChangingDate] = useState(false)
  const [changingLogin, setChangingLogin] = useState(false)
  const [confirmingRescan, setConfirmingRescan] = useState(false)
  const paused = mailbox.status === 'paused'
  const provider = mailbox.host.includes('gmail') ? 'Gmail' : mailbox.host

  async function act(fn: () => Promise<string | null>) {
    setBusy(true)
    setMessage(null)
    try {
      setMessage(await fn())
      await router.invalidate()
    } catch (error) {
      setMessage(errorMessage(error))
    } finally {
      setBusy(false)
    }
  }

  const pause = () =>
    act(async () => {
      await api((c) => c.mailbox.setPaused({ payload: { paused: !paused } }))
      return null
    })

  const sync = () =>
    act(async () => {
      const { step } = await api((c) => c.mailbox.sync())
      switch (step.kind) {
        case 'ran':
          return `Checked ${step.fetched} new emails, ${step.matched} matched.${step.caughtUp ? '' : ' More to go; it continues in the background.'}`
        case 'skipped':
          return 'A check is already running, or the inbox is paused.'
        case 'login_failed':
          return 'The mail server refused the login.'
        case 'failed':
          return `Check failed: ${step.message}`
      }
    })

  const rescan = () =>
    act(async () => {
      const { result } = await api((c) => c.mailbox.rescan())
      setConfirmingRescan(false)
      return result === 'started'
        ? 'Rescanning from the start date. Applications found in email will reappear as it goes.'
        : result === 'busy'
          ? 'A check is running right now. Try again in a minute.'
          : 'Choose a start date first.'
    })

  return (
    <div className="space-y-3">
      <div className="cb-group">
        <div className="cb-conn">
          <div className="cb-conn__head">
            <span className="cb-tile cb-tile--interview" aria-hidden="true">
              <MailIcon />
            </span>
            <div className="cb-row__main">
              <p className="text-body font-medium">{provider}</p>
              <p className="cb-row__meta">
                {mailbox.user}
                {mailbox.lastSyncedAt && now && ` · last checked ${ago(mailbox.lastSyncedAt, now)}`}
              </p>
            </div>
            {mailbox.status === 'login_failed' ? (
              <span className="cb-conn__status cb-conn__status--warning">
                <span className="cb-dot cb-dot--warning" />
                Login failed
              </span>
            ) : paused ? (
              <span className="cb-conn__status cb-conn__status--muted">Paused</span>
            ) : mailbox.startDate ? (
              <span className="cb-conn__status">
                <span className="cb-dot cb-dot--live" />
                {mailbox.caughtUp || mailbox.progress >= 1
                  ? 'Watching'
                  : `Catching up ${Math.round(mailbox.progress * 100)}%`}
              </span>
            ) : null}
            {mailbox.status !== 'login_failed' && (
              <Button className="cb-btn cb-btn--secondary" disabled={busy} onClick={() => void pause()}>
                {paused ? 'Resume' : 'Pause'}
              </Button>
            )}
          </div>
          {mailbox.status === 'login_failed' && (
            <p className="cb-help mt-3 sm:ml-[60px]" role="alert">
              The server refused the login. Enter the app password again below.
            </p>
          )}
          {mailbox.status === 'active' && mailbox.lastError && (
            <p className="cb-help mt-3 sm:ml-[60px]">Last error: {mailbox.lastError}</p>
          )}
        </div>
        {mailbox.status !== 'login_failed' && (
          <div className="cb-row cb-setting">
            <div className="cb-row__main">
              <p className="text-body font-medium">Login</p>
              <p className="cb-row__meta">Your email and app password</p>
            </div>
            <Button
              className="cb-btn cb-btn--ghost"
              aria-label="Change login"
              onClick={() => setChangingLogin((v) => !v)}
            >
              Change
            </Button>
          </div>
        )}
        <div className="cb-row cb-setting">
          <div className="cb-row__main">
            <p className="text-body font-medium">Look back</p>
            <p className="cb-row__meta">
              {mailbox.startDate && now
                ? `Since ${shortDate(mailbox.startDate, now)} · ${mailbox.scanned} emails checked, ${mailbox.matched} matched`
                : 'How far back the first scan goes'}
            </p>
          </div>
          <span className="text-body text-body-2">
            {mailbox.startDate && now ? span(mailbox.startDate, now) : 'Not set'}
          </span>
          {mailbox.status === 'active' && (
            <Button className="cb-btn cb-btn--ghost" onClick={() => setChangingDate((v) => !v)}>
              Change
            </Button>
          )}
        </div>
        {mailbox.status === 'active' && mailbox.startDate && (
          <div className="cb-row cb-setting">
            <div className="cb-row__main">
              <p className="text-body font-medium">Check now</p>
              <p className="cb-row__meta">It also checks on its own every few minutes</p>
            </div>
            <Button className="cb-btn cb-btn--secondary" disabled={busy} onClick={() => void sync()}>
              {busy ? 'Checking…' : 'Check for new email'}
            </Button>
            {!confirmingRescan && (
              <Button className="cb-btn cb-btn--ghost" onClick={() => setConfirmingRescan(true)}>
                Rescan
              </Button>
            )}
          </div>
        )}
      </div>
      {message && (
        <p className="text-meta text-body-2" aria-live="polite">
          {message}
        </p>
      )}
      {confirmingRescan && (
        <div className="cb-group cb-group__body space-y-3">
          <p className="cb-help">
            Removes the applications that were found in email, and everything email added to them, then reads your
            mailbox again from {mailbox.startDate && now ? shortDate(mailbox.startDate, now) : 'the start date'}.
            Applications you added by hand stay. Emails from a Takeout import need importing again.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button className="cb-btn cb-btn--primary" disabled={busy} onClick={() => void rescan()}>
              {busy ? 'Starting…' : 'Remove and rescan'}
            </Button>
            <Button className="cb-btn cb-btn--ghost" onClick={() => setConfirmingRescan(false)}>
              Keep everything
            </Button>
          </div>
        </div>
      )}
      {(changingLogin || mailbox.status === 'login_failed') && (
        <MailboxLogin login={login} submitLabel="Save login" onSaved={() => setChangingLogin(false)} />
      )}
      {changingDate && <PickStartDate address={mailbox.user} submitLabel="Rescan from this date" />}
    </div>
  )
}

function Classifier({ classifier }: { classifier: Viewer['classifier'] }) {
  return (
    <p className="cb-footnote">
      {classifier.kind === 'jev'
        ? 'Emails are read by Jev (TypeSafe), billed to your TypeSafe account.'
        : classifier.fallbackReason === 'no_api_key'
          ? 'Emails are read by a keyword heuristic, since TYPESAFE_API_KEY isn’t set. It stores job emails but is too unsure to move applications on its own.'
          : 'Emails are read by a keyword heuristic (CLASSIFIER=heuristic). It stores job emails but is too unsure to move applications on its own.'}
    </p>
  )
}
