import type { AgentStatus } from '@job-tracker/contracts/api'
import type { AgentRules, AgentToken, BuiltinAgentRules } from '@job-tracker/contracts/models'
import { AGENT_CLIENT_LABELS, AGENT_JOB_LABELS } from '@job-tracker/contracts/types'
import type { AgentClient } from '@job-tracker/contracts/types'
import { ago } from '@job-tracker/domain/format'
import type { ReactNode } from 'react'
import { StyleSheet, View } from 'react-native'

import { Button } from '~/ui/controls'
import { CopyIcon, PlugIcon, SparkIcon } from '~/ui/icons'
import { LiveDot, Switch, WorkingDots } from '~/ui/motion'
import { Tile } from '~/ui/status'
import { Text } from '~/ui/text'
import { FONT, RADIUS, useTheme } from '~/ui/theme'

const LIVE_MS = 10 * 60_000

export interface ConnectedAgent {
  client: Exclude<AgentClient, 'callback'>
  name: string
  tokens: ReadonlyArray<AgentToken>
  lastUsedAt: Date | null
}

/** One agent per client, from its `agent` access tokens, as the web app groups them. */
export function connectedAgents(tokens: ReadonlyArray<AgentToken>): Array<ConnectedAgent> {
  const order = ['claude', 'chatgpt', 'other'] as const
  return order.flatMap((client) => {
    const mine = tokens.filter((t) => t.access === 'agent' && t.client === client)
    if (mine.length === 0) {
      return []
    }
    const used = mine.flatMap((t) => (t.lastUsedAt ? [t.lastUsedAt.getTime()] : []))
    const name =
      client === 'other'
        ? mine.length === 1
          ? (mine[0]?.name ?? 'MCP client')
          : 'MCP clients'
        : AGENT_CLIENT_LABELS[client]
    return [{ client, name, tokens: mine, lastUsedAt: used.length > 0 ? new Date(Math.max(...used)) : null }]
  })
}

const lastUsed = (at: Date | null, now: Date) => (at ? `Last used ${ago(at, now)}` : 'Not used yet')

/** The white card an agent sits in: padded, with its parts spaced, not divided. */
export function AgentCard({ children, testID }: { children: ReactNode; testID?: string }) {
  const t = useTheme()
  return (
    <View testID={testID} style={[styles.card, { backgroundColor: t.sheet }]}>
      {children}
    </View>
  )
}

/** The inner grey strip inside an agent card. */
export function AgentInset({ children }: { children: ReactNode }) {
  const t = useTheme()
  return <View style={[styles.inset, { backgroundColor: t.subtle }]}>{children}</View>
}

function AgentHead({ tile, name, note, status }: { tile: ReactNode; name: string; note: string; status: ReactNode }) {
  return (
    <View style={styles.head}>
      {tile}
      <View style={styles.main}>
        <Text variant="bodyMedium">{name}</Text>
        <Text variant="rowMeta" tone="secondary">
          {note}
        </Text>
      </View>
      {status}
    </View>
  )
}

function Status({
  color,
  label,
  pulsing = false,
  children,
}: {
  color: string
  label: string
  pulsing?: boolean
  children?: ReactNode
}) {
  return (
    <View style={styles.status}>
      <LiveDot color={color} pulsing={pulsing} />
      <Text variant="small" style={{ color }}>
        {label}
      </Text>
      {children}
    </View>
  )
}

function AgentTile({ client }: { client: ConnectedAgent['client'] }) {
  if (client === 'other') {
    return (
      <Tile kind="closed" size="xl">
        <PlugIcon color="#fff" size={20} />
      </Tile>
    )
  }
  return (
    <Tile kind={client === 'claude' ? 'agent' : 'dark'} size="xl">
      <Text style={styles.initial}>{client === 'claude' ? 'C' : 'G'}</Text>
    </Tile>
  )
}

export function ConnectedAgentCard({
  agent,
  now,
  onRevoke,
}: {
  agent: ConnectedAgent
  now: Date
  onRevoke: (token: AgentToken) => void
}) {
  const t = useTheme()
  const live = agent.lastUsedAt !== null && now.getTime() - agent.lastUsedAt.getTime() < LIVE_MS
  return (
    <AgentCard testID={`agent-${agent.client}`}>
      <AgentHead
        tile={<AgentTile client={agent.client} />}
        name={agent.name}
        note="Reads and updates applications"
        status={live ? <Status color={t.live} label="Live" /> : <Status color={t.secondary} label="Idle" />}
      />
      {agent.tokens.map((token) => (
        <AgentInset key={token.id}>
          <View style={styles.main}>
            <Text variant="meta" numberOfLines={1}>
              {token.name} · read and write
            </Text>
            <Text variant="rowMeta" tone="secondary">
              {lastUsed(token.lastUsedAt, now)}
            </Text>
          </View>
          <Button testID={`revoke-${token.id}`} label="Revoke" compact onPress={() => onRevoke(token)} />
        </AgentInset>
      ))}
    </AgentCard>
  )
}

