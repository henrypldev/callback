import { APPLICATION_STATUSES, INTERVIEW_KIND_LABELS, STATUS_LABELS } from '@job-tracker/contracts/types'
import { upcomingRounds } from '@job-tracker/domain/upcoming'
import { useRouter } from 'expo-router'
import { View } from 'react-native'

import { ApplicationRow } from '~/features/ApplicationRow'
import { OnboardingCard } from '~/features/Mailbox'
import { useApi } from '~/lib/connection'
import { formatTime, greeting, summarize, useNow } from '~/lib/format'
import { useResource } from '~/lib/resource'
import { useViewer } from '~/lib/viewer'
import { Button, Notice } from '~/ui/controls'
import { InboxIcon, MailIcon } from '~/ui/icons'
import { Group, GroupBody, Loading, Row, Screen, Section } from '~/ui/layout'
import { CalendarTile, StatusTile, Tile } from '~/ui/status'
import { Text } from '~/ui/text'

export default function Home() {
  const api = useApi()
  const router = useRouter()
  const viewer = useViewer()
  const now = useNow()
  const apps = useResource(() => api((c) => c.applications.list()), ['applications'])
  const mailbox = viewer.mailbox

  if (!apps.data) {
    return apps.error ? (
      <Screen top>
        <Notice testID="home-error">{apps.error}</Notice>
      </Screen>
    ) : (
      <Loading />
    )
  }

  const list = apps.data
  const counts = Object.fromEntries(APPLICATION_STATUSES.map((s) => [s, list.filter((a) => a.status === s).length]))
  const active = (counts.applied ?? 0) + (counts.interviewing ?? 0)
  const upcoming = upcomingRounds(list, now)
  const syncing = mailbox?.startDate && !mailbox.caughtUp && mailbox.status === 'active'
  const recent = [...list].sort((a, b) => b.lastActivityAt.getTime() - a.lastActivityAt.getTime()).slice(0, 5)

  return (
    <Screen top testID="home-screen" refreshing={apps.refreshing} onRefresh={() => void apps.reload()}>
      <View style={{ gap: 8 }}>
        <Text variant="meta" tone="secondary" testID="home-date">
          {now.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}
        </Text>
        <Text variant="greeting" testID="home-greeting">
          {greeting(now)}
        </Text>
        <Text variant="lead" tone="secondary" testID="home-summary">
          {summarize({
            total: list.length,
            active,
            offers: counts.offer ?? 0,
            upcoming: upcoming.length,
            mailboxStarted: Boolean(mailbox?.startDate),
          })}
        </Text>
      </View>

      {viewer.user.onboardedAt ? null : <OnboardingCard mailbox={mailbox} />}

      <Button
        testID="add-application-button"
        label={list.length > 0 ? 'Add application' : 'Add your first application'}
        variant="primary"
        onPress={() => router.push('/applications/new')}
      />

      {syncing ? (
        <Group testID="home-syncing">
          <Row
            leading={
              <Tile kind="closed" size="md">
                <InboxIcon color="#fff" size={16} />
              </Tile>
            }
            title="Still reading your inbox"
            meta="New finds show up here as they arrive."
            trailing={
              <Text variant="meta" tone="count">
                {Math.round(mailbox.progress * 100)}%
              </Text>
            }
          />
        </Group>
      ) : null}

      {list.length < 5 && !mailbox?.startDate && viewer.user.onboardedAt ? (
        <Group testID="home-import-card">
          <Row
            leading={
              <Tile kind="applied" size="md">
                <MailIcon color="#fff" size={16} />
              </Tile>
            }
            title="Bring in jobs you applied to before"
            meta="Import a Google Takeout file, or connect your mailbox in Settings."
            onPress={() => router.push('/settings/import')}
          />
        </Group>
      ) : null}

      {upcoming.length > 0 ? (
        <Section title="Coming up" count={upcoming.length}>
          <Group testID="home-upcoming">
            {upcoming.slice(0, 6).map(({ applicationId, company, interview: i }) => (
              <Row
                key={i.id}
                testID={`upcoming-${i.id}`}
                leading={<CalendarTile when={i.scheduledAt} />}
                title={`${company} · ${INTERVIEW_KIND_LABELS[i.kind]}`}
                meta={`${formatTime(i.scheduledAt)} · round ${i.round}`}
                onPress={() => router.push({ pathname: '/applications/[id]', params: { id: applicationId } })}
              />
            ))}
          </Group>
        </Section>
      ) : null}

      <Section title="Pipeline">
        <Group testID="home-pipeline">
          {APPLICATION_STATUSES.map((status) => (
            <Row
              key={status}
              testID={`pipeline-${status}`}
              leading={<StatusTile status={status} size="md" />}
              title={STATUS_LABELS[status]}
              trailing={
                <Text variant="cardTitle" tone="secondary" testID={`pipeline-${status}-count`}>
                  {counts[status] ?? 0}
                </Text>
              }
              onPress={() => router.navigate({ pathname: '/applications', params: { status } })}
            />
          ))}
        </Group>
      </Section>

      {list.length > 0 ? (
        <Section title="Recent activity">
          <Group testID="home-recent">
            {recent.map((app) => (
              <ApplicationRow key={app.id} app={app} />
            ))}
          </Group>
        </Section>
      ) : (
        <Group>
          <GroupBody gap={6}>
            <Text variant="cardTitle">Nothing here yet</Text>
            <Text variant="meta" tone="secondary">
              One application at a time. You’ll always know where each one stands.
            </Text>
          </GroupBody>
        </Group>
      )}
    </Screen>
  )
}
