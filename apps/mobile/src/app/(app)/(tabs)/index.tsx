import type { ActivityEntry, Question } from '@job-tracker/contracts/models'
import { comingUp } from '@job-tracker/domain/applications'
import { byDay, describe } from '@job-tracker/domain/describe'
import { actorName, ago, sure } from '@job-tracker/domain/format'
import { LinearGradient } from 'expo-linear-gradient'
import { useRouter } from 'expo-router'
import { useState } from 'react'
import { StyleSheet, View } from 'react-native'

import { OnboardingCard } from '~/features/Mailbox'
import { ReviewSheet } from '~/features/ReviewSheet'
import { useApi } from '~/lib/connection'
import { greeting, useNow } from '~/lib/format'
import { useResource } from '~/lib/resource'
import { useUnreadDots } from '~/lib/unread'
import { useViewer } from '~/lib/viewer'
import { Button, Notice } from '~/ui/controls'
import { BellIcon, InboxIcon, QuestionIcon } from '~/ui/icons'
import { Group, Loading, RoundButton, Row, Screen, Section, SectionLink } from '~/ui/layout'
import { DropIn, Press, Rise, Roll, Sweep, animateNextLayout } from '~/ui/motion'
import { CalendarTile, EventTile, Tile } from '~/ui/status'
import { Text } from '~/ui/text'
import { RADIUS, useTheme } from '~/ui/theme'

const NUMBER_WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine']

/** "Two things need you", or "You’re all caught up". */
function needsYouHeading(count: number): string {
  if (count === 0) {
    return 'You’re all caught up'
  }
  const n = NUMBER_WORDS[count] ?? String(count)
  return count === 1 ? `${n} thing needs you` : `${n} things need you`
}

