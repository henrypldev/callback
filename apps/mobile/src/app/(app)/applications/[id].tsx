import type { ApplicationDetail } from '@job-tracker/contracts/models'
import { APPLICATION_STATUSES, INTERVIEW_KIND_LABELS, STATUS_LABELS } from '@job-tracker/contracts/types'
import type { EmailIntent } from '@job-tracker/contracts/types'
import { statusHistory } from '@job-tracker/domain/activity'
import { UNKNOWN_ROLE } from '@job-tracker/domain/emailPlan'
import { Stack, useLocalSearchParams, useRouter } from 'expo-router'
import { useState } from 'react'
import { Linking, View } from 'react-native'

import { ApplicationForm } from '~/features/ApplicationForm'
import { Interviews } from '~/features/Interviews'
import { MergeSheet } from '~/features/MergeSheet'
import { errorMessage } from '~/lib/api'
import { useApi } from '~/lib/connection'
import { formatDateTime, formatDay, formatShort, useNow } from '~/lib/format'
import { useResource } from '~/lib/resource'
import { Button, Choices, Notice } from '~/ui/controls'
import { CheckIcon, CrossIcon, MailIcon, SendIcon, VideoIcon } from '~/ui/icons'
import { Confirm, Group, GroupBody, Loading, Row, Screen, Section } from '~/ui/layout'
import { CalendarTile, StatusPill, StatusTile, Tile } from '~/ui/status'
import { STATUS_LOOK } from '~/ui/status'
import { Text } from '~/ui/text'
import type { TileKind } from '~/ui/theme'
import { useTheme } from '~/ui/theme'

type Tab = 'overview' | 'emails' | 'history'

