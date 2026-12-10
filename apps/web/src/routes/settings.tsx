import type { MailboxView } from '@job-tracker/contracts/api'
import { Link, createFileRoute, useNavigate, useRouteContext, useRouter } from '@tanstack/react-router'
import { useServerFn } from '@tanstack/react-start'
import { Button } from '@ui-sdk/react/button'
import { useState } from 'react'

import { PickStartDate } from '~/components/MailboxOnboarding'
import { Page } from '~/components/Shell'
import { formatDay } from '~/components/status'
import { MailIcon, PlugIcon, SendIcon } from '~/components/ui/icons'
import { errorMessage } from '~/lib/form'
import { rescanMailbox, signOut, syncNow } from '~/server/account'
import type { Viewer } from '~/server/account'

export const Route = createFileRoute('/settings')({
  component: Settings,
})

function Settings() {
  const { viewer } = useRouteContext({ from: '__root__' })
  const router = useRouter()
  const navigate = useNavigate()
  const logout = useServerFn(signOut)

  return (
    <Page crumbs={[{ label: 'Settings' }]}>
      <div className="space-y-10">
        <header className="space-y-2">
          <p className="cb-eyebrow">Settings</p>
          <h1 className="text-page-title">Mailbox and classifier</h1>
          <p className="text-lead text-secondary">Where job emails come from, and what reads them.</p>
        </header>

        <section>
          <h2 className="cb-section">Mailbox</h2>
          {viewer.mailbox ? (
            <MailboxSettings mailbox={viewer.mailbox} />
          ) : (
            <div className="cb-group cb-group__body space-y-3">
              <p className="text-meta text-secondary">
                No mailbox connected. Set IMAP_USER and IMAP_PASSWORD in .env and run <code>bun run serve</code>. See
                the README for Gmail app passwords and other providers.
              </p>
            </div>
          )}
        </section>

        <section>
          <h2 className="cb-section">Email classifier</h2>
          <ClassifierSettings classifier={viewer.classifier} />
        </section>

        <section>
          <h2 className="cb-section">Past emails</h2>
          <div className="cb-group">
            <div className="cb-row">
              <div className="cb-row__main">
                <p className="text-body font-medium">Import a Google Takeout file</p>
                <p className="cb-row__meta">For mail the sync can’t see, like another account.</p>
              </div>
              <Button render={<Link to="/import" />} className="cb-btn cb-btn--secondary">
                Import
              </Button>
            </div>
          </div>
        </section>

        <section>
          <h2 className="cb-section">Agents</h2>
          <div className="cb-group">
            <Link to="/agents" className="cb-row">
              <span className="cb-tile cb-tile--md cb-tile--agent">
                <PlugIcon />
              </span>
              <div className="cb-row__main">
                <p className="text-body font-medium">Connect Claude, Codex or Cursor</p>
                <p className="cb-row__meta">They keep your applications up to date over MCP.</p>
              </div>
            </Link>
          </div>
        </section>

        {viewer.passwordRequired && (
          <section>
            <h2 className="cb-section">This device</h2>
            <div className="cb-group">
              <div className="cb-row">
                <div className="cb-row__main">
                  <p className="text-body font-medium">Signed in</p>
                  <p className="cb-row__meta">With the password from APP_PASSWORD</p>
                </div>
                <Button
                  className="cb-btn cb-btn--secondary"
                  onClick={async () => {
                    await logout()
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

function MailboxSettings({ mailbox }: { mailbox: MailboxView }) {
  const router = useRouter()
  const sync = useServerFn(syncNow)
  const [syncing, setSyncing] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [changingDate, setChangingDate] = useState(false)
  const rescan = useServerFn(rescanMailbox)
  const [confirmingRescan, setConfirmingRescan] = useState(false)

  async function runRescan() {
    setSyncing(true)
    setMessage(null)
    try {
      const { result } = await rescan()
      setMessage(
        result === 'started'
          ? 'Rescanning from the start date. Applications found in email will reappear as it goes.'
          : result === 'busy'
            ? 'A check is running right now. Try again in a minute.'
            : 'Choose a start date first.',
      )
      setConfirmingRescan(false)
      await router.invalidate()
    } catch (error) {
      setMessage(errorMessage(error))
    } finally {
      setSyncing(false)
    }
  }

  async function runSync() {
    setSyncing(true)
    setMessage(null)
    try {
      const { step } = await sync()
      setMessage(
        step.kind === 'ran'
          ? `Checked ${step.fetched} new emails, ${step.matched} matched.${step.caughtUp ? '' : ' More to go; it continues in the background.'}`
          : step.kind === 'skipped'
            ? 'A check is already running in the background.'
            : step.kind === 'login_failed'
              ? 'The mail server refused the login.'
              : `Check failed: ${step.message}`,
      )
      await router.invalidate()
    } catch (error) {
      setMessage(errorMessage(error))
    } finally {
      setSyncing(false)
    }
  }

  return (
    <div className="space-y-4">
      <div className="cb-group">
        <div className="cb-conn">
          <div className="cb-conn__head">
            <span className="cb-tile cb-tile--closed">
              <MailIcon />
            </span>
            <div className="cb-row__main">
              <p className="text-body font-medium">{mailbox.user}</p>
              <p className="cb-row__meta">
                {mailbox.host} · {mailbox.folder}
                {mailbox.startDate ? ` · since ${formatDay(mailbox.startDate)}` : ''}
              </p>
            </div>
            {mailbox.status === 'login_failed' ? (
              <span className="cb-conn__status cb-conn__status--warning">
                <span className="cb-dot cb-dot--warning" />
                Login failed
              </span>
            ) : mailbox.startDate ? (
              <span className="cb-conn__status">
                <span className="cb-dot cb-dot--live" />
                {mailbox.caughtUp ? 'Up to date' : `Catching up ${Math.round(mailbox.progress * 100)}%`}
              </span>
            ) : null}
          </div>
          {mailbox.status === 'login_failed' ? (
            <div className="cb-conn__sub">
              <span role="alert">
                The server refused the login. Fix IMAP_USER or IMAP_PASSWORD in .env, then run{' '}
                <code>bun run serve</code>.
              </span>
            </div>
          ) : (
            <div className="cb-conn__sub">
              <span>
                {mailbox.scanned} emails checked · {mailbox.matched} matched
              </span>
              {mailbox.lastSyncedAt && (
                <span>
                  Last checked{' '}
                  {new Date(mailbox.lastSyncedAt).toLocaleString(undefined, {
                    month: 'short',
                    day: 'numeric',
                    hour: 'numeric',
                    minute: '2-digit',
                  })}
                </span>
              )}
            </div>
          )}
          {mailbox.lastError && mailbox.status === 'active' && (
            <p className="cb-help sm:ml-14">Last error: {mailbox.lastError}</p>
          )}
          {message && (
            <p className="text-meta text-body-2 mt-3 sm:ml-14" aria-live="polite">
              {message}
            </p>
          )}
          <div className="mt-3 flex flex-wrap gap-2 sm:ml-14">
            {mailbox.status === 'active' && mailbox.startDate && (
              <Button className="cb-btn cb-btn--secondary" disabled={syncing} onClick={() => void runSync()}>
                {syncing ? 'Checking…' : 'Check for new email'}
              </Button>
            )}
            {mailbox.status === 'active' && (
              <Button className="cb-btn cb-btn--ghost" onClick={() => setChangingDate((v) => !v)}>
                {mailbox.startDate ? 'Change start date' : 'Choose a start date'}
              </Button>
            )}
            {mailbox.status === 'active' && mailbox.startDate && !confirmingRescan && (
              <Button className="cb-btn cb-btn--ghost" onClick={() => setConfirmingRescan(true)}>
                Rescan from scratch
              </Button>
            )}
          </div>
          {confirmingRescan && (
            <div className="mt-3 space-y-3 sm:ml-14">
              <p className="cb-help">
                Removes the applications that were found in email, and everything email added to them, then reads your
                mailbox again from {mailbox.startDate ? formatDay(mailbox.startDate) : 'the start date'}. Applications
                you added by hand stay. Emails from a Takeout import need importing again.
              </p>
              <div className="flex flex-wrap gap-2">
                <Button className="cb-btn cb-btn--primary" disabled={syncing} onClick={() => void runRescan()}>
                  {syncing ? 'Starting…' : 'Remove and rescan'}
                </Button>
                <Button className="cb-btn cb-btn--ghost" onClick={() => setConfirmingRescan(false)}>
                  Keep everything
                </Button>
              </div>
            </div>
          )}
        </div>
      </div>
      {changingDate && <PickStartDate address={mailbox.user} submitLabel="Rescan from this date" />}
    </div>
  )
}

function ClassifierSettings({ classifier }: { classifier: Viewer['classifier'] }) {
  return (
    <div className="cb-group">
      <div className="cb-row">
        <span className="cb-tile cb-tile--md cb-tile--applied">
          <SendIcon />
        </span>
        <div className="cb-row__main">
          <p className="text-body font-medium">{classifier.kind === 'jev' ? 'Jev (TypeSafe)' : 'Keyword heuristic'}</p>
          <p className="cb-row__meta">
            {classifier.kind === 'jev'
              ? 'Reads each job email and decides what it means. Billed to your TypeSafe account.'
              : classifier.fallbackReason === 'no_api_key'
                ? 'Jev isn’t set up (TYPESAFE_API_KEY). The heuristic stores job emails but is too unsure to move applications on its own.'
                : 'Chosen with CLASSIFIER=heuristic. It stores job emails but is too unsure to move applications on its own.'}
          </p>
        </div>
      </div>
    </div>
  )
}
