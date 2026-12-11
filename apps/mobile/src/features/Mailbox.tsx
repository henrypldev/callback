import type { MailboxView } from '@job-tracker/contracts/api'
import { when } from '@job-tracker/domain/format'
import { useState } from 'react'
import { View } from 'react-native'

import { errorMessage } from '~/lib/api'
import { useApi } from '~/lib/connection'
import { formatDay } from '~/lib/format'
import { Button, Field, Notice } from '~/ui/controls'
import { InboxIcon, MailIcon } from '~/ui/icons'
import { Confirm, Group, GroupBody, Row } from '~/ui/layout'
import { Tile } from '~/ui/status'
import { Text } from '~/ui/text'
import { useTheme } from '~/ui/theme'

const monthsAgo = (n: number) => {
  const d = new Date()
  d.setMonth(d.getMonth() - n)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** "How far back should we look?" Starts (or restarts) the mailbox sync from a day. */
export function PickStartDate({ address, submitLabel = 'Start scanning' }: { address: string; submitLabel?: string }) {
  const api = useApi()
  const t = useTheme()
  const [day, setDay] = useState(monthsAgo(3))
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit() {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day.trim())
    const startDate = match ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])) : null
    if (!startDate || Number.isNaN(startDate.getTime())) {
      setError('Write the start date as YYYY-MM-DD, like 2026-03-14.')
      return
    }
    setPending(true)
    setError(null)
    try {
      await api((c) => c.mailbox.start({ payload: { startDate } }))
    } catch (error_) {
      setError(errorMessage(error_))
    } finally {
      setPending(false)
    }
  }

  return (
    <Group>
      <GroupBody gap={16} testID="pick-start-date">
        <Text variant="body" tone="body2">
          Connected to{' '}
          <Text variant="bodyMedium" style={{ color: t.ink }}>
            {address}
          </Text>
          . Pick when your job search started. The server reads email from then on, and keeps up with new mail on its
          own.
        </Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {[1, 3, 6].map((n) => (
            <Button
              key={n}
              testID={`start-quick-${n}`}
              compact
              label={n === 1 ? 'Last month' : `Last ${n} months`}
              variant={day === monthsAgo(n) ? 'primary' : 'secondary'}
              onPress={() => setDay(monthsAgo(n))}
            />
          ))}
        </View>
        <Field
          testID="start-date-input"
          label="Start date"
          value={day}
          onChangeText={setDay}
          placeholder="YYYY-MM-DD"
          autoCapitalize="none"
          autoCorrect={false}
        />
        {error ? <Notice testID="start-date-error">{error}</Notice> : null}
        <Button
          testID="start-sync-button"
          label={pending ? 'Starting…' : submitLabel}
          variant="primary"
          loading={pending}
          onPress={() => void submit()}
        />
      </GroupBody>
    </Group>
  )
}