export default function ApplicationScreen() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const api = useApi()
  const router = useRouter()
  const t = useTheme()
  const now = useNow()
  const detail = useResource(
    async () => {
      const [app, mergeTargets] = await Promise.all([
        api((c) => c.applications.get({ params: { id } })),
        api((c) => c.applications.mergeTargets({ params: { id } })),
      ])
      return { app, mergeTargets }
    },
    ['applications'],
    id,
  )
  const [tab, setTab] = useState<Tab>('overview')
  const [editing, setEditing] = useState(false)
  const [merging, setMerging] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [deletePending, setDeletePending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [deleteError, setDeleteError] = useState<string | null>(null)

  if (!detail.data) {
    return (
      <>
        <Stack.Screen options={{ title: '' }} />
        {detail.error ? (
          <Screen>
            <Notice testID="detail-error">{detail.error}</Notice>
            <Button
              testID="detail-back"
              label="Back to applications"
              onPress={() => router.dismissTo('/applications')}
            />
          </Screen>
        ) : (
          <Loading />
        )}
      </>
    )
  }

  const { app, mergeTargets } = detail.data
  const knownRole = app.role !== UNKNOWN_ROLE
  const next = app.interviews.find((i) => i.outcome === 'scheduled' && i.scheduledAt && i.scheduledAt >= now)
  const likely = mergeTargets.filter((target) => target.likely)

  /** Runs a write, shows its error, and reloads so the screen matches the server. */
  async function write<A>(action: () => Promise<A>): Promise<void> {
    setError(null)
    try {
      await action()
    } catch (error_) {
      setError(errorMessage(error_))
      throw error_
    }
    await detail.reload()
  }

  async function mergeInto(targetId: string) {
    await api((c) => c.applications.merge({ params: { id: app.id }, payload: { targetId } }))
    router.replace({ pathname: '/applications/[id]', params: { id: targetId } })
  }

  async function remove() {
    setDeletePending(true)
    setDeleteError(null)
    try {
      await api((c) => c.applications.delete({ params: { id: app.id } }))
      setDeleting(false)
      router.dismissTo('/applications')
    } catch (error_) {
      setDeleteError(errorMessage(error_))
    } finally {
      setDeletePending(false)
    }
  }

  return (
    <>
      <Stack.Screen options={{ title: app.company }} />
      <Screen testID="detail-screen" refreshing={detail.refreshing} onRefresh={() => void detail.reload()} gap={24}>
        {error ? <Notice testID="detail-write-error">{error}</Notice> : null}

        {likely.length > 0 && !editing ? (
          <Group testID="duplicate-hint">
            <Row
              title="Looks like a duplicate"
              meta={
                likely.length === 1 && likely[0]
                  ? `${likely[0].company} · ${likely[0].role} is also in your list, as ${STATUS_LABELS[likely[0].status]}.`
                  : `${likely.length} other applications look like ${app.company}.`
              }
              trailing={
                <Button
                  testID="merge-duplicate"
                  label="Merge"
                  variant="review"
                  compact
                  onPress={() => setMerging(true)}
                />
              }
            />
          </Group>
        ) : null}

        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          <StatusTile status={app.status} size="xl" />
          <View style={{ flex: 1, gap: 4 }}>
            <Text variant="detailTitle" testID="detail-title">
              {knownRole ? app.role : app.company}
            </Text>
            <Text variant="meta" tone="secondary" testID="detail-subtitle">
              {knownRole ? `${app.company} · ` : ''}
              {app.location ? `${app.location} · ` : ''}
              applied {formatShort(app.appliedAt)}
            </Text>
          </View>
        </View>

        {editing ? (
          <Group>
            <ApplicationForm
              submitLabel="Save changes"
              initial={app}
              onCancel={() => setEditing(false)}
              onSave={async (values) => {
                await api((c) => c.applications.update({ params: { id: app.id }, payload: values }))
                setEditing(false)
                await detail.reload()
              }}
            />
          </Group>
        ) : (
          <>
            <Choices
              label="Sections"
              testID="detail-tab"
              value={tab}
              onChange={setTab}
              options={[
                { value: 'overview', label: 'Overview' },
                { value: 'emails', label: 'Emails', count: app.emails.length },
                { value: 'history', label: 'History', count: statusHistory(app.activity).length },
              ]}
            />
            {tab === 'overview' ? (
              <>
                {next?.scheduledAt ? (
                  <Group testID="next-round">
                    <Row
                      leading={<CalendarTile when={next.scheduledAt} />}
                      title={`Next: ${INTERVIEW_KIND_LABELS[next.kind].toLowerCase()} round`}
                      meta={`${formatDateTime(next.scheduledAt)}${next.notes ? ` · ${next.notes}` : ''}`}
                    />
                  </Group>
                ) : null}
                <Section title="Status">
                  <Choices
                    label="Status"
                    testID="status"
                    value={app.status}
                    onChange={(status) => {
                      if (status !== app.status) {
                        void write(() =>
                          api((c) => c.applications.setStatus({ params: { id: app.id }, payload: { status } })),
                        ).catch(() => {})
                      }
                    }}
                    options={APPLICATION_STATUSES.map((s) => ({
                      value: s,
                      label: STATUS_LABELS[s],
                      dot: STATUS_LOOK[s].dot(t),
                    }))}
                  />
                </Section>
                <Interviews
                  interviews={app.interviews}
                  onAdd={(round) =>
                    write(() => api((c) => c.applications.addInterview({ params: { id: app.id }, payload: round })))
                  }
                  onUpdate={(interview, round) =>
                    write(() => api((c) => c.interviews.update({ params: { id: interview.id }, payload: round })))
                  }
                  onRemove={(interview) =>
                    write(() => api((c) => c.interviews.delete({ params: { id: interview.id } })))
                  }
                />
                <Section title="Details">
                  <Facts app={app} />
                </Section>
                <View style={{ gap: 8 }}>
                  <Button testID="edit-button" label="Edit application" onPress={() => setEditing(true)} />
                  {mergeTargets.length > 0 ? (
                    <Button
                      testID="merge-button"
                      label="Merge into…"
                      variant="ghost"
                      onPress={() => setMerging(true)}
                    />
                  ) : null}
                  <Button
                    testID="delete-button"
                    label="Delete application"
                    variant="ghost"
                    onPress={() => setDeleting(true)}
                  />
                </View>
              </>
            ) : null}
            {tab === 'emails' ? <Emails app={app} /> : null}
            {tab === 'history' ? <Timeline app={app} /> : null}
          </>
        )}
      </Screen>

      <MergeSheet
        key={app.id}
        company={app.company}
        targets={mergeTargets}
        visible={merging}
        onClose={() => setMerging(false)}
        onMerge={mergeInto}
      />
      <Confirm
        testID="delete-confirm"
        visible={deleting}
        title={`Delete ${app.company}?`}
        body="This removes the application, its interview rounds and its history. It can’t be undone."
        confirmLabel="Delete forever"
        cancelLabel="Keep it"
        pending={deletePending}
        error={deleteError ? <Notice testID="delete-error">{deleteError}</Notice> : null}
        onClose={() => setDeleting(false)}
        onConfirm={() => void remove()}
      />
    </>
  )
}

