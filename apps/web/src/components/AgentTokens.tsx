import type { AgentToken } from '@job-tracker/contracts/models'
import type { TokenAccess } from '@job-tracker/contracts/types'
import { useRouter } from '@tanstack/react-router'
import { Button } from '@ui-sdk/react/button'
import { useState, useSyncExternalStore } from 'react'

import { api } from '~/lib/api'
import { errorMessage } from '~/lib/form'

import { AgentSetup } from './AgentSetup'
import { formatDay } from './status'
import { SelectField, TextField } from './ui/fields'
import { LockIcon } from './ui/icons'

/** The page's origin never changes while it's open. */
const ACCESS_OPTIONS: ReadonlyArray<{ value: TokenAccess; label: string }> = [
  { value: 'agent', label: 'Agent: read and edit' },
  { value: 'full', label: 'Device: everything' },
]

const noSubscription = () => () => {}

/**
 * The Agents page: the MCP endpoint, setup for each client, and the tokens
 * that unlock it. A new token is shown once and filled into the setup; after
 * that only its last four characters are known.
 */
export function AgentTokens({ tokens }: { tokens: ReadonlyArray<AgentToken> }) {
  const router = useRouter()
  const [name, setName] = useState('')
  const [access, setAccess] = useState<TokenAccess>('agent')
  const [created, setCreated] = useState<{ name: string; token: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // The URL agents use is wherever you're reading this page from: your tailnet name, behind `tailscale serve`.
  const endpoint = useSyncExternalStore(
    noSubscription,
    () => `${window.location.origin}/mcp`,
    () => '/mcp',
  )

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const result = await api((c) => c.tokens.create({ payload: { name, access, client: 'other' } }))
      setCreated({ name: result.name, token: result.token })
      setName('')
      setAccess('agent')
      await router.invalidate()
    } catch (error_) {
      setError(errorMessage(error_))
    } finally {
      setBusy(false)
    }
  }

  async function remove(id: string) {
    setError(null)
    try {
      await api((c) => c.tokens.revoke({ params: { id } }))
      await router.invalidate()
    } catch (error_) {
      setError(errorMessage(error_))
    }
  }

  return (
    <div className="space-y-12">
      <AgentSetup endpoint={endpoint} token={created?.token ?? null} />

      <section aria-labelledby="tokens-heading" className="space-y-4">
        <div className="space-y-1">
          <h2 id="tokens-heading" className="cb-section mb-0">
            Tokens <span className="cb-section__count">{tokens.length}</span>
          </h2>
          <p className="text-body text-secondary">
            Each agent needs its own token. An agent token can list and edit applications, change statuses and add
            interview rounds, but can’t delete anything. A device token, for your own phone app or scripts on the HTTP
            API, can do everything this site can.
          </p>
        </div>
        <div className="cb-group">
          <form className="cb-conn flex flex-wrap items-end gap-2" onSubmit={(e) => void submit(e)}>
            <TextField
              className="min-w-56 flex-1"
              label="Token name"
              placeholder="Claude Code on my laptop"
              value={name}
              onChange={(e) => setName(e.currentTarget.value)}
              required
            />
            <SelectField
              className="min-w-48"
              label="Access"
              items={ACCESS_OPTIONS}
              value={access}
              onValueChange={setAccess}
            />
            <Button
              type="submit"
              className="cb-btn cb-btn--primary"
              disabled={busy || !name.trim()}
              data-agent-confirm="Create an agent token that can edit your tracker"
            >
              {busy ? 'Creating…' : 'Create token'}
            </Button>
            {error && (
              <p className="cb-error basis-full" role="alert">
                {error}
              </p>
            )}
          </form>

          {created && (
            <div className="cb-conn space-y-3" aria-live="polite">
              <p className="text-body font-medium">Token for “{created.name}”</p>
              <p className="cb-alert">
                Copy it now. It won’t be shown again; if you lose it, revoke it and make another.
              </p>
              <pre className="cb-code">{created.token}</pre>
              <p className="text-meta text-secondary">It’s filled into the setup above, ready to copy.</p>
              <Button className="cb-btn cb-btn--ghost" onClick={() => setCreated(null)}>
                Done
              </Button>
            </div>
          )}

          {tokens.map((token) => (
            <div key={token.id} className="cb-conn">
              <div className="cb-conn__head">
                <span className="cb-tile cb-tile--md cb-tile--closed">
                  <LockIcon />
                </span>
                <div className="cb-row__main">
                  <p className="text-body font-medium">{token.name}</p>
                  <p className="cb-row__meta">
                    …{token.hint} · {token.access === 'full' ? 'device' : 'agent'} · created{' '}
                    {formatDay(token.createdAt)} ·{' '}
                    {token.lastUsedAt ? `used ${formatDay(token.lastUsedAt)}` : 'never used'}
                  </p>
                </div>
                {token.lastUsedAt && (
                  <span className="cb-conn__status">
                    <span className="cb-dot cb-dot--live" />
                    Connected
                  </span>
                )}
                <Button
                  className="cb-btn cb-btn--ghost"
                  aria-label={`Revoke ${token.name}`}
                  data-agent-confirm={`Revoke the agent token “${token.name}”`}
                  onClick={() => void remove(token.id)}
                >
                  Revoke
                </Button>
              </div>
            </div>
          ))}
        </div>
      </section>

      <p className="text-body text-secondary border-divider border-t pt-5">
        A token reaches your applications and nothing else. Agents never send email as you, and only you can delete.
      </p>
    </div>
  )
}
