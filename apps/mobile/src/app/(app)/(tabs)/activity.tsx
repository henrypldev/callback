import type { ActivityEntry } from '@job-tracker/contracts/models'
import { AGENT_CLIENT_LABELS } from '@job-tracker/contracts/types'
import { byDay, matchesActor } from '@job-tracker/domain/describe'
import type { ActorFilter } from '@job-tracker/domain/describe'
import { dayHeading } from '@job-tracker/domain/format'
import { Fragment, useState } from 'react'
import { View } from 'react-native'

import { ActivityRow, ActivityWhy } from '~/features/ActivityFeed'
import { connectedAgents } from '~/features/AgentCards'
import { errorMessage } from '~/lib/api'
import { useApi } from '~/lib/connection'
import { useNow } from '~/lib/format'
import { useResource } from '~/lib/resource'
import { useUnreadDots } from '~/lib/unread'
import { Button, Choices, Notice } from '~/ui/controls'
import { Loading, PageHeader, Screen, Section } from '~/ui/layout'
import { animateNextLayout } from '~/ui/motion'
import { Text } from '~/ui/text'

interface Older {
  entries: ReadonlyArray<ActivityEntry>
  nextBefore: Date | null
}

export default function Activity() {
  const api = useApi()
  const now = useNow()
  const page = useResource(() => api((c) => c.activity.list({ query: { limit: 100 } })), ['activity'])
  const tokens = useResource(() => api((c) => c.tokens.list()), ['tokens'])
  const [filter, setFilter] = useState<ActorFilter>('everyone')
  const [open, setOpen] = useState<string | null>(null)
  const [older, setOlder] = useState<Older | null>(null)
  const [loadingOlder, setLoadingOlder] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [seenAtOpen, setSeenAtOpen] = useState<ReadonlySet<string> | null>(null)
  const first = page.data?.entries ?? []
  if (seenAtOpen === null && page.data) {
    setSeenAtOpen(new Set(first.map((e) => e.id)))
  }
  const isUnread = useUnreadDots(first)

  if (!page.data) {
    return page.error ? (
      <Screen top tabs>
        <Notice testID="activity-error">{page.error}</Notice>
      </Screen>
    ) : (
      <Loading />
    )
  }

  const firstIds = new Set(first.map((e) => e.id))
  const entries = [...first, ...(older?.entries ?? []).filter((e) => !firstIds.has(e.id))]
  const nextBefore = older ? older.nextBefore : page.data.nextBefore
  const agentNames = [
    ...new Set([
      ...connectedAgents(tokens.data ?? []).map((a) => (a.client === 'other' ? a.name : AGENT_CLIENT_LABELS[a.client])),
      ...entries.flatMap((e) => (e.actor.kind === 'agent' ? [e.actor.name] : [])),
    ]),
  ]
  const chips: Array<{ value: ActorFilter; label: string }> = [
    { value: 'everyone', label: 'Everyone' },
    { value: 'inbox', label: 'Inbox' },
    ...agentNames.map((name) => ({ value: `agent:${name}` as const, label: name })),
    { value: 'you', label: 'You' },
  ]
  const days = byDay(
    entries.filter((e) => matchesActor(filter, e.actor)),
    now,
  )
  const order = days.flatMap((day) => day.entries.map((e) => e.id))
  const arrivedLive = (entry: ActivityEntry) =>
    entry.actor.kind === 'agent' && firstIds.has(entry.id) && seenAtOpen !== null && !seenAtOpen.has(entry.id)

  function toggle(id: string) {
    animateNextLayout()
    setOpen(open === id ? null : id)
  }

  async function loadOlder() {
    if (!nextBefore) {
      return
    }
    setLoadingOlder(true)
    setError(null)
    try {
      const next = await api((c) => c.activity.list({ query: { before: nextBefore, limit: 100 } }))
      setOlder({ entries: [...(older?.entries ?? []), ...next.entries], nextBefore: next.nextBefore })
    } catch (error_) {
      setError(errorMessage(error_))
    } finally {
      setLoadingOlder(false)
    }
  }

  return (
    <Screen
      top
      tabs
      testID="activity-screen"
      refreshing={page.refreshing}
      onRefresh={() => {
        setOlder(null)
        void page.reload()
      }}
    >
      <PageHeader title="Activity" />
      <Choices
        label="Who made the change"
        testID="activity-filter"
        options={chips}
        value={filter}
        onChange={(value) => {
          animateNextLayout()
          setFilter(value)
          setOpen(null)
        }}
      />

      {days.length === 0 ? (
        <Text variant="meta" tone="secondary" testID="activity-empty" style={{ paddingHorizontal: 4 }}>
          {filter === 'everyone' ? 'Nothing has changed yet.' : 'No changes by them yet.'}
        </Text>
      ) : null}

      {days.map((day) => (
        <Section key={day.key} title={dayHeading(day.first, now)}>
          <View>
            {day.entries.map((entry, i) => (
              <Fragment key={entry.id}>
                <ActivityRow
                  entry={entry}
                  index={order.indexOf(entry.id)}
                  first={i === 0 || day.entries[i - 1]?.id === open}
                  last={i === day.entries.length - 1 || entry.id === open}
                  unread={isUnread(entry)}
                  arrivedLive={arrivedLive(entry)}
                  onPress={() => toggle(entry.id)}
                />
                {entry.id === open ? <ActivityWhy entry={entry} now={now} /> : null}
              </Fragment>
            ))}
          </View>
        </Section>
      ))}

      {error ? <Notice testID="activity-older-error">{error}</Notice> : null}
      {nextBefore ? (
        <Button
          testID="activity-older"
          label="Show older changes"
          loading={loadingOlder}
          onPress={() => void loadOlder()}
        />
      ) : null}
    </Screen>
  )
}
