import { IMPORT_BATCH } from '@job-tracker/contracts/types'
import { scanMbox } from '@job-tracker/domain/mbox'
import { getDocumentAsync } from 'expo-document-picker'
import type { DocumentPickerAsset } from 'expo-document-picker'
import { Stack } from 'expo-router'
import { useState } from 'react'
import { Linking, View } from 'react-native'

import { errorMessage } from '~/lib/api'
import { useApi } from '~/lib/connection'
import { pickedMboxSource } from '~/lib/mboxFile'
import { Button, Field, Notice } from '~/ui/controls'
import { Group, GroupBody, Screen } from '~/ui/layout'
import { Text } from '~/ui/text'
import { useTheme } from '~/ui/theme'

// Past emails from a Google Takeout .mbox, for anything the mailbox sync
// can't see (another account, mail you've since deleted from the folder).
// The file is read on the phone; only job-looking emails are sent.

const GOOGLE_TAKEOUT = 'https://takeout.google.com/settings/takeout/custom/gmail'

type ImportState =
  | { kind: 'idle' }
  | { kind: 'reading'; pct: number; read: number; kept: number }
  | { kind: 'sending'; done: number; total: number; matched: number }
  | { kind: 'done'; read: number; total: number; recorded: number; matched: number }
  | { kind: 'failed'; message: string }

const monthsAgo = (n: number) => {
  const d = new Date()
  d.setMonth(d.getMonth() - n)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export default function ImportScreen() {
  const api = useApi()
  const t = useTheme()
  const [file, setFile] = useState<DocumentPickerAsset | null>(null)
  const [since, setSince] = useState(monthsAgo(3))
  const [state, setState] = useState<ImportState>({ kind: 'idle' })
  const busy = state.kind === 'reading' || state.kind === 'sending'

  async function choose() {
    try {
      const result = await getDocumentAsync({ type: '*/*', copyToCacheDirectory: true, multiple: false })
      const [asset] = result.assets ?? []
      if (!result.canceled && asset) {
        setFile(asset)
        setState({ kind: 'idle' })
      }
    } catch (error) {
      setState({ kind: 'failed', message: errorMessage(error) })
    }
  }

  async function run() {
    if (!file) {
      setState({ kind: 'failed', message: 'Choose the .mbox file from your Takeout download first.' })
      return
    }
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(since.trim())
    const from = match ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])) : null
    if (!from || Number.isNaN(from.getTime())) {
      setState({ kind: 'failed', message: 'Write the date as YYYY-MM-DD, like 2026-03-14.' })
      return
    }
    try {
      setState({ kind: 'reading', pct: 0, read: 0, kept: 0 })
      const scan = await scanMbox(pickedMboxSource(file), from, (p) =>
        setState({ kind: 'reading', pct: p.bytes / Math.max(1, p.total), read: p.read, kept: p.kept }),
      )
      const total = scan.messages.length
      let recorded = 0
      let matched = 0
      for (let i = 0; i < total; i += IMPORT_BATCH) {
        setState({ kind: 'sending', done: i, total, matched })
        const counts = await api((c) =>
          c.mailbox.import({ payload: { messages: scan.messages.slice(i, i + IMPORT_BATCH) } }),
        )
        recorded += counts.recorded
        matched += counts.matched
      }
      setState({ kind: 'done', read: scan.read, total, recorded, matched })
    } catch (error) {
      setState({ kind: 'failed', message: errorMessage(error) })
    }
  }

  return (
    <>
      <Stack.Screen options={{ title: 'Import' }} />
      <Screen testID="import-screen" gap={20}>
        <View style={{ gap: 8 }}>
          <Text variant="pageTitle">Bring in past applications</Text>
          <Text variant="lead" tone="secondary">
            The mailbox sync already reads everything since your start date. Use this for mail it can’t see.
          </Text>
        </View>
        <Group>
          <GroupBody gap={16}>
            <Text variant="meta" tone="secondary">
              Your file is read on this phone; only job emails are sent to your server.
            </Text>
            <View style={{ gap: 8 }}>
              <Text variant="body">
                1. In{' '}
                <Text
                  variant="body"
                  style={{ color: t.accentText }}
                  onPress={() => void Linking.openURL(GOOGLE_TAKEOUT)}
                >
                  Google Takeout
                </Text>
                , keep only Mail selected. To make it smaller, pick just your Inbox.
              </Text>
              <Text variant="body">
                2. Export, download the archive when Google emails you, and unzip it. The file ends in .mbox.
              </Text>
              <Text variant="body">3. Choose it below. We’ll look at emails from your start date on.</Text>
            </View>
            <Button
              testID="pick-mbox-button"
              label={file ? `Chosen: ${file.name}` : 'Choose the .mbox file'}
              disabled={busy}
              onPress={() => void choose()}
            />
            <Field
              testID="import-since-input"
              label="Job search started"
              value={since}
              onChangeText={setSince}
              placeholder="YYYY-MM-DD"
              autoCapitalize="none"
              autoCorrect={false}
              editable={!busy}
            />
            {state.kind === 'reading' ? (
              <Progress
                pct={state.pct}
                label={`Reading your file: ${state.read.toLocaleString()} emails checked, ${state.kept} look job-related`}
              />
            ) : null}
            {state.kind === 'sending' ? (
              <Progress
                pct={state.done / Math.max(1, state.total)}
                label={`Adding ${state.total} job emails: ${state.done} done, ${state.matched} matched to applications`}
              />
            ) : null}
            {state.kind === 'done' ? (
              <Text variant="meta" tone="body2" testID="import-done">
                Done. Checked {state.read.toLocaleString()} emails, found {state.total} job{' '}
                {state.total === 1 ? 'email' : 'emails'}, {state.recorded} added, {state.matched} matched to
                applications.
              </Text>
            ) : null}
            {state.kind === 'failed' ? <Notice testID="import-error">{state.message}</Notice> : null}
            <Button
              testID="import-button"
              label={busy ? 'Importing…' : 'Import past emails'}
              variant="primary"
              loading={busy}
              onPress={() => void run()}
            />
          </GroupBody>
        </Group>
      </Screen>
    </>
  )
}

function Progress({ pct, label }: { pct: number; label: string }) {
  const t = useTheme()
  const value = Math.round(pct * 100)
  return (
    <View style={{ gap: 8 }} testID="import-progress" accessibilityLabel={`Import progress ${value}%`}>
      <View style={{ height: 6, borderRadius: 3, backgroundColor: t.frame, overflow: 'hidden' }}>
        <View style={{ width: `${value}%`, height: 6, backgroundColor: t.accent }} />
      </View>
      <Text variant="small" tone="secondary" style={{ fontWeight: '400' }}>
        {label}
      </Text>
    </View>
  )
}
