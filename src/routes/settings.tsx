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
    <div className="space-y-6">
      <Link to="/" className="text-muted hover:text-ink text-sm">
        ← All applications
      </Link>
      <h1 className="font-serif text-3xl tracking-tight">Settings</h1>

      <section className="card space-y-3 p-5">
        <h2 className="font-serif text-xl">Gmail</h2>
        {!mailbox && (
          <>
            <p className="text-ink-soft text-sm">Not connected. Connect Gmail to track applications automatically.</p>
            <Button render={<a href="/auth/google/start?intent=gmail" />} className="btn-primary">
              Connect Gmail
            </Button>
          </>
        )}
        {mailbox && (
          <>
            <p className="text-ink-soft text-sm">
              <strong>{mailbox.address}</strong>
              {mailbox.startDate && <> · reading email since {formatDay(mailbox.startDate)}</>}
            </p>
            {mailbox.status === 'needs_reauth' ? (
              <div className="space-y-2">
                <p role="alert" className="text-peach-ink text-sm">
                  Google stopped letting us read this inbox (access was revoked or expired). Reconnect to keep syncing.
                </p>
                <Button render={<a href="/auth/google/start?intent=gmail" />} className="btn-primary">
                  Reconnect Gmail
                </Button>
              </div>
            ) : (
              <p className="text-muted text-sm">
                {mailbox.caughtUp ? 'Up to date' : `Catching up: ${Math.round(mailbox.progress * 100)}%`} ·{' '}
                {mailbox.scanned} emails checked · {mailbox.matched} matched
                {mailbox.lastSyncedAt && ` · last checked ${new Date(mailbox.lastSyncedAt).toLocaleString()}`}
              </p>
            )}
            {mailbox.lastError && mailbox.status === 'active' && (
              <p className="text-muted text-xs">Last error: {mailbox.lastError}</p>
            )}
            {message && (
              <p className="text-ink-soft text-sm" aria-live="polite">
                {message}
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              {mailbox.status === 'active' && mailbox.startDate && (
                <Button className="btn-ghost border-line border" disabled={syncing} onClick={() => void runSync()}>
                  {syncing ? 'Checking…' : 'Check for new email'}
                </Button>
              )}
              {!mailbox.startDate && (
                <Button render={<Link to="/onboarding" />} className="btn-primary">
                  Choose a start date
                </Button>
              )}
              <AlertDialog pendingAnnouncement="Disconnecting Gmail">
                <AlertDialogTrigger className="btn-ghost text-peach-ink">Disconnect Gmail</AlertDialogTrigger>
                <AlertDialogBackdrop className="dialog-backdrop" />
                <AlertDialogContent className="dialog card max-w-sm text-left">
                  <AlertDialogTitle className="font-serif text-2xl tracking-tight">Disconnect Gmail?</AlertDialogTitle>
                  <AlertDialogDescription className="text-ink-soft mt-1 text-sm">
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
                      <div className="mt-5 space-y-2">
                        {state.error !== undefined && state.error !== null && (
                          <p role="alert" className="text-peach-ink text-sm">
                            {errorMessage(state.error)}
                          </p>
                        )}
                        <div className="flex justify-end gap-2">
                          <AlertDialogClose className="btn-ghost">Stay connected</AlertDialogClose>
                          <button type="button" {...props} className="btn-danger">
                            {state.pending ? 'Disconnecting…' : 'Disconnect'}
                          </button>
                        </div>
                      </div>
                    )}
                  />
                </AlertDialogContent>
              </AlertDialog>
            </div>
          </>
        )}
      </section>

      <section className="card space-y-3 p-5">
        <h2 className="font-serif text-xl">Account</h2>
        <p className="text-ink-soft text-sm">
          Signed in as <strong>{viewer.user?.email}</strong>
        </p>
        <Button
          className="btn-ghost border-line border"
          onClick={async () => {
            await logout()
            await router.invalidate()
            await navigate({ to: '/signin' })
          }}
        >
          Sign out
        </Button>
      </section>
    </div>
  )
}
