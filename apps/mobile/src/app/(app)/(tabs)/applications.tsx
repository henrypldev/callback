import type { ApplicationSummary } from '@job-tracker/contracts/models'
import { PIPELINE_GROUPS, PIPELINE_GROUP_LABELS } from '@job-tracker/contracts/types'
import type { PipelineGroup } from '@job-tracker/contracts/types'
import { GROUP_ORDER, changedAt, groupCounts, grouped, matchesFilter } from '@job-tracker/domain/applications'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useState } from 'react'
import { View } from 'react-native'

import { ApplicationRow, agentToken } from '~/features/ApplicationRow'
import { useApi } from '~/lib/connection'
import { useNow } from '~/lib/format'
import { useResource } from '~/lib/resource'
import { Choices, Notice, SearchField } from '~/ui/controls'
import { PlusIcon } from '~/ui/icons'
import { Group, Loading, PageHeader, RoundButton, Screen, Section, SectionLink } from '~/ui/layout'
import { MS, animateNextLayout } from '~/ui/motion'
import { Text } from '~/ui/text'
import { useTheme } from '~/ui/theme'

type Filter = PipelineGroup | 'all'

/** Under "All", each group shows this many rows and a "See all". */
const PREVIEW = 5

/** Agent changes this close together sweep one after another instead of all at once. */
const BATCH_MS = 120_000

const isGroup = (value: string | undefined): value is PipelineGroup => PIPELINE_GROUPS.some((g) => g === value)

const matchesQuery = (app: ApplicationSummary, needle: string) =>
  !needle || [app.company, app.role, app.location ?? ''].some((text) => text.toLowerCase().includes(needle))

/** Each row's place in the latest batch of agent changes, oldest first, so the sweeps follow the order they happened. */
function sweepOrder(apps: ReadonlyArray<ApplicationSummary>): Map<string, number> {
  const changed = apps
    .filter((a) => agentToken(a) !== null)
    .sort((a, b) => changedAt(a).getTime() - changedAt(b).getTime())
  const newest = changed.at(-1)
  if (!newest) {
    return new Map()
  }
  const batch = changed.filter((a) => changedAt(newest).getTime() - changedAt(a).getTime() < BATCH_MS)
  return new Map(batch.map((a, i) => [a.id, i]))
}

export default function Applications() {
  const api = useApi()
  const router = useRouter()
  const t = useTheme()
  const now = useNow()
  const params = useLocalSearchParams<{ group?: string }>()
  const filter: Filter = isGroup(params.group) ? params.group : 'all'
  const [query, setQuery] = useState('')
  const apps = useResource(() => api((c) => c.applications.list()), ['applications'])

  if (!apps.data) {
    return apps.error ? (
      <Screen top tabs>
        <Notice testID="applications-error">{apps.error}</Notice>
      </Screen>
    ) : (
      <Loading />
    )
  }

  const list = apps.data
  const counts = groupCounts(list)
  const needle = query.trim().toLowerCase()
  const visible = list.filter((a) => matchesFilter(filter, a, now) && matchesQuery(a, needle))
  const sections = grouped(visible).map(({ group, apps: inGroup }) => ({
    group,
    total: inGroup.length,
    rows: filter === 'all' ? inGroup.slice(0, PREVIEW) : inGroup,
  }))
  const firstIndex = sections.map((_, i) => sections.slice(0, i).reduce((sum, s) => sum + s.rows.length, 0))
  const sweeps = sweepOrder(visible)

  const show = (next: Filter) => {
    animateNextLayout()
    router.setParams({ group: next === 'all' ? undefined : next })
  }

  return (
    <Screen top tabs testID="applications-screen" refreshing={apps.refreshing} onRefresh={() => void apps.reload()}>
      <PageHeader
        title="Applications"
        end={
          <RoundButton
            testID="add-application-button"
            label="Add application"
            onPress={() => router.push('/applications/new')}
          >
            <PlusIcon color={t.ink} size={20} />
          </RoundButton>
        }
      />
      <SearchField
        testID="search-input"
        accessibilityLabel="Search applications"
        placeholder={`Search ${list.length} applications`}
        value={query}
        onChangeText={(next) => {
          animateNextLayout()
          setQuery(next)
        }}
      />
      <Choices
        label="Filter"
        testID="filter"
        value={filter}
        onChange={show}
        options={[
          { value: 'all', label: 'All', count: list.length },
          ...GROUP_ORDER.map((g) => ({ value: g, label: PIPELINE_GROUP_LABELS[g], count: counts[g] })),
        ]}
      />
      {sections.length === 0 ? (
        <View testID="applications-empty" style={{ paddingHorizontal: 4 }}>
          <Text variant="meta" tone="secondary">
            {list.length === 0 ? 'No applications yet. Add one with +, or connect your inbox.' : 'Nothing matches.'}
          </Text>
        </View>
      ) : (
        sections.map(({ group, total, rows }, s) => (
          <Section
            key={group}
            testID={`group-${group}`}
            title={PIPELINE_GROUP_LABELS[group]}
            count={total}
            end={
              rows.length < total ? (
                <SectionLink testID={`see-all-${group}`} label="See all" onPress={() => show(group)} />
              ) : null
            }
          >
            <Group testID={`applications-${group}`}>
              {rows.map((app, i) => (
                <ApplicationRow
                  key={app.id}
                  app={app}
                  now={now}
                  index={(firstIndex[s] ?? 0) + i}
                  sweepDelay={(sweeps.get(app.id) ?? 0) * MS.sweep}
                />
              ))}
            </Group>
          </Section>
        ))
      )}
    </Screen>
  )
}