export function BuiltinAgentCard({
  status,
  rules,
  starting,
  onEnabled,
  onTidy,
}: {
  status: typeof AgentStatus.Type
  rules: BuiltinAgentRules
  starting: boolean
  onEnabled: (enabled: boolean) => void
  onTidy: () => void
}) {
  const t = useTheme()
  const running = status.running
  const note = running
    ? [AGENT_JOB_LABELS[running.job].title, running.company].filter(Boolean).join(' · ')
    : status.available
      ? `Uses ${status.model}`
      : (status.reason ?? 'Not available on this server')
  return (
    <AgentCard testID="builtin-agent">
      <AgentHead
        tile={
          <Tile kind="workspace" size="xl">
            <SparkIcon color="#fff" size={20} />
          </Tile>
        }
        name="Callback"
        note={note}
        status={
          !status.available ? (
            <Text variant="small" tone="secondary">
              Off
            </Text>
          ) : running ? (
            <Status color={t.warningText} label="Working on it" pulsing>
              <WorkingDots color={t.warningText} />
            </Status>
          ) : rules.enabled ? (
            <Status color={t.live} label="Ready" />
          ) : (
            <Status color={t.secondary} label="Paused" />
          )
        }
      />
      <AgentInset>
        <View style={styles.main}>
          <Text variant="meta">Start jobs on its own</Text>
          <Text variant="rowMeta" tone="secondary">
            Prep notes, follow-ups and feedback requests
          </Text>
        </View>
        <Switch
          testID="builtin-agent-enabled"
          label="Let Callback start jobs on its own"
          value={rules.enabled}
          disabled={!status.available}
          onValueChange={onEnabled}
        />
      </AgentInset>
      {status.available ? (
        <Button
          testID="builtin-agent-tidy"
          label={running ? 'Working…' : 'Tidy up now'}
          loading={starting}
          disabled={running !== null}
          onPress={onTidy}
        />
      ) : null}
    </AgentCard>
  )
}

type RuleKey = Exclude<keyof AgentRules, 'minConfidence' | 'askInChat'>

export const RULES: ReadonlyArray<{ key: RuleKey; label: string; note: string }> = [
  { key: 'logApplications', label: 'Log applications', note: 'From application receipts' },
  { key: 'markRejections', label: 'Mark rejections', note: 'From rejection emails' },
  { key: 'addInterviews', label: 'Add interviews', note: 'From invites and calendar holds' },
  { key: 'markOffers', label: 'Mark offers', note: 'Off: offers always come to you' },
  { key: 'askHere', label: 'Ask before big changes', note: 'Unsure changes wait under Needs you' },
]

export function RuleRow({
  rule,
  value,
  onChange,
}: {
  rule: (typeof RULES)[number]
  value: boolean
  onChange: (value: boolean) => void
}) {
  return (
    <View style={styles.rule}>
      <View style={styles.main}>
        <Text variant="bodyMedium">{rule.label}</Text>
        <Text variant="rowMeta" tone="secondary">
          {rule.note}
        </Text>
      </View>
      <Switch testID={`rule-${rule.key}`} label={rule.label} value={value} onValueChange={onChange} />
    </View>
  )
}

/** The MCP address in a grey pill, with Copy at its end. */
export function McpAddress({ url, onCopy }: { url: string; onCopy: () => void }) {
  const t = useTheme()
  return (
    <View style={[styles.address, { backgroundColor: t.subtle }]}>
      <Text variant="rowMeta" tone="body2" numberOfLines={1} selectable style={styles.main}>
        {url}
      </Text>
      <Button testID="mcp-copy" label="Copy" compact icon={<CopyIcon color={t.ink} size={14} />} onPress={onCopy} />
    </View>
  )
}

const styles = StyleSheet.create({
  card: { borderRadius: RADIUS.card, padding: 14, gap: 12 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  main: { flex: 1, minWidth: 0, gap: 2 },
  status: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  initial: { color: '#ffffff', fontFamily: FONT.semibold, fontSize: 17 },
  inset: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 12,
  },
  rule: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  address: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 44,
    paddingLeft: 12,
    paddingRight: 6,
    borderRadius: 12,
  },
})
