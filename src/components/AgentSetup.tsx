import { Button } from '@ui-sdk/react/button'
import { useState } from 'react'

import { StatusPicker } from './status'
import { CheckIcon, CopyIcon } from './ui/icons'

type Client = 'general' | 'claude' | 'codex' | 'cursor'

const CLIENTS: ReadonlyArray<{ value: Client; label: string }> = [
  { value: 'general', label: 'General' },
  { value: 'claude', label: 'Claude' },
  { value: 'codex', label: 'Codex' },
  { value: 'cursor', label: 'Cursor' },
]

const json = (value: unknown) => JSON.stringify(value, null, 2)

/**
 * The MCP server URL and copy-paste setup for each client. Shows a `<token>`
 * placeholder until a token has just been created, then fills that token in.
 */
export function AgentSetup({ endpoint, token }: { endpoint: string; token: string | null }) {
  const [client, setClient] = useState<Client>('claude')
  const bearer = `Bearer ${token ?? '<token>'}`
  return (
    <div className="cb-group">
      <div className="cb-endpoint">
        <div className="cb-endpoint__main">
          <p className="cb-row__title">Server URL</p>
          <p className="cb-row__meta">Agents send a token you create below.</p>
        </div>
        <div className="cb-endpoint__url">
          <code>{endpoint}</code>
          <CopyButton text={endpoint} label="Copy server URL" />
        </div>
      </div>
      <div className="cb-group__body space-y-4">
        <StatusPicker label="Agent" options={CLIENTS} value={client} onValueChange={setClient} />
        {client === 'general' && (
          <Step
            title="Any MCP client"
            lead="Connect over Streamable HTTP with this header:"
            snippet={`Authorization: ${bearer}`}
          />
        )}
        {client === 'claude' && (
          <>
            <Step
              title="Claude Code"
              snippet={`claude mcp add --transport http --scope user job-tracker ${endpoint} --header "Authorization: ${bearer}"`}
              after={
                <>
                  Then run <code>claude mcp list</code> to check it’s connected.
                </>
              }
            />
            <Step
              title="Claude Desktop"
              lead="In Settings → Developer → Edit Config, add this to claude_desktop_config.json:"
              snippet={json({
                mcpServers: {
                  'job-tracker': {
                    command: 'npx',
                    args: ['-y', 'mcp-remote', endpoint, '--header', 'Authorization:${TRACKER_TOKEN}'],
                    env: { TRACKER_TOKEN: bearer },
                  },
                },
              })}
              after="Then restart Claude Desktop. It needs Node: custom connectors run on Anthropic’s servers, which can’t reach your tailnet, so the mcp-remote bridge connects from your computer instead."
            />
          </>
        )}
        {client === 'codex' && (
          <Step
            title="Codex"
            lead="Add to ~/.codex/config.toml:"
            snippet={`[mcp_servers.job-tracker]\nurl = "${endpoint}"\nhttp_headers = { Authorization = "${bearer}" }`}
            after={
              <>
                Then run <code>/mcp</code> in Codex to check it’s connected.
              </>
            }
          />
        )}
        {client === 'cursor' && (
          <Step
            title="Cursor"
            lead="Add to ~/.cursor/mcp.json:"
            snippet={json({ mcpServers: { 'job-tracker': { url: endpoint, headers: { Authorization: bearer } } } })}
          />
        )}
        {!token && (
          <p className="text-meta text-secondary">
            Replace <code>&lt;token&gt;</code> with a token you create below, or create one and it’s filled in here.
          </p>
        )}
      </div>
    </div>
  )
}

function Step({
  title,
  lead,
  snippet,
  after,
}: {
  title: string
  lead?: string
  snippet: string
  after?: React.ReactNode
}) {
  return (
    <div className="space-y-2">
      <p className="cb-row__title">{title}</p>
      {lead && <p className="text-meta text-secondary">{lead}</p>}
      <div className={snippet.includes('\n') ? 'cb-snippet cb-snippet--block' : 'cb-snippet'}>
        <pre className="cb-code">{snippet}</pre>
        <CopyButton text={snippet} label={`Copy ${title} setup`} className="cb-snippet__copy" />
      </div>
      {after && <p className="text-meta text-secondary">{after}</p>}
    </div>
  )
}

function CopyButton({ text, label, className = '' }: { text: string; label: string; className?: string }) {
  const [copied, setCopied] = useState<string | null>(null)

  async function copy() {
    await navigator.clipboard.writeText(text)
    setCopied(text)
  }

  return (
    <Button
      className={`cb-btn cb-btn--secondary cb-btn--icon ${className}`}
      aria-label={copied === text ? 'Copied' : label}
      title={copied === text ? 'Copied' : label}
      onClick={() => void copy()}
    >
      {copied === text ? <CheckIcon /> : <CopyIcon />}
    </Button>
  )
}
