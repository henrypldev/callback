import { useState } from 'react'
import { KeyboardAvoidingView, Platform, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { createApi, errorMessage, isSignedOut, normalizeServerUrl } from '~/lib/api'
import { useConnection } from '~/lib/connection'
import { Button, Field, Notice } from '~/ui/controls'
import { InboxIcon } from '~/ui/icons'
import { Group, GroupBody, Screen } from '~/ui/layout'
import { Tile } from '~/ui/status'
import { Text } from '~/ui/text'

// Replaces the web app's sign-in. The tracker has one person and no
// accounts: a device token (Settings → Agents on the web app, access
// "Device") is the key. We check it with account.viewer before keeping it.

export default function Connect() {
  const { connect, notice } = useConnection()
  const insets = useSafeAreaInsets()
  const [server, setServer] = useState('')
  const [token, setToken] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  async function submit() {
    const serverUrl = normalizeServerUrl(server)
    if (!serverUrl) {
      setError('Enter the address of your tracker, like https://your-mac.your-tailnet.ts.net')
      return
    }
    if (!token.trim()) {
      setError('Paste a device token. Create one in the web app under Settings → Agents.')
      return
    }
    const candidate = { serverUrl, token: token.trim() }
    setPending(true)
    setError(null)
    try {
      await createApi(candidate)((c) => c.account.viewer())
      await connect(candidate)
    } catch (error_) {
      setError(
        isSignedOut(error_)
          ? 'The server didn’t accept that token. Check it, or create a new device token.'
          : errorMessage(error_),
      )
      setPending(false)
    }
  }

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
      <Screen gap={24} testID="connect-screen">
        <View style={{ height: insets.top + 24 }} />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Tile kind="workspace" size="sm">
            <InboxIcon color="#fff" size={14} />
          </Tile>
          <Text variant="bodyMedium" style={{ letterSpacing: -0.2 }}>
            Callback
          </Text>
        </View>
        <View style={{ gap: 8 }}>
          <Text variant="greeting">Connect to your tracker.</Text>
          <Text variant="lead" tone="secondary">
            Enter the address your server runs at and a device token. The token stays in this phone’s secure storage.
          </Text>
        </View>
        {notice ? <Notice testID="connect-notice">{notice}</Notice> : null}
        <Group>
          <GroupBody gap={16}>
            <Field
              testID="server-url-input"
              label="Server address"
              value={server}
              onChangeText={setServer}
              placeholder="https://your-mac.your-tailnet.ts.net"
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              hint="From Tailscale. On the same Wi-Fi, http://<computer-ip>:3000 works too."
            />
            <Field
              testID="token-input"
              label="Device token"
              value={token}
              onChangeText={setToken}
              placeholder="cbk_…"
              autoCapitalize="none"
              autoCorrect={false}
              secureTextEntry
              hint="Web app → Settings → Agents → Create token, with access “Device: everything”."
            />
            {error ? <Notice testID="connect-error">{error}</Notice> : null}
            <Button
              testID="connect-button"
              label={pending ? 'Connecting…' : 'Connect'}
              variant="primary"
              loading={pending}
              onPress={() => void submit()}
            />
          </GroupBody>
        </Group>
      </Screen>
    </KeyboardAvoidingView>
  )
}
