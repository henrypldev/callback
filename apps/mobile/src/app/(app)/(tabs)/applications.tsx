import { APPLICATION_STATUSES, STATUS_LABELS } from '@job-tracker/contracts/types'
import type { ApplicationStatus } from '@job-tracker/contracts/types'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useState } from 'react'
import { View } from 'react-native'

import { ApplicationRow } from '~/features/ApplicationRow'
import { useApi } from '~/lib/connection'
import { useResource } from '~/lib/resource'
import { Button, Choices, Field, Notice } from '~/ui/controls'
import { Group, Loading, Screen, Section } from '~/ui/layout'
import { STATUS_LOOK } from '~/ui/status'
import { Text } from '~/ui/text'
import { useTheme } from '~/ui/theme'

type Filter = ApplicationStatus | 'all'

const isStatus = (value: string | undefined): value is ApplicationStatus =>
  APPLICATION_STATUSES.some((s) => s === value)

export default function Applications() {
  const api = useApi()
  const router = useRouter()
  const t = useTheme()
  const params = useLocalSearchParams<{ status?: string }>()
  const filter: Filter = isStatus(params.status) ? params.status : 'all'
  const [query, setQuery] = useState('')
  const apps = useResource(() => api((c) => c.applications.list()), ['applications'])

  if (!apps.data) {
    return apps.error ? (
      <Screen top>
        <Notice testID="applications-error">{apps.error}</Notice>
      </Screen>
    ) : (
      <Loading />
    )
  }

  const list = apps.data
  const needle = query.trim().toLowerCase()
  const visible = list
    .filter((a) => filter === 'all' || a.status === filter)
    .filter((a) => !needle || [a.company, a.role, a.location ?? ''].some((text) => text.toLowerCase().includes(needle)))

  return (
    <Screen top testID="applications-screen" refreshing={apps.refreshing} onRefresh={() => void apps.reload()} gap={16}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Text variant="pageTitle">Applications</Text>
        <Button
          testID="add-application-button"
          label="Add"
          variant="primary"
          compact
          onPress={() => router.push('/applications/new')}
        />
      </View>
      <Field
        testID="search-input"
        label="Search"
        value={query}
        onChangeText={setQuery}
        placeholder="Company, role or place"
        autoCapitalize="none"
        autoCorrect={false}
        clearButtonMode="while-editing"
        returnKeyType="search"
      />
      <Choices
        label="Filter by status"
        testID="filter"
        value={filter}
        onChange={(next) => router.setParams({ status: next === 'all' ? undefined : next })}
        options={[
          { value: 'all', label: 'All', count: list.length },
          ...APPLICATION_STATUSES.map((s) => ({
            value: s,
            label: STATUS_LABELS[s],
            count: list.filter((a) => a.status === s).length,
            dot: STATUS_LOOK[s].dot(t),
          })),
        ]}
      />
      <Section title={filter === 'all' ? 'All' : STATUS_LABELS[filter]} count={visible.length}>
        {visible.length > 0 ? (
          <Group testID="applications-list">
            {visible.map((app) => (
              <ApplicationRow key={app.id} app={app} />
            ))}
          </Group>
        ) : (
          <View testID="applications-empty">
            <Text variant="meta" tone="secondary">
              {list.length === 0 ? 'No applications yet.' : 'Nothing matches right now.'}
            </Text>
          </View>
        )}
      </Section>
    </Screen>
  )
}
