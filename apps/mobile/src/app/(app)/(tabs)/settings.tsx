import { useRouter } from 'expo-router'
import { useState } from 'react'

import { MailboxSettings } from '~/features/Mailbox'
import { useChanges } from '~/lib/changes'
import { useConnection } from '~/lib/connection'
import { useViewer } from '~/lib/viewer'
import { Button } from '~/ui/controls'
import { LockIcon, MailIcon, PlugIcon } from '~/ui/icons'
import { Confirm, Group, GroupBody, Row, Screen, Section } from '~/ui/layout'
import { Tile } from '~/ui/status'
import { Text } from '~/ui/text'

export default function Settings() {
  const viewer = useViewer()
  const router = useRouter()
  const { connection, disconnect } = useConnection()
  const { live } = useChanges()
  const [confirming, setConfirming] = useState(false)

  return (
    <Screen top testID="settings-screen">
      <Text variant="pageTitle">Settings</Text>

      <Section title="Mailbox">
        {viewer.mailbox ? (
          <MailboxSettings mailbox={viewer.mailbox} />
        ) : (
          <Group>
            <GroupBody testID="no-mailbox">
              <Text variant="meta" tone="secondary">
                No mailbox connected. Set IMAP_USER and IMAP_PASSWORD in .env on the server and run bun run serve. See
                the README for Gmail app passwords and other providers.
              </Text>
            </GroupBody>
          </Group>
        )}
      </Section>

      <Section title="Email classifier">
        <Group>
          <Row
            testID="classifier"
            leading={
              <Tile kind="applied" size="md">
                <MailIcon color="#fff" size={16} />
              </Tile>
            }
            title={viewer.classifier.kind === 'jev' ? 'Jev (TypeSafe)' : 'Keyword heuristic'}
            meta={
              viewer.classifier.kind === 'jev'
                ? 'Reads each job email and decides what it means. Billed to your TypeSafe account.'
                : viewer.classifier.fallbackReason === 'no_api_key'
                  ? 'Jev isn’t set up (TYPESAFE_API_KEY). The heuristic stores job emails but is too unsure to move applications on its own.'
                  : 'Chosen with CLASSIFIER=heuristic. It stores job emails but is too unsure to move applications on its own.'
            }
          />
        </Group>
      </Section>

      <Section title="Past emails">
        <Group>
          <Row
            testID="open-import"
            title="Import a Google Takeout file"
            meta="For mail the sync can’t see, like another account."
            trailing={<Button label="Import" compact onPress={() => router.push('/settings/import')} />}
            onPress={() => router.push('/settings/import')}
          />
        </Group>
      </Section>

      <Section title="Agents">
        <Group>
          <Row
            testID="open-tokens"
            leading={
              <Tile kind="agent" size="md">
                <PlugIcon color="#fff" size={16} />
              </Tile>
            }
            title="Tokens"
            meta="Agent tokens for Claude, Codex or Cursor, and device tokens for phones and scripts."
            onPress={() => router.push('/settings/tokens')}
          />
        </Group>
      </Section>

      <Section title="This device">
        <Group>
          <Row
            testID="settings-server"
            leading={
              <Tile kind="closed" size="md">
                <MailIcon color="#fff" size={16} />
              </Tile>
            }
            title={connection?.serverUrl ?? ''}
            meta={`Connected as ${viewer.user.email}`}
          />
          <Row
            testID="live-status"
            leading={
              <Tile kind={live ? 'offer' : 'closed'} size="md">
                <LockIcon color="#fff" size={16} />
              </Tile>
            }
            title={live ? 'Live updates on' : 'Live updates paused'}
            meta={live ? 'Changes from the web app, agents and mail sync show up here.' : 'Reconnecting to the server…'}
          />
        </Group>
        <Button testID="disconnect-button" label="Disconnect this phone" onPress={() => setConfirming(true)} />
        <Confirm
          testID="disconnect-confirm"
          visible={confirming}
          title="Disconnect this phone?"
          body="The device token is removed from this phone. It stays valid on the server until you revoke it under Settings → Tokens."
          confirmLabel="Disconnect"
          onClose={() => setConfirming(false)}
          onConfirm={() => void disconnect()}
        />
      </Section>
    </Screen>
  )
}