/** Facts at a glance and the notes. */
function Facts({ app }: { app: ApplicationDetail }) {
  const rows: Array<{ label: string; value: string; onPress?: () => void; testID: string }> = [
    {
      label: 'Applied',
      value: `${formatDay(app.appliedAt)}${app.source === 'email' ? ' · found in your inbox' : ' · added by you'}`,
      testID: 'fact-applied',
    },
  ]
  if (app.location) {
    rows.push({ label: 'Location', value: app.location, testID: 'fact-location' })
  }
  if (app.jobUrl) {
    const url = app.jobUrl
    rows.push({
      label: 'Job post',
      value: url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, ''),
      onPress: () => void Linking.openURL(url),
      testID: 'fact-url',
    })
  }
  if (app.companyDomain) {
    rows.push({ label: 'Emails from', value: app.companyDomain, testID: 'fact-domain' })
  }
  rows.push({ label: 'Notes', value: app.notes ?? 'None yet. Use Edit to add some.', testID: 'fact-notes' })
  return (
    <Group testID="facts">
      <GroupBody gap={14}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Text variant="small" tone="secondary">
            Status
          </Text>
          <StatusPill status={app.status} />
        </View>
        {rows.map((r) => (
          <View key={r.label} style={{ gap: 2 }}>
            <Text variant="small" tone="secondary">
              {r.label}
            </Text>
            <Text testID={r.testID} variant="body" tone={r.onPress ? 'accent' : 'ink'} onPress={r.onPress}>
              {r.value}
            </Text>
          </View>
        ))}
      </GroupBody>
    </Group>
  )
}

const INTENT_LOOK: Record<EmailIntent, { tile: TileKind; label: string; Icon: typeof MailIcon }> = {
  application_confirmation: { tile: 'applied', label: 'Confirmation', Icon: SendIcon },
  interview_invite: { tile: 'interview', label: 'Interview invite', Icon: VideoIcon },
  rejection: { tile: 'closed', label: 'Rejection', Icon: CrossIcon },
  offer: { tile: 'offer', label: 'Offer', Icon: CheckIcon },
  other: { tile: 'closed', label: 'Other', Icon: MailIcon },
}

function Emails({ app }: { app: ApplicationDetail }) {
  if (app.emails.length === 0) {
    return (
      <Text variant="meta" tone="secondary" testID="no-emails">
        No emails matched yet. Emails from {app.companyDomain ?? 'this company'} show up here once your mailbox is
        connected.
      </Text>
    )
  }
  return (
    <Group testID="emails-list">
      {app.emails.map((e) => {
        const look = INTENT_LOOK[e.intent ?? 'other']
        return (
          <Row
            key={e.id}
            testID={`email-${e.id}`}
            leading={
              <Tile kind={look.tile} size="md">
                <look.Icon color="#fff" size={16} />
              </Tile>
            }
            title={e.subject}
            meta={`${e.fromName ?? e.fromAddress}${e.intent && e.intent !== 'other' ? ` · ${look.label}` : ''}`}
            trailing={
              <Text variant="small" tone="count">
                {formatShort(e.receivedAt)}
              </Text>
            }
          />
        )
      })}
    </Group>
  )
}

function Timeline({ app }: { app: ApplicationDetail }) {
  const events = statusHistory(app.activity)
  if (events.length === 0) {
    return (
      <Text variant="meta" tone="secondary">
        No status changes yet.
      </Text>
    )
  }
  return (
    <Group testID="history-list">
      {events.map((ev, i) => (
        <Row
          key={ev.id}
          testID={`event-${i}`}
          leading={<StatusTile status={ev.toStatus} size="md" />}
          // Newest first, so only the last event is the real "added". Others came in with a merged duplicate.
          title={
            ev.fromStatus || i < events.length - 1
              ? `Moved to ${STATUS_LABELS[ev.toStatus]}`
              : `Added as ${STATUS_LABELS[ev.toStatus]}`
          }
          meta={`${ev.actor.kind === 'inbox' ? 'From your inbox' : ev.actor.kind === 'agent' ? `By ${ev.actor.name}` : 'By you'}${ev.fromStatus ? ` · was ${STATUS_LABELS[ev.fromStatus]}` : ''}`}
          trailing={
            <Text variant="small" tone="count">
              {formatShort(ev.at)}
            </Text>
          }
        />
      ))}
    </Group>
  )
}
