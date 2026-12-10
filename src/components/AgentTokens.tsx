import { useRouter } from '@tanstack/react-router'
import { useServerFn } from '@tanstack/react-start'
import { Button } from '@ui-sdk/react/button'
import { useState, useSyncExternalStore } from 'react'

import type { AgentToken } from '~/domain/models'
import { errorMessage } from '~/lib/form'
import { createAgentToken, revokeAgentToken } from '~/server/agents'

import { formatDay } from './status'
import { TextField } from './ui/fields'
import { LockIcon } from './ui/icons'

/** The page's origin never changes while it's open. */
const noSubscription = () => () => {}

/**
 * Settings → Agents: the MCP endpoint and the tokens that unlock it. A new
 * token is shown once, with the command that adds it to Claude Code; after
 * that only its last four characters are known.
 */
export function AgentTokens({ tokens }: { tokens: Array<AgentToken> }) {
  const router = useRouter()
  const create = useServerFn(createAgentToken)
  const revoke = useServerFn(revokeAgentToken)
  const [name, setName] = useState('')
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
      const result = await create({ data: { name } })
      setCreated({ name: result.name, token: result.token })
      setName('')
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
      await revoke({ data: { id } })
      await router.invalidate()
    } catch (error_) {
      setError(errorMessage(error_))
    }
  }

  return (
    <div className="space-y-4">
      <div className="cb-group cb-group__body space-y-3">
        <p className="text-meta text-secondary">
          Let AI agents like Claude Code read and update your tracker over MCP. They can list and edit applications,
          change statuses and add interview rounds, but can’t delete anything. Each agent needs its own token.
        </p>
        <p className="text-meta">
          Server URL: <code>{endpoint}</code>
        </p>
        <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => void submit(e)}>
          <TextField
            className="min-w-56 flex-1"
            label="Token name"
            placeholder="Claude Code on my laptop"
            value={name}
            onChange={(e) => setName(e.currentTarget.value)}
            required
          />
          <Button
            type="submit"
            className="cb-btn cb-btn--primary"
            disabled={busy || !name.trim()}
            data-agent-confirm="Create an agent token that can edit your tracker"
          >
            {busy ? 'Creating…' : 'Create token'}
          </Button>
        </form>
        {error && (
          <p className="cb-error" role="alert">
            {error}
          </p>
        )}
      </div>

      {created && (
        <div className="cb-group cb-group__body space-y-3" aria-live="polite">
          <p className="cb-row__title">Token for “{created.name}”</p>
          <p className="cb-alert">Copy it now. It won’t be shown again; if you lose it, revoke it and make another.</p>
          <pre className="cb-code">{created.token}</pre>
          <p className="text-meta text-secondary">Add it to Claude Code:</p>
          <pre className="cb-code">{`claude mcp add --transport http --scope user job-tracker ${endpoint} --header "Authorization: Bearer ${created.token}"`}</pre>
          <p className="text-meta text-secondary">
            Other agents: point them at the server URL with the header <code>Authorization: Bearer &lt;token&gt;</code>.
            The README covers Claude Desktop.
          </p>
          <Button className="cb-btn cb-btn--ghost" onClick={() => setCreated(null)}>
            Done
          </Button>
        </div>
      )}

      {tokens.length > 0 && (
        <div className="cb-group">
          {tokens.map((token) => (
            <div key={token.id} className="cb-row">
              <span className="cb-tile cb-tile--md cb-tile--closed">
                <LockIcon />
              </span>
              <div className="cb-row__main">
                <p className="cb-row__title">{token.name}</p>
                <p className="cb-row__meta">
                  …{token.hint} · created {formatDay(token.createdAt)} ·{' '}
                  {token.lastUsedAt ? `last used ${formatDay(token.lastUsedAt)}` : 'never used'}
                </p>
              </div>
              <Button
                className="cb-btn cb-btn--secondary"
                aria-label={`Revoke ${token.name}`}
                data-agent-confirm={`Revoke the agent token “${token.name}”`}
                onClick={() => void remove(token.id)}
              >
                Revoke
              </Button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
