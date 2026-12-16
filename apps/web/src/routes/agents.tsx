import type { AgentRules, AgentRun, AgentToken } from '@job-tracker/contracts/models'
import { AGENT_JOB_LABELS } from '@job-tracker/contracts/types'
import type { AgentClient, TokenAccess } from '@job-tracker/contracts/types'
import { applicationsAsText } from '@job-tracker/domain/applications'
import { ago } from '@job-tracker/domain/format'
import { createFileRoute, useRouter } from '@tanstack/react-router'
import { Button } from '@ui-sdk/react/button'
import { Slider, SliderControl, SliderIndicator, SliderThumb, SliderTrack } from '@ui-sdk/react/slider'
import { useState, useSyncExternalStore } from 'react'
import type { FormEvent } from 'react'

import { APP_NAME } from '~/brand'
import { AgentMark } from '~/components/Actor'
import { runLine } from '~/components/AgentJobs'
import { AgentSetup } from '~/components/AgentSetup'
import { PairingCode } from '~/components/PairingCode'
import { Page, useNowDate } from '~/components/Shell'
import { CopyButton } from '~/components/ui/CopyButton'
import { TextField } from '~/components/ui/fields'
import { LockIcon, NoteIcon, PlugIcon } from '~/components/ui/icons'
import { SwitchRow } from '~/components/ui/SwitchRow'
import { api } from '~/lib/api'
import { errorMessage, formText } from '~/lib/form'
import { usePreferences } from '~/lib/preferences'
import { useRootData } from '~/lib/root'
import { useSyncedState } from '~/lib/useSyncedState'

export const Route = createFileRoute('/agents')({
  loader: async () => {
    const [preferences, runs] = await Promise.all([
      api((c) => c.account.preferences()),
      api((c) => c.agent.runs({ query: {} })),
    ])
    return { preferences, runs }
  },
  component: Agents,
})

const noSubscription = () => () => {}

/** The URL agents use is wherever you're reading this page from (your tailnet name, behind `tailscale serve`). */
const useMcpUrl = () =>
  useSyncExternalStore(
    noSubscription,
    () => `${window.location.origin}/mcp`,
    () => '/mcp',
  )

type Connectable = 'claude' | 'chatgpt' | 'other' | 'device'

const CLIENT_ROWS: ReadonlyArray<{ key: Connectable; client: AgentClient; name: string; how: string }> = [
  {
    key: 'claude',
    client: 'claude',
    name: 'Claude',
    how: 'Add this URL in Claude as a custom connector, or run one command in Claude Code.',
  },
  { key: 'chatgpt', client: 'chatgpt', name: 'ChatGPT', how: 'Add it under Settings › Connectors in ChatGPT.' },
  { key: 'other', client: 'other', name: 'Any MCP client', how: 'Claude Code, Cursor, Codex, or an agent you built.' },
]

/** What a token may do, in words. */
const scopes = (access: TokenAccess) =>
  access === 'agent' ? 'Read, update, ask questions' : 'Everything this site can do, including deletes'

const RULES: ReadonlyArray<{ key: keyof AgentRules & string; label: string; note: string }> = [
  { key: 'logApplications', label: 'Log new applications', note: 'From application receipts' },
  { key: 'markRejections', label: 'Mark rejections', note: 'From rejection emails' },
  { key: 'addInterviews', label: 'Add interview rounds', note: 'From invites and calendar holds' },
  { key: 'markOffers', label: 'Mark offers', note: 'Off by default, so you confirm offers' },
]

