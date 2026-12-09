import { Link, createFileRoute, useNavigate, useRouteContext, useRouter } from '@tanstack/react-router'
import { useServerFn } from '@tanstack/react-start'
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

import { formatDay } from '~/components/status'
import { MailIcon } from '~/components/ui/icons'
import { errorMessage } from '~/lib/form'
import { disconnectGmail, signOut, syncNow } from '~/server/account'

export const Route = createFileRoute('/settings')({
  component: Settings,
})

function Settings() {
  const { viewer } = useRouteContext({ from: '__root__' })
  const router = useRouter()
  const navigate = useNavigate()
  const sync = useServerFn(syncNow)
  const disconnect = useServerFn(disconnectGmail)
  const logout = useServerFn(signOut)
  const [syncing, setSyncing] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const mailbox = viewer.mailbox

  async function runSync() {
    setSyncing(true)
    setMessage(null)
    try {
      const { step } = await sync()
      setMessage(
        step.kind === 'ran'
          ? `Checked ${step.fetched} new emails, ${step.matched} matched.${step.caughtUp ? '' : ' More to go; it continues in the background.'}`
          : step.kind === 'skipped'
            ? 'A sync is already running in the background.'
            : step.kind === 'needs_reauth'
              ? 'Gmail access has expired. Reconnect below.'
              : `Sync failed: ${step.message}`,
      )
      await router.invalidate()
    } catch (error) {
      setMessage(errorMessage(error))
    } finally {
      setSyncing(false)
    }
  }

  return (
    <div className="space-y-10">
      <h1 className="text-page-title">Settings</h1>

      <section>
        <h2 className="cb-section">Gmail</h2>
        <div className="cb-group">
          {!mailbox ? (
            <div className="cb-conn">
              <div className="cb-conn__head">
                <span className="cb-tile cb-tile--closed">
                  <MailIcon />
                </span>
                <div className="cb-row__main">
                  <p className="cb-row__title">Not connected</p>
                  <p className="cb-row__meta">Connect Gmail to track applications automatically.</p>
                </div>
                <Button render={<a href="/auth/google/start?intent=gmail" />} className="cb-btn cb-btn--primary">
                  Connect Gmail
                </Button>
              </div>
            </div>
          ) : (
            <div className="cb-conn">
              <div className="cb-conn__head">
                <span className="cb-tile cb-tile--closed">
                  <MailIcon />
                </span>
                <div className="cb-row__main">
                  <p className="cb-row__title">{mailbox.address}</p>
                  <p className="cb-row__meta">
                    {mailbox.startDate ? `Reading email since ${formatDay(mailbox.startDate)}` : 'No start date yet'}
                  </p>
                </div>
                {mailbox.status === 'needs_reauth' ? (
                  <span className="cb-conn__status cb-conn__status--warning">
                    <span className="cb-dot cb-dot--warning" />
                    Needs reconnecting
                  </span>
                ) : (
                  <span className="cb-conn__status">
                    <span className="cb-dot cb-dot--live" />
                    {mailbox.caughtUp ? 'Up to date' : `Catching up ${Math.round(mailbox.progress * 100)}%`}
                  </span>
                )}
              </div>
              {mailbox.status === 'needs_reauth' ? (
                <div className="cb-conn__sub">
                  <span role="alert">
                    Google stopped letting us read this inbox (access was revoked or expired). Reconnect to keep
                    syncing.
                  </span>
                  <Button render={<a href="/auth/google/start?intent=gmail" />} className="cb-btn cb-btn--primary">
                    Reconnect Gmail
                  </Button>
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
                {!mailbox.startDate && (
                  <Button render={<Link to="/onboarding" />} className="cb-btn cb-btn--primary">
                    Choose a start date
                  </Button>
                )}
                <AlertDialog pendingAnnouncement="Disconnecting Gmail">
                  <AlertDialogTrigger className="cb-btn cb-btn--ghost">Disconnect Gmail</AlertDialogTrigger>
                  <AlertDialogBackdrop className="cb-backdrop" />
                  <AlertDialogContent className="cb-dialog cb-dialog--sm">
                    <AlertDialogTitle className="cb-dialog__title">Disconnect Gmail?</AlertDialogTitle>
                    <AlertDialogDescription className="cb-dialog__body">
                      We’ll stop reading your inbox and tell Google to revoke our access. Your applications stay.
                    </AlertDialogDescription>
                    <AlertDialogClose
                      value="confirm"
                      data-agent-confirm="Disconnects Gmail and revokes access"
                      action={async () => {
                        await disconnect()
                        await router.invalidate()
                      }}
                      render={(props, state) => (
                        <div className="mt-6 space-y-3">
                          {state.error !== undefined && state.error !== null && (
                            <p role="alert" className="cb-alert">
                              {errorMessage(state.error)}
                            </p>
                          )}
                          <div className="flex justify-end gap-2">
                            <AlertDialogClose className="cb-btn cb-btn--secondary">Stay connected</AlertDialogClose>
                            <button type="button" {...props} className="cb-btn cb-btn--final">
                              {state.pending ? 'Disconnecting…' : 'Disconnect'}
                            </button>
                          </div>
                        </div>
                      )}
                    />
                  </AlertDialogContent>
                </AlertDialog>
              </div>
            </div>
          )}
        </div>
      </section>

      <section>
        <h2 className="cb-section">Account</h2>
        <div className="cb-group">
          <div className="cb-row">
            <div className="cb-row__main">
              <p className="cb-row__title">{viewer.user?.email}</p>
              <p className="cb-row__meta">Signed in</p>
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
    </div>
  )
}
