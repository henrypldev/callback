import type { AgentToken } from '@job-tracker/contracts/models'
import type { TokenAccess } from '@job-tracker/contracts/types'
import { setStringAsync } from 'expo-clipboard'
import { Stack } from 'expo-router'
import { useState } from 'react'
import { View } from 'react-native'

import { errorMessage } from '~/lib/api'
import { useApi, useConnection } from '~/lib/connection'
import { formatDay } from '~/lib/format'
import { useResource } from '~/lib/resource'
import { Button, Choices, Field, Notice } from '~/ui/controls'
import { LockIcon } from '~/ui/icons'
import { Confirm, Group, GroupBody, Loading, Row, Screen, Section } from '~/ui/layout'
import { Tile } from '~/ui/status'
import { Text } from '~/ui/text'

const ACCESS_OPTIONS: ReadonlyArray<{ value: TokenAccess; label: string }> = [
  { value: 'agent', label: 'Agent: read and edit' },
  { value: 'full', label: 'Device: everything' },
]

export default function Tokens() {
  const api = useApi()
  const { connection } = useConnection()
  const tokens = useResource(() => api((c) => c.tokens.list()), ['tokens'])
  const [name, setName] = useState('')
  const [access, setAccess] = useState<TokenAccess>('agent')
  const [created, setCreated] = useState<{ name: string; token: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [revoking, setRevoking] = useState<AgentToken | null>(null)
  const [revokePending, setRevokePending] = useState(false)
  const [copied, setCopied] = useState<string | null>(null)

  async function create() {
    setBusy(true)
    setError(null)
    try {
      const result = await api((c) => c.tokens.create({ payload: { name, access, client: 'other' } }))
      setCreated({ name: result.name, token: result.token })
      setName('')
      setAccess('agent')
      await tokens.reload()
    } catch (error_) {
      setError(errorMessage(error_))
    } finally {
      setBusy(false)
    }
  }

  async function revoke(token: AgentToken) {
    setRevokePending(true)
    setError(null)
    try {
      await api((c) => c.tokens.revoke({ params: { id: token.id } }))
      setRevoking(null)
      await tokens.reload()
    } catch (error_) {
      setError(errorMessage(error_))
      setRevoking(null)
    } finally {
      setRevokePending(false)
    }
  }

  async function copy(label: string, text: string) {
    try {
      await setStringAsync(text)
      setCopied(label)
    } catch {
      setError('Couldn’t copy. Select the text and copy it by hand.')
    }
  }

  const mcpUrl = `${connection?.serverUrl ?? ''}/mcp`
  const claudeCommand = created
    ? `claude mcp add --transport http --scope user job-tracker ${mcpUrl} --header "Authorization: Bearer ${created.token}"`
    : ''

  return (
    <>
      <Stack.Screen options={{ title: 'Agents' }} />
      <Screen testID="tokens-screen" gap={24}>
        <View style={{ gap: 8 }}>
          <Text variant="pageTitle">Tokens</Text>
          <Text variant="lead" tone="secondary">
            An agent token can list and edit applications, change statuses and add interview rounds, but can’t delete
            anything. A device token, for a phone app or scripts on the HTTP API, can do everything the web app can.
          </Text>
        </View>

        <Group>
          <GroupBody gap={14} testID="token-form">
            <Field
              testID="token-name-input"
              label="Token name"
              value={name}
              onChangeText={setName}
              placeholder="Claude Code on my laptop"
            />
            <View style={{ gap: 6 }}>
              <Text variant="small" tone="body2">
                Access
              </Text>
              <Choices
                wrap
                label="Access"
                testID="token-access"
                value={access}
                onChange={setAccess}
                options={ACCESS_OPTIONS}
              />
            </View>
            {error ? <Notice testID="tokens-error">{error}</Notice> : null}
            <Button
              testID="create-token-button"
              label={busy ? 'Creating…' : 'Create token'}
              variant="primary"
              loading={busy}
              disabled={!name.trim()}
              onPress={() => void create()}
            />
          </GroupBody>
        </Group>

        {created ? (
          <Group testID="created-token">
            <GroupBody gap={12}>
              <Text variant="bodyMedium">Token for “{created.name}”</Text>
              <Notice>Copy it now. It won’t be shown again; if you lose it, revoke it and make another.</Notice>
              <Text variant="mono" selectable testID="created-token-value">
                {created.token}
              </Text>
              <Button
                testID="copy-token-button"
                label={copied === 'token' ? 'Copied' : 'Copy token'}
                onPress={() => void copy('token', created.token)}
              />
              <Button
                testID="copy-command-button"
                label={copied === 'command' ? 'Copied' : 'Copy Claude Code command'}
                variant="ghost"
                onPress={() => void copy('command', claudeCommand)}
              />
              <Text variant="small" tone="secondary" style={{ fontWeight: '400' }}>
                MCP endpoint: {mcpUrl}
              </Text>
              <Button testID="dismiss-token-button" label="Done" variant="ghost" onPress={() => setCreated(null)} />
            </GroupBody>
          </Group>
        ) : null}

        <Section title="Tokens" count={tokens.data?.length}>
          {tokens.data ? (
            tokens.data.length > 0 ? (
              <Group testID="tokens-list">
                {tokens.data.map((token) => {
                  const mine = connection?.token.endsWith(token.hint) ?? false
                  return (
                    <Row
                      key={token.id}
                      testID={`token-${token.id}`}
                      leading={
                        <Tile kind="closed" size="md">
                          <LockIcon color="#fff" size={16} />
                        </Tile>
                      }
                      title={`${token.name}${mine ? ' (this phone)' : ''}`}
                      meta={`…${token.hint} · ${token.access === 'full' ? 'device' : 'agent'} · created ${formatDay(token.createdAt)} · ${token.lastUsedAt ? `used ${formatDay(token.lastUsedAt)}` : 'never used'}`}
                      trailing={
                        <Button
                          testID={`revoke-${token.id}`}
                          label="Revoke"
                          variant="ghost"
                          compact
                          onPress={() => setRevoking(token)}
                        />
                      }
                    />
                  )
                })}
              </Group>
            ) : (
              <Text variant="meta" tone="secondary">
                No tokens yet.
              </Text>
            )
          ) : (
            <Loading />
          )}
        </Section>

        <Confirm
          testID="revoke-confirm"
          visible={revoking !== null}
          title={`Revoke “${revoking?.name ?? ''}”?`}
          body={
            revoking && connection?.token.endsWith(revoking.hint)
              ? 'This is the token this phone uses. Revoking it disconnects the phone.'
              : 'Whatever uses this token stops working straight away.'
          }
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
    </>
  )
}