function Agents() {
  const { preferences: saved, runs } = Route.useLoaderData()
  const { apps, tokens, agent } = useRootData()
  const { preferences, update, error } = usePreferences(saved)
  const now = useNowDate()
  const mcpUrl = useMcpUrl()
  const [adding, setAdding] = useState<Connectable | null>(null)
  const [created, setCreated] = useState<{ name: string; token: string; device: boolean } | null>(null)
  const rules = preferences.agents
  const builtin = preferences.builtinAgent
  const setRule = (key: keyof AgentRules, value: boolean | number) =>
    void update((p) => ({ ...p, agents: { ...p.agents, [key]: value } }))

  const tokensFor = (key: Connectable) =>
    tokens.filter((t) => (key === 'device' ? t.access === 'full' : t.access === 'agent' && t.client === key))

  return (
    <Page crumbs={[{ label: 'Agents' }]}>
      <div className="space-y-12">
        <header className="space-y-2">
          <p className="cb-eyebrow">Agents</p>
          <h1 className="text-page-title">Connect the agents you already use</h1>
          <p className="text-lead text-secondary max-w-xl">
            They keep your applications up to date over MCP, with their own tools. It’s optional: {APP_NAME}’s own agent
            works without any of them.
          </p>
        </header>

        <section aria-label="Agent apps" className="space-y-3">
          <div className="cb-group">
            {CLIENT_ROWS.map((row) => (
              <ClientRow
                key={row.key}
                row={row}
                tokens={tokensFor(row.key)}
                mcpUrl={mcpUrl}
                now={now}
                adding={adding === row.key}
                onAdd={() => setAdding(adding === row.key ? null : row.key)}
                onCreated={(t) => {
                  setCreated(t)
                  setAdding(null)
                }}
              />
            ))}
            <ClientRow
              row={{
                key: 'device',
                client: 'other',
                name: 'Your devices',
                how: 'The phone app, or scripts on the HTTP API. They can do everything this site can.',
              }}
              tokens={tokensFor('device')}
              mcpUrl={null}
              now={now}
              adding={adding === 'device'}
              onAdd={() => setAdding(adding === 'device' ? null : 'device')}
              onCreated={(t) => {
                setCreated(t)
                setAdding(null)
              }}
            />
            <div className="cb-conn">
              <div className="cb-conn__head">
                <span className="cb-tile cb-tile--outline" aria-hidden="true">
                  <NoteIcon />
                </span>
                <div className="cb-row__main">
                  <p className="text-body font-medium">Copy for any AI</p>
                  <p className="cb-row__meta">Paste your applications into any chat as text.</p>
                </div>
                <CopyButton
                  text={() => applicationsAsText(apps, new Date())}
                  label="Copy all applications as text"
                  visible="Copy"
                />
              </div>
            </div>
          </div>

          {created && (
            <div className="cb-group cb-group__body space-y-3" aria-live="polite">
              <p className="text-body font-medium">Token for “{created.name}”</p>
              <p className="cb-alert">
                Copy it now. It won’t be shown again; if you lose it, revoke it and make another.
              </p>
              <div className="cb-snippet">
                <pre className="cb-code">{created.token}</pre>
                <CopyButton
                  text={created.token}
                  label="Copy the new token"
                  className="cb-btn cb-btn--secondary cb-snippet__copy"
                />
              </div>
              {created.device ? (
                <PairingCode token={created.token} />
              ) : (
                <p className="text-meta text-secondary">It’s filled into the setup below, ready to copy.</p>
              )}
              <Button className="cb-btn cb-btn--ghost" onClick={() => setCreated(null)}>
                Done
              </Button>
            </div>
          )}

          <details className="cb-disclosure" open={created !== null}>
            <summary>Setup for Claude Code, Claude Desktop, Codex and Cursor</summary>
            <AgentSetup endpoint={mcpUrl} token={created?.token ?? null} />
          </details>
        </section>

        <BuiltinAgent
          available={agent.available}
          reason={agent.reason}
          model={agent.model}
          running={agent.running !== null}
          rules={builtin}
          runs={runs}
          now={now}
          onRule={(key, value) => void update((p) => ({ ...p, builtinAgent: { ...p.builtinAgent, [key]: value } }))}
        />

        <section aria-labelledby="rules-heading" className="space-y-3">
          <div>
            <h2 id="rules-heading" className="cb-section mb-1">
              What agents can do on their own
            </h2>
            <p className="text-body text-secondary">
              Below the confidence you set, a change becomes a question instead.
            </p>
          </div>
          <div className="cb-group">
            <Confidence value={rules.minConfidence} onCommit={(v) => setRule('minConfidence', v)} />
            {RULES.map((r) => (
              <SwitchRow
                key={r.key}
                label={r.label}
                note={r.note}
                checked={Boolean(rules[r.key])}
                onCheckedChange={(v) => setRule(r.key, v)}
              />
            ))}
            <SwitchRow label="Withdraw applications" note="Only you can do this" checked={false} locked />
          </div>
        </section>

        <section aria-labelledby="ask-heading" className="space-y-3">
          <div>
            <h2 id="ask-heading" className="cb-section mb-1">
              When an agent isn’t sure, ask me
            </h2>
            <p className="text-body text-secondary">Answer in either place and the other clears.</p>
          </div>
          <div className="cb-group">
            <SwitchRow
              label="In the agent’s own chat"
              note="Claude or ChatGPT asks you where you already are"
              checked={rules.askInChat}
              onCheckedChange={(v) => setRule('askInChat', v)}
            />
            <SwitchRow
              label={`In ${APP_NAME}`}
              note="Shows under Needs you on Home"
              checked={rules.askHere}
              onCheckedChange={(v) => setRule('askHere', v)}
            />
          </div>
          {error && (
            <p role="alert" className="cb-alert">
              {error}
            </p>
          )}
        </section>

        <p className="text-body text-secondary border-divider border-t pt-5">
          An agent’s token reaches your applications and nothing else. Agents never send email as you, and only you can
          delete.
        </p>
      </div>
    </Page>
  )
}

