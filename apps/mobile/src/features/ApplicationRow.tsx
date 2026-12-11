import type { ApplicationSummary } from '@job-tracker/contracts/models'
import { useRouter } from 'expo-router'
import { View } from 'react-native'

import { daysAgo } from '~/lib/format'
import { Row } from '~/ui/layout'
import { StatusPill, StatusTile } from '~/ui/status'
import { Text } from '~/ui/text'

/** One application in a list: status tile, company, role, status and recency. */
export function ApplicationRow({ app }: { app: ApplicationSummary }) {
  const router = useRouter()
  const rounds = app.interviews.filter((i) => i.outcome !== 'cancelled').length
  return (
    <Row
      testID={`application-${app.id}`}
      leading={<StatusTile status={app.status} />}
      title={app.company}
      onPress={() => router.push({ pathname: '/applications/[id]', params: { id: app.id } })}
      meta={`${app.role}${app.source === 'email' ? ' · from your inbox' : ''}${rounds > 0 ? ` · ${rounds} ${rounds === 1 ? 'round' : 'rounds'}` : ''}`}
      trailing={
        <View style={{ alignItems: 'flex-end', gap: 4 }}>
          <StatusPill status={app.status} />
          <Text variant="small" tone="count" style={{ fontWeight: '400' }}>
            {daysAgo(app.lastActivityAt)}
          </Text>
        </View>
      }
    />
  )
}