export default function Home() {
  const api = useApi()
  const router = useRouter()
  const viewer = useViewer()
  const now = useNow()
  const t = useTheme()
  const apps = useResource(() => api((c) => c.applications.list()), ['applications'])
  const questions = useResource(() => api((c) => c.questions.list()), ['questions'])
  const activity = useResource(() => api((c) => c.activity.list({ query: { limit: 40 } })), ['activity'])
  const [reviewing, setReviewing] = useState<Question | null>(null)
  const isUnread = useUnreadDots(activity.data?.entries ?? [])
  const mailbox = viewer.mailbox

  const error = apps.error ?? questions.error ?? activity.error
  if (!apps.data || !questions.data || !activity.data) {
    return error ? (
      <Screen top tabs>
        <Notice testID="home-error">{error}</Notice>
      </Screen>
    ) : (
      <Loading />
    )
  }

  const open = questions.data
  const upcoming = comingUp(apps.data, now).slice(0, 4)
  const entries = activity.data.entries.filter((e) => e.undoneAt === null)
  const today = byDay(entries, now).find((day) => day.key === 0)?.entries ?? []
  const feed = today.length > 0 ? today.slice(0, 6) : entries.slice(0, 3)
  const anyUnread = entries.some(isUnread)
  const syncing = mailbox?.startDate && !mailbox.caughtUp && mailbox.status === 'active'
  const refreshing = apps.refreshing || questions.refreshing || activity.refreshing

  return (
    <>
      <Screen
        top
        tabs
        sky
        testID="home-screen"
        refreshing={refreshing}
        onRefresh={() => void Promise.all([apps.reload(), questions.reload(), activity.reload()])}
      >
        <View style={styles.header}>
          <Press
            testID="open-settings"
            accessibilityRole="button"
            accessibilityLabel="Settings"
            onPress={() => router.push('/settings')}
          >
            <LinearGradient colors={['#3b8bff', '#1d6ff2']} style={[styles.avatar, { borderColor: t.sheet }]}>
              <Text variant="bodyMedium" style={styles.avatarText}>
                {(viewer.user.name ?? viewer.user.email).slice(0, 1).toUpperCase()}
              </Text>
            </LinearGradient>
          </Press>
          <View style={{ flex: 1 }}>
            <Text variant="meta" tone="body2" testID="home-greeting">
              {greeting(now)}
            </Text>
            <Roll value={needsYouHeading(open.length)} variant="heading" testID="home-heading" />
          </View>
          <RoundButton
            testID="open-activity"
            label={anyUnread ? 'Activity, new changes' : 'Activity'}
            onPress={() => router.navigate('/activity')}
          >
            <BellIcon color={t.ink} size={20} />
            {anyUnread ? <View style={[styles.bellDot, { backgroundColor: t.accent, borderColor: t.sheet }]} /> : null}
          </RoundButton>
        </View>

        {open.length > 0 ? (
          <Group testID="needs-you">
            {open.map((q, i) => (
              <Rise key={q.id} index={i}>
                <NeedsYouRow question={q} onReview={() => setReviewing(q)} />
              </Rise>
            ))}
          </Group>
        ) : null}

        {viewer.user.onboardedAt ? null : <OnboardingCard mailbox={mailbox} />}

        {syncing ? (
          <Group testID="home-syncing">
            <Row
              leading={
                <Tile kind="closed">
                  <InboxIcon color="#fff" size={18} />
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

        {apps.data.length === 0 ? (
          <Button
            testID="add-application-button"
            label="Add your first application"
            variant="primary"
            size="large"
            onPress={() => router.push('/applications/new')}
          />
        ) : null}

        {upcoming.length > 0 ? (
          <Section
            title="Coming up"
            testID="home-upcoming"
            end={<SectionLink label="View all" testID="view-all" onPress={() => router.navigate('/applications')} />}
          >
            <Group>
              {upcoming.map((u, i) => (
                <Row
                  key={u.key}
                  testID={`upcoming-${u.key}`}
                  leading={
                    <DropIn key={u.key} delay={i * 40}>
                      <CalendarTile when={u.at} band={u.tile === 'interview' ? 'interview' : 'offer'} />
                    </DropIn>
                  }
                  title={u.title}
                  meta={u.meta}
                  onPress={() => router.push({ pathname: '/applications/[id]', params: { id: u.applicationId } })}
                />
              ))}
            </Group>
          </Section>
        ) : null}

        {feed.length > 0 ? (
          <Section title={today.length > 0 ? 'Today' : 'Latest'} testID="home-today">
            <Group>
              {feed.map((entry, i) => (
                <Rise key={entry.id} index={i}>
                  <FeedRow
                    entry={entry}
                    now={now}
                    unread={isUnread(entry)}
                    onPress={
                      entry.applicationId
                        ? () =>
                            router.push({
                              pathname: '/applications/[id]',
                              params: { id: entry.applicationId ?? '' },
                            })
                        : undefined
                    }
                  />
                </Rise>
              ))}
            </Group>
          </Section>
        ) : null}
      </Screen>
      <ReviewSheet
        question={reviewing}
        onClose={() => setReviewing(null)}
        onAnswered={() => {
          animateNextLayout(420)
          void questions.reload()
        }}
      />
    </>
  )
}

function NeedsYouRow({ question: q, onReview }: { question: Question; onReview: () => void }) {
  const subject = q.company ? `${q.company}: ` : ''
  return (
    <Row
      testID={`question-${q.id}`}
      titleLines={2}
      leading={
        <Tile kind="ask">
          <QuestionIcon color="#fff" size={18} />
        </Tile>
      }
      title={`${subject}${q.text}`}
      meta={
        <>
          {actorName(q.askedBy)}
          {q.confidence === null ? null : (
            <>
              {' · '}
              <Text variant="rowMeta" tone="warning">
                {sure(q.confidence)}
              </Text>
            </>
          )}
        </>
      }
      trailing={<Button testID={`review-${q.id}`} label="Review" variant="review" onPress={onReview} />}
    />
  )
}

function FeedRow({
  entry,
  now,
  unread,
  onPress,
}: {
  entry: ActivityEntry
  now: Date
  unread: boolean
  onPress?: () => void
}) {
  const t = useTheme()
  const d = describe(entry)
  const who = actorName(entry.actor)
  const sureText = entry.confidence !== null && entry.actor.kind !== 'you' ? `, ${sure(entry.confidence)}` : ''
  return (
    <View>
      {entry.actor.kind === 'agent' ? <Sweep token={entry.id} /> : null}
      <Row
        testID={`today-${entry.id}`}
        leading={<EventTile tile={d.tile} entry={entry} />}
        title={d.title}
        meta={`${who}${sureText} · ${ago(entry.at, now)}`}
        onPress={onPress}
        trailing={
          unread ? (
            <View accessibilityLabel="Unread" style={[styles.unread, { backgroundColor: t.accent }]} />
          ) : undefined
        }
      />
    </View>
  )
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 4 },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: RADIUS.pill,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { color: '#ffffff', fontFamily: 'Inter_600SemiBold' },
  bellDot: { position: 'absolute', top: 10, right: 11, width: 12, height: 12, borderRadius: 6, borderWidth: 2 },
  unread: { width: 8, height: 8, borderRadius: 4 },
})
