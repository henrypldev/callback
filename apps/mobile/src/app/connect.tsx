import { LinearGradient } from 'expo-linear-gradient'
import { useState } from 'react'
import { KeyboardAvoidingView, Platform, StyleSheet, View } from 'react-native'

import { createApi, errorMessage, isSignedOut, normalizeServerUrl } from '~/lib/api'
import { useConnection } from '~/lib/connection'
import { Button, Field, Notice } from '~/ui/controls'
import { CalendarIcon, QuestionIcon, SparkIcon } from '~/ui/icons'
import { Screen } from '~/ui/layout'
import { Rise } from '~/ui/motion'
import { Tile } from '~/ui/status'
import { Text } from '~/ui/text'
import { FONT, TILE_GRADIENTS } from '~/ui/theme'
import type { TileKind } from '~/ui/theme'

const PROMISES: Array<{ kind: TileKind; icon: typeof CalendarIcon; title: string; body: string }> = [
  {
    kind: 'interview',
    icon: CalendarIcon,
    title: 'Tracks itself',
    body: 'Applications, interviews and rejections are read from your inbox.',
  },
  {
    kind: 'needs',
    icon: QuestionIcon,
    title: 'Asks when unsure',
    body: 'One tap to answer. Nothing changes behind your back.',
  },
  {
    kind: 'agent',
    icon: SparkIcon,
    title: 'Works with your agents',
    body: 'Claude, ChatGPT and other MCP apps can read and update it.',
  },
]

export default function Connect() {
  const { connect, notice } = useConnection()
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
      <Screen top sky gap={32} testID="connect-screen">
        <View style={styles.page}>
          <LinearGradient colors={TILE_GRADIENTS.workspace} style={styles.appIcon}>
            <Text style={styles.appInitial}>C</Text>
          </LinearGradient>
          <Text variant="hero" accessibilityRole="header">
            Your job search, kept by your inbox.
          </Text>
          <View style={styles.promises}>
            {PROMISES.map(({ kind, icon, title, body }, index) => (
              <Rise key={title} delay={200 + index * 90} duration={480} style={styles.promise}>
                <Tile kind={kind} size="lg">
                  {icon({ color: '#fff', size: 18 })}
                </Tile>
                <View style={styles.promiseText}>
                  <Text variant="bodyMedium">{title}</Text>
                  <Text variant="small" tone="body2" style={styles.promiseBody}>
                    {body}
                  </Text>
                </View>
              </Rise>
            ))}
          </View>
          {notice ? <Notice testID="connect-notice">{notice}</Notice> : null}
          <View style={styles.form}>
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
              size="large"
              loading={pending}
              onPress={() => void submit()}
            />
            <Text variant="small" tone="body2" style={styles.footnote}>
              The token stays in this phone’s secure storage.
            </Text>
          </View>
        </View>
      </Screen>
    </KeyboardAvoidingView>
  )
}

const styles = StyleSheet.create({
  page: { paddingHorizontal: 8, paddingTop: 40, gap: 32 },
  appIcon: {
    width: 64,
    height: 64,
    borderRadius: 18,
    backgroundColor: TILE_GRADIENTS.workspace[1],
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#1d6ff2',
    shadowOpacity: 0.3,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
  },
  appInitial: { color: '#fff', fontSize: 28, lineHeight: 34, fontFamily: FONT.semibold },
  promises: { gap: 18 },
  promise: { flexDirection: 'row', gap: 14, alignItems: 'flex-start' },
  promiseText: { flex: 1, gap: 2 },
  promiseBody: { lineHeight: 20 },
  form: { gap: 14 },
  footnote: { textAlign: 'center' },
})
