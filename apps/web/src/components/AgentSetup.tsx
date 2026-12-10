import { Button } from '@ui-sdk/react/button'
import { useState } from 'react'
import type { ReactNode } from 'react'

import { CheckIcon, CopyIcon, PlugIcon } from './ui/icons'

type Client = 'claude-code' | 'claude-desktop' | 'codex' | 'cursor' | 'general'

const json = (value: unknown) => JSON.stringify(value, null, 2)

type Setup = { title: string; lead?: string; snippet: string; after?: ReactNode }

const CLIENTS: ReadonlyArray<{
  value: Client
  name: string
  meta: string
  tile: 'agent' | 'ink' | 'outline'
  initial: string
}> = [
  { value: 'claude-code', name: 'Claude Code', meta: 'One command in your terminal.', tile: 'agent', initial: 'C' },
  {
    value: 'claude-desktop',
    name: 'Claude Desktop',
    meta: 'A local bridge, since custom connectors can’t reach your tailnet.',
    tile: 'agent',
    initial: 'C',
  },
  { value: 'codex', name: 'Codex', meta: 'Add it to ~/.codex/config.toml.', tile: 'ink', initial: 'X' },
  { value: 'cursor', name: 'Cursor', meta: 'Add it to ~/.cursor/mcp.json.', tile: 'ink', initial: 'U' },
  {
    value: 'general',
    name: 'Any MCP client',
    meta: 'Streamable HTTP with a bearer token.',
    tile: 'outline',
    initial: '',
  },
]

function setupFor(client: Client, endpoint: string, bearer: string): Setup {
  switch (client) {
    case 'claude-code':
      return {
        title: 'Claude Code',
        snippet: `claude mcp add --transport http --scope user job-tracker ${endpoint} --header "Authorization: ${bearer}"`,
        after: (
          <>
            Then run <code>claude mcp list</code> to check it’s connected.
          </>
        ),
      }
    case 'claude-desktop':
      return {
        title: 'Claude Desktop',
        lead: 'In Settings → Developer → Edit Config, add this to claude_desktop_config.json:',
        snippet: json({
          mcpServers: {
            'job-tracker': {
              command: 'npx',
              args: ['-y', 'mcp-remote', endpoint, '--header', 'Authorization:${TRACKER_TOKEN}'],
              env: { TRACKER_TOKEN: bearer },
            },
          },
        }),
        after:
          'Then restart Claude Desktop. It needs Node: custom connectors run on Anthropic’s servers, which can’t reach your tailnet, so the mcp-remote bridge connects from your computer instead.',
      }
    case 'codex':
      return {
        title: 'Codex',
        lead: 'Add to ~/.codex/config.toml:',
        snippet: `[mcp_servers.job-tracker]\nurl = "${endpoint}"\nhttp_headers = { Authorization = "${bearer}" }`,
        after: (
          <>
            Then run <code>/mcp</code> in Codex to check it’s connected.
          </>
        ),
      }
    case 'cursor':
      return {
        title: 'Cursor',
        lead: 'Add to ~/.cursor/mcp.json:',
        snippet: json({ mcpServers: { 'job-tracker': { url: endpoint, headers: { Authorization: bearer } } } }),
      }
    case 'general':
      return {
        title: 'Any MCP client',
        lead: 'Connect over Streamable HTTP with this header:',
        snippet: `Authorization: ${bearer}`,
      }
  }
}

/**
 * The MCP server URL, then one connection row per client with its
 * copy-paste setup. Shows a `<token>` placeholder until a token has just
 * been created, then fills that token in.
 */
export function AgentSetup({ endpoint, token }: { endpoint: string; token: string | null }) {
  const [open, setOpen] = useState<Client | null>(null)
  const bearer = `Bearer ${token ?? '<token>'}`
  return (
    <section aria-label="Connections" className="cb-group">
      <div className="cb-conn">
        <div className="cb-conn__head">
          <span className="cb-tile cb-tile--outline">
            <PlugIcon />
          </span>
          <div className="cb-row__main">
            <p className="text-body font-medium">Server URL</p>
            <p className="cb-row__meta">
              <code>{endpoint}</code>
            </p>
          </div>
          <CopyButton text={endpoint} label="Copy server URL" visible="Copy URL" />
        </div>
      </div>
      {CLIENTS.map((c) => {
        const expanded = open === c.value
        const panel = `setup-${c.value}`
        return (
          <div key={c.value} className="cb-conn">
            <div className="cb-conn__head">
              <span className={`cb-tile cb-tile--${c.tile}`} aria-hidden="true">
                {c.initial || <PlugIcon />}
              </span>
              <div className="cb-row__main">
                <p className="text-body font-medium">{c.name}</p>
                <p className="cb-row__meta">{c.meta}</p>
              </div>
              <Button
                className="cb-btn cb-btn--secondary"
                aria-expanded={expanded}
                aria-controls={panel}
                aria-label={`${expanded ? 'Hide' : 'Show'} ${c.name} setup`}
                onClick={() => setOpen(expanded ? null : c.value)}
              >
                {expanded ? 'Hide' : 'Set up'}
              </Button>
            </div>
            {expanded && (
              <div id={panel} className="cb-conn__panel">
                <Step {...setupFor(c.value, endpoint, bearer)} />
                {!token && (
                  <p className="text-meta text-secondary">
                    Replace <code>&lt;token&gt;</code> with a token you create below, or create one and it’s filled in
                    here.
                  </p>
                )}
              </div>
            )}
          </div>
        )
      })}
    </section>
  )
}

function Step({ title, lead, snippet, after }: Setup) {
  return (
    <div className="space-y-2">
      {lead && <p className="text-meta text-secondary">{lead}</p>}
      <div className={snippet.includes('\n') ? 'cb-snippet cb-snippet--block' : 'cb-snippet'}>
        <pre className="cb-code">{snippet}</pre>
        <CopyButton text={snippet} label={`Copy ${title} setup`} className="cb-snippet__copy" />
      </div>
      {after && <p className="text-meta text-secondary">{after}</p>}
    </div>
  )
}

function CopyButton({
  text,
  label,
  className = '',
  visible,
}: {
  text: string
  label: string
  className?: string
  /** Shows this text beside the icon instead of an icon-only button. */
  visible?: string
}) {
  const [copied, setCopied] = useState<string | null>(null)

  async function copy() {
    await navigator.clipboard.writeText(text)
    setCopied(text)
  }

  return (
    <Button
      className={`cb-btn cb-btn--secondary ${visible ? '' : 'cb-btn--icon'} ${className}`}
      aria-label={copied === text ? 'Copied' : label}
      title={copied === text ? 'Copied' : label}
      onClick={() => void copy()}
    >
      {copied === text ? <CheckIcon /> : <CopyIcon />}
      {visible && (copied === text ? 'Copied' : visible)}
    </Button>
  )
}