/** One agent app: how to connect it, its tokens, and a form for another. */
function ClientRow({
  row,
  tokens,
  mcpUrl,
  now,
  adding,
  onAdd,
  onCreated,
}: {
  row: { key: Connectable; client: AgentClient; name: string; how: string }
  tokens: ReadonlyArray<AgentToken>
  mcpUrl: string | null
  now: Date | null
  adding: boolean
  onAdd: () => void
  onCreated: (created: { name: string; token: string; device: boolean }) => void
}) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const device = row.key === 'device'

  async function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const name = formText(new FormData(e.currentTarget), 'tokenName')
    setBusy(true)
    setError(null)
    try {
      const result = await api((c) =>
        c.tokens.create({
          payload: {
            name,
            access: device ? 'full' : 'agent',
            client: row.key === 'claude' || row.key === 'chatgpt' ? row.key : 'other',
          },
        }),
      )
      onCreated({ name: result.name, token: result.token, device })
      await router.invalidate()
    } catch (error_) {
      setError(errorMessage(error_))
    } finally {
      setBusy(false)
    }
  }

  async function revoke(token: AgentToken) {
    setError(null)
    try {
      await api((c) => c.tokens.revoke({ params: { id: token.id } }))
      await router.invalidate()
    } catch (error_) {
      setError(errorMessage(error_))
    }
  }

  return (
    <div className="cb-conn scroll-mt-6" id={row.key}>
      <div className="cb-conn__head">
        {device ? (
          <span className="cb-tile cb-tile--closed" aria-hidden="true">
            <LockIcon />
          </span>
        ) : row.key === 'other' ? (
          <span className="cb-tile cb-tile--outline" aria-hidden="true">
            <PlugIcon />
          </span>
        ) : (
          <AgentMark client={row.client} size="lg" />
        )}
        <div className="cb-row__main">
          <p className="text-body font-medium">{row.name}</p>
          <p className="cb-row__meta">{row.how}</p>
        </div>
        {tokens.length > 0 && (
          <span className="cb-conn__status">
            <span className="cb-dot cb-dot--live" />
            {tokens.length} connected
          </span>
        )}
        {mcpUrl && <CopyButton text={mcpUrl} label={`Copy the MCP URL for ${row.name}`} visible="Copy URL" />}
        <Button
          className="cb-btn cb-btn--secondary"
          aria-expanded={adding}
          aria-label={`${tokens.length > 0 ? 'Add another' : 'Connect'} ${device ? 'device' : row.name}`}
          onClick={onAdd}
        >
          {tokens.length > 0 ? 'Add another' : 'Connect'}
        </Button>
      </div>
      {tokens.length > 0 && (
        <ul className="cb-tokens">
          {tokens.map((t) => (
            <li key={t.id} className="cb-token">
              <div className="cb-row__main">
                <p className="text-body font-medium">{t.name}</p>
                <p className="cb-row__meta">
                  {scopes(t.access)} · …{t.hint} ·{' '}
                  {t.lastUsedAt && now ? `used ${ago(t.lastUsedAt, now)}` : 'not used yet'}
                </p>
              </div>
              <Button
                className="cb-btn cb-btn--ghost"
                aria-label={`Revoke ${t.name}`}
                data-agent-confirm={`Revoke the token “${t.name}”`}
                onClick={() => void revoke(t)}
              >
                Revoke
              </Button>
            </li>
          ))}
        </ul>
      )}
      {adding && (
        <form className="cb-conn__panel flex flex-wrap items-end gap-2" onSubmit={(e) => void create(e)}>
          <TextField
            className="min-w-56 flex-1"
            label={device ? 'Device name' : `Name this ${row.name} token`}
            name="tokenName"
            placeholder={device ? 'My phone' : row.key === 'other' ? 'Cursor on my laptop' : `${row.name} on my Mac`}
            required
          />
          <Button
            type="submit"
            className="cb-btn cb-btn--primary"
            disabled={busy}
            data-agent-confirm="Create a token that can edit your tracker"
          >
            {busy ? 'Creating…' : 'Create token'}
          </Button>
        </form>
      )}
      {error && (
        <p role="alert" className="cb-error mt-2">
          {error}
        </p>
      )}
    </div>
  )
}

