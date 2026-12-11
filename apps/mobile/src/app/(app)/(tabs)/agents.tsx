import type { AgentToken, Preferences } from '@job-tracker/contracts/models'
import { setStringAsync } from 'expo-clipboard'
import { useRouter } from 'expo-router'
import { useState } from 'react'

import {
  AgentCard,
  BuiltinAgentCard,
  ConnectedAgentCard,
  McpAddress,
  RULES,
  RuleRow,
  connectedAgents,
} from '~/features/AgentCards'
import { errorMessage } from '~/lib/api'
import { useApi, useConnection } from '~/lib/connection'
import { useNow } from '~/lib/format'
import { useResource } from '~/lib/resource'
import { Notice } from '~/ui/controls'
import { GearIcon, LockIcon } from '~/ui/icons'
import { Confirm, Group, Loading, PageHeader, Row, RoundButton, Screen, Section } from '~/ui/layout'
import { Rise, useToast } from '~/ui/motion'
import { Tile } from '~/ui/status'
import { Text } from '~/ui/text'
import { useTheme } from '~/ui/theme'

export default function Agents() {
  const api = useApi()
  const router = useRouter()
  const t = useTheme()
  const now = useNow()
  const toast = useToast()
  const { connection } = useConnection()
  const tokens = useResource(() => api((c) => c.tokens.list()), ['tokens'])
  const status = useResource(() => api((c) => c.agent.status()), ['agent'])
  const saved = useResource(() => api((c) => c.account.preferences()), ['preferences'])
  const [draft, setDraft] = useState<Preferences | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [revoking, setRevoking] = useState<AgentToken | null>(null)
  const [revokePending, setRevokePending] = useState(false)
  const [starting, setStarting] = useState(false)

  const preferences = draft ?? saved.data
  const mcpUrl = `${connection?.serverUrl ?? ''}/mcp`

  async function save(change: (p: Preferences) => Preferences) {
    if (!preferences) {
      return
    }
    const next = change(preferences)
    setDraft(next)
    setError(null)
    try {
      await api((c) => c.account.setPreferences({ payload: next }))
      await saved.reload()
    } catch (error_) {
      setError(errorMessage(error_))
    } finally {
      setDraft((current) => (current === next ? null : current))
    }
  }

  async function revoke(token: AgentToken) {
    setRevokePending(true)
    setError(null)
    try {
      await api((c) => c.tokens.revoke({ params: { id: token.id } }))
      await tokens.reload()
    } catch (error_) {
      setError(errorMessage(error_))
    } finally {
      setRevokePending(false)
      setRevoking(null)
    }
  }

  async function tidy() {
    setStarting(true)
    setError(null)
    try {
      await api((c) => c.agent.run({ payload: { job: 'tidy', applicationId: null } }))
      await status.reload()
    } catch (error_) {
      setError(errorMessage(error_))
    } finally {
      setStarting(false)
    }
  }

  async function copy() {
    try {
      await setStringAsync(mcpUrl)
      toast.show('Copied')
    } catch {
      setError('Couldn’t copy. Select the address and copy it by hand.')
    }
  }

  const loadError = tokens.error ?? status.error ?? saved.error
  if (!tokens.data || !status.data || !preferences) {
    return loadError ? (
      <Screen top tabs>
        <Notice testID="agents-error">{loadError}</Notice>
      </Screen>
    ) : (
      <Loading />
    )
  }

  const agents = connectedAgents(tokens.data)
  const rules = preferences.agents

  return (
    <Screen
      top
      tabs
      testID="agents-screen"
      refreshing={tokens.refreshing || status.refreshing || saved.refreshing}
      onRefresh={() => void Promise.all([tokens.reload(), status.reload(), saved.reload()])}
    >
      <PageHeader
        title="Agents"
        end={
          <RoundButton testID="agents-settings" label="Settings" onPress={() => router.push('/settings')}>
            <GearIcon color={t.ink} size={20} />
          </RoundButton>
        }
      />
      <Text variant="body" tone="body2" style={{ marginTop: -8, marginHorizontal: 4 }}>
        Agents you already use read and update Callback over MCP. They never chat here; their changes show up with their
        name.
      </Text>

      {error ? <Notice testID="agents-save-error">{error}</Notice> : null}

      {agents.map((agent, i) => (
        <Rise key={agent.client} index={i}>
          <ConnectedAgentCard agent={agent} now={now} onRevoke={setRevoking} />
        </Rise>
      ))}

      <Rise index={agents.length}>
        <BuiltinAgentCard
          status={status.data}
          rules={preferences.builtinAgent}
          starting={starting}
          onEnabled={(enabled) => void save((p) => ({ ...p, builtinAgent: { ...p.builtinAgent, enabled } }))}
          onTidy={() => void tidy()}
        />
      </Rise>

      <Rise index={agents.length + 1}>
        <Section title="What agents can do">
          <Group testID="agent-rules">
            {RULES.map((rule) => (
              <RuleRow
                key={rule.key}
                rule={rule}
                value={rules[rule.key]}
                onChange={(value) => void save((p) => ({ ...p, agents: { ...p.agents, [rule.key]: value } }))}
              />
            ))}
            <Row
              testID="rule-minConfidence"
              title={`Asks below ${Math.round(rules.minConfidence * 100)}% sure`}
              meta="Less sure than that, an agent asks you first"
            />
          </Group>
        </Section>
      </Rise>

      <Rise index={agents.length + 2}>
        <AgentCard testID="agents-connect">
          <Text variant="bodyMedium">Connect another agent</Text>
          <McpAddress url={mcpUrl} onCopy={() => void copy()} />
          <Row
            testID="agents-make-token"
            leading={
              <Tile kind="closed" size="md">
                <LockIcon color="#fff" size={16} />
              </Tile>
            }
            title="Make a token"
            meta="Each agent signs in with its own"
            onPress={() => router.push('/settings/tokens')}
          />
        </AgentCard>
      </Rise>

      <Confirm
        testID="revoke-confirm"
        visible={revoking !== null}
        title={`Revoke “${revoking?.name ?? ''}”?`}
        body="The agent using this token stops working straight away."
        confirmLabel="Revoke"
        pending={revokePending}
        onClose={() => setRevoking(null)}
        onConfirm={() => {
          if (revoking) {
            void revoke(revoking)
          }
        }}
      />
    </Screen>
  )
}
