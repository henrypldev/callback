import { useState } from 'react'

import { useChanges } from '~/lib/changes'
import { useConnection } from '~/lib/connection'
import { useViewer } from '~/lib/viewer'
import { Button } from '~/ui/controls'
import { LockIcon, MailIcon } from '~/ui/icons'
import { Confirm, Group, Row, Screen, Section } from '~/ui/layout'
import { Tile } from '~/ui/status'
import { Text } from '~/ui/text'
import { useTheme } from '~/ui/theme'

export default function Settings() {
  const viewer = useViewer()
  const { connection, disconnect } = useConnection()
  const { live } = useChanges()
  const t = useTheme()
  const [confirming, setConfirming] = useState(false)

  return (
    <Screen top testID="settings-screen">
      <Text variant="pageTitle">Settings</Text>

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
          body="The device token is removed from this phone. It stays valid on the server until you revoke it under Settings → Agents on the web app."
          confirmLabel="Disconnect"
          onClose={() => setConfirming(false)}
          onConfirm={() => void disconnect()}
        />
        <Text variant="small" tone="secondary" style={{ color: t.secondary }}>
          Classifier: {viewer.classifier.kind === 'jev' ? 'Jev (TypeSafe)' : 'Keyword heuristic'}
        </Text>
      </Section>
    </Screen>
  )
}