/** Settings → Mailbox: status, check now, change the start date, and rescan from scratch. */
export function MailboxSettings({ mailbox }: { mailbox: MailboxView }) {
  const api = useApi()
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [changingDate, setChangingDate] = useState(false)
  const [confirmingRescan, setConfirmingRescan] = useState(false)

  async function runRescan() {
    setBusy(true)
    setMessage(null)
    try {
      const { result } = await api((c) => c.mailbox.rescan())
      setMessage(
        result === 'started'
          ? 'Rescanning from the start date. Applications found in email will reappear as it goes.'
          : result === 'busy'
            ? 'A check is running right now. Try again in a minute.'
            : 'Choose a start date first.',
      )
      setConfirmingRescan(false)
    } catch (error) {
      setMessage(errorMessage(error))
      setConfirmingRescan(false)
    } finally {
      setBusy(false)
    }
  }

  async function runSync() {
    setBusy(true)
    setMessage(null)
    try {
      const { step } = await api((c) => c.mailbox.sync())
      setMessage(
        step.kind === 'ran'
          ? `Checked ${step.fetched} new emails, ${step.matched} matched.${step.caughtUp ? '' : ' More to go; it continues in the background.'}`
          : step.kind === 'skipped'
            ? 'A check is already running in the background.'
            : step.kind === 'login_failed'
              ? 'The mail server refused the login.'
              : `Check failed: ${step.message}`,
      )
    } catch (error) {
      setMessage(errorMessage(error))
    } finally {
      setBusy(false)
    }
  }

  const active = mailbox.status === 'active'
  return (
    <View style={{ gap: 12 }}>
      <Group testID="mailbox-card">
        <Row
          testID="mailbox-account"
          leading={
            <Tile kind="closed" size="md">
              <MailIcon color="#fff" size={16} />
            </Tile>
          }
          title={mailbox.user}
          meta={`${mailbox.host} · ${mailbox.folder}${mailbox.startDate ? ` · since ${formatDay(mailbox.startDate)}` : ''}`}
        />
        <GroupBody gap={8}>
          <Text variant="bodyMedium" testID="mailbox-status">
            {!active
              ? 'Login failed'
              : mailbox.startDate
                ? mailbox.caughtUp
                  ? 'Up to date'
                  : `Catching up ${Math.round(mailbox.progress * 100)}%`
                : 'No start date yet'}
          </Text>
          {active ? (
            <Text variant="meta" tone="secondary" testID="mailbox-counts">
              {mailbox.scanned} emails checked · {mailbox.matched} matched
              {mailbox.lastSyncedAt ? ` · last checked ${when(mailbox.lastSyncedAt)}` : ''}
            </Text>
          ) : (
            <Notice testID="mailbox-login-failed">
              The server refused the login. Fix IMAP_USER or IMAP_PASSWORD in .env on the server, then run bun run
              serve.
            </Notice>
          )}
          {mailbox.lastError && active ? (
            <Text variant="small" tone="secondary" testID="mailbox-last-error">
              Last error: {mailbox.lastError}
            </Text>
          ) : null}
          {message ? (
            <Text variant="meta" tone="body2" testID="mailbox-message" accessibilityLiveRegion="polite">
              {message}
            </Text>
          ) : null}
          {active ? (
            <View style={{ gap: 8 }}>
              {mailbox.startDate ? (
                <Button
                  testID="sync-now-button"
                  label={busy ? 'Checking…' : 'Check for new email'}
                  loading={busy}
                  onPress={() => void runSync()}
                />
              ) : null}
              <Button
                testID="change-start-date-button"
                variant="ghost"
                label={mailbox.startDate ? 'Change start date' : 'Choose a start date'}
                onPress={() => setChangingDate((v) => !v)}
              />
              {mailbox.startDate ? (
                <Button
                  testID="rescan-button"
                  variant="ghost"
                  label="Rescan from scratch"
                  onPress={() => setConfirmingRescan(true)}
                />
              ) : null}
            </View>
          ) : null}
        </GroupBody>
      </Group>
      {changingDate ? <PickStartDate address={mailbox.user} submitLabel="Rescan from this date" /> : null}
      <Confirm
        testID="rescan-confirm"
        visible={confirmingRescan}
        title="Rescan from scratch?"
        body={`Removes the applications that were found in email, and everything email added to them, then reads your mailbox again from ${mailbox.startDate ? formatDay(mailbox.startDate) : 'the start date'}. Applications you added by hand stay. Emails from a Takeout import need importing again.`}
        confirmLabel="Remove and rescan"
        cancelLabel="Keep everything"
        pending={busy}
        onClose={() => setConfirmingRescan(false)}
        onConfirm={() => void runRescan()}
      />
    </View>
  )
}

/** Shown on Home until the first-run choice is made: connect a mailbox, or skip and add jobs by hand. */
export function OnboardingCard({ mailbox }: { mailbox: MailboxView | null }) {
  const api = useApi()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (mailbox && mailbox.status === 'active' && !mailbox.startDate) {
    return (
      <View style={{ gap: 12 }} testID="onboarding-card">
        <Text variant="cardTitle">How far back should we look?</Text>
        <PickStartDate address={mailbox.user} />
      </View>
    )
  }

  async function skip() {
    setPending(true)
    setError(null)
    try {
      await api((c) => c.account.finishOnboarding())
    } catch (error_) {
      setError(errorMessage(error_))
      setPending(false)
    }
  }

  return (
    <Group testID="onboarding-card">
      <Row
        leading={
          <Tile kind="workspace" size="md">
            <InboxIcon color="#fff" size={16} />
          </Tile>
        }
        title="Let your inbox do the tracking."
        meta={
          mailbox?.status === 'login_failed'
            ? `${mailbox.host} refused the login for ${mailbox.user}. Check IMAP_USER and IMAP_PASSWORD in .env on the server.`
            : 'Confirmations add an application, invites add a round, rejections move a job to Rejected. Connect a mailbox in .env on the server (see the README), or add jobs by hand.'
        }
      />
      <GroupBody gap={10}>
        {error ? <Notice testID="onboarding-error">{error}</Notice> : null}
        <Button
          testID="skip-onboarding-button"
          label="Skip for now, I’ll add jobs by hand"
          loading={pending}
          onPress={() => void skip()}
        />
      </GroupBody>
    </Group>
  )
}
