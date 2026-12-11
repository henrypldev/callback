import type { ApplicationSummary } from '@job-tracker/contracts/models'
import { changedAt } from '@job-tracker/domain/applications'
import { useRouter } from 'expo-router'
import { useState } from 'react'
import { View } from 'react-native'

import { QuestionIcon } from '~/ui/icons'
import { Row } from '~/ui/layout'
import { Rise, Sweep } from '~/ui/motion'
import { StatusTile, Tile } from '~/ui/status'
import { Text } from '~/ui/text'

import { rowNext } from './ApplicationNext'

/** Changes by an agent get the sweep; yours and the inbox's don't. */
export const agentToken = (app: ApplicationSummary) =>
  app.lastChange?.actor.kind === 'agent' ? `${changedAt(app).getTime()}:${app.lastChange.actor.name}` : null

/**
 * One application in a list: its tile (orange when it needs you), company, and
 * "role · what's next". Rises in at `index` in its list.
 */
export function ApplicationRow({
  app,
  now,
  index = 0,
  sweepDelay = 0,
}: {
  app: ApplicationSummary
  /** Pass the list's clock; without it the row keeps the time it was first drawn. */
  now?: Date
  index?: number
  sweepDelay?: number
}) {
  const router = useRouter()
  const [drawnAt] = useState(() => new Date())
  const next = rowNext(app, now ?? drawnAt)
  return (
    <Rise index={index}>
      <View>
        <Row
          testID={`application-${app.id}`}
          leading={
            app.question ? (
              <Tile kind="needs">
                <QuestionIcon color="#fff" size={18} />
              </Tile>
            ) : (
              <StatusTile status={app.status} />
            )
          }
          title={app.company}
          onPress={() => router.push({ pathname: '/applications/[id]', params: { id: app.id } })}
          meta={
            <>
              {`${app.role} · `}
              <Text variant="rowMeta" tone={next.needs ? 'warning' : 'secondary'}>
                {next.text}
              </Text>
            </>
          }
        />
        <Sweep token={agentToken(app)} delay={sweepDelay} />
      </View>
    </Rise>
  )
}