/** 50–100%: below it, an agent's change becomes a question. Saved when you let go. */
function Confidence({ value, onCommit }: { value: number; onCommit: (value: number) => void }) {
  const [shown, setShown] = useSyncedState(Math.round(value * 100))
  return (
    <div className="cb-row cb-confidence">
      <div className="flex w-full flex-col gap-3">
        <div className="flex items-center justify-between">
          <p className="text-body font-medium" id="confidence-label">
            Minimum confidence
          </p>
          <span className="cb-confidence__value">{shown}%</span>
        </div>
        <Slider
          value={shown}
          min={50}
          max={100}
          step={1}
          onValueChange={(v) => setShown(typeof v === 'number' ? v : (v[0] ?? shown))}
          onValueCommit={(v) => onCommit((typeof v === 'number' ? v : (v[0] ?? shown)) / 100)}
          className="cb-slider"
        >
          <SliderControl className="cb-slider__control">
            <SliderTrack className="cb-slider__track">
              <SliderIndicator className="cb-slider__indicator" />
              <SliderThumb className="cb-slider__thumb" aria-labelledby="confidence-label" />
            </SliderTrack>
          </SliderControl>
        </Slider>
      </div>
    </div>
  )
}

/** Callback's own agent: whether it can run, which jobs it starts by itself, and what it did. */
function BuiltinAgent({
  available,
  reason,
  model,
  running,
  rules,
  runs,
  now,
  onRule,
}: {
  available: boolean
  reason: string | null
  model: string
  running: boolean
  rules: { enabled: boolean; prepNotes: boolean; feedbackRequests: boolean; followUps: boolean }
  runs: ReadonlyArray<AgentRun>
  now: Date | null
  onRule: (key: 'enabled' | 'prepNotes' | 'feedbackRequests' | 'followUps', value: boolean) => void
}) {
  const router = useRouter()
  const [error, setError] = useState<string | null>(null)
  const [starting, setStarting] = useState(false)

  async function tidy() {
    setError(null)
    setStarting(true)
    try {
      await api((c) => c.agent.run({ payload: { job: 'tidy', applicationId: null } }))
      await router.invalidate()
    } catch (error_) {
      setError(errorMessage(error_))
    } finally {
      setStarting(false)
    }
  }

  return (
    <section aria-labelledby="builtin-heading" id="builtin" className="scroll-mt-6 space-y-3">
      <div>
        <h2 id="builtin-heading" className="cb-section mb-1">
          {APP_NAME}’s own agent
        </h2>
        <p className="text-body text-secondary">
          Runs on your server with the Claude Agent SDK. It writes in your tracker, follows the rules below, and never
          sends email.
        </p>
      </div>
      <div className="cb-group">
        <div className="cb-conn" data-working={running ? '' : undefined}>
          <div className="cb-conn__head">
            <AgentMark client="callback" size="lg" />
            <div className="cb-row__main">
              <p className="text-body font-medium">{APP_NAME}</p>
              <p className="cb-row__meta">
                {available ? `Uses ${model}` : (reason ?? 'Not available on this server.')}
              </p>
            </div>
            {available ? (
              <span className="cb-conn__status">
                <span className={`cb-dot cb-dot--live ${running ? 'cb-dot--pulse' : ''}`} />
                {running ? 'Working' : rules.enabled ? 'Ready' : 'Paused'}
              </span>
            ) : (
              <span className="cb-conn__status cb-conn__status--muted">Off</span>
            )}
            <Button
              className="cb-btn cb-btn--secondary"
              disabled={!available || starting || running}
              onClick={() => void tidy()}
            >
              {running ? 'Working…' : 'Run Tidy up'}
            </Button>
          </div>
        </div>
        <SwitchRow
          label="Let it start jobs on its own"
          note="Off: it only runs the jobs you start"
          checked={rules.enabled}
          onCheckedChange={(v) => onRule('enabled', v)}
        />
        <SwitchRow
          label={AGENT_JOB_LABELS.prep_notes.title}
          note={AGENT_JOB_LABELS.prep_notes.note}
          checked={rules.prepNotes}
          disabled={!rules.enabled}
          onCheckedChange={(v) => onRule('prepNotes', v)}
        />
        <SwitchRow
          label="Draft feedback requests"
          note={AGENT_JOB_LABELS.feedback_request.note}
          checked={rules.feedbackRequests}
          disabled={!rules.enabled}
          onCheckedChange={(v) => onRule('feedbackRequests', v)}
        />
        <SwitchRow
          label="Draft follow-ups"
          note={AGENT_JOB_LABELS.follow_up.note}
          checked={rules.followUps}
          disabled={!rules.enabled}
          onCheckedChange={(v) => onRule('followUps', v)}
        />
      </div>
      {error && (
        <p role="alert" className="cb-alert">
          {error}
        </p>
      )}
      {runs.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-small text-secondary">Recent runs</h3>
          <ul className="cb-group">
            {runs.slice(0, 8).map((run) => (
              <li key={run.id} className="cb-row">
                <div className="cb-row__main">
                  <p className="text-body font-medium">
                    {AGENT_JOB_LABELS[run.job].title}
                    {run.company ? ` · ${run.company}` : ''}
                  </p>
                  <p className={`cb-row__meta ${run.status === 'failed' ? 'text-warning' : ''}`}>
                    {now ? runLine(run, now) : ''}
                    {run.trigger === 'auto' ? ' · started on its own' : ''}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className="cb-footnote">
        Its changes show in Activity by {APP_NAME}, and you can undo them like any agent’s. Runs are billed to your
        Anthropic account; each run shows its cost.
      </p>
    </section>
  )
}
