import type { ActivityEntry } from '@job-tracker/contracts/models'
import { describe } from '@job-tracker/domain/describe'
import { actorName, ago } from '@job-tracker/domain/format'

import { Group, Row, Section } from '~/ui/layout'
import { Rise } from '~/ui/motion'
import { EventTile } from '~/ui/status'
import { Text } from '~/ui/text'
import { FONT } from '~/ui/theme'

/** Everything that happened to one application, newest first: "by **Claude** · from the calendar invite · 6h ago". */
export function ApplicationHistory({ activity, now }: { activity: ReadonlyArray<ActivityEntry>; now: Date }) {
  if (activity.length === 0) {
    return null
  }
  return (
    <Section title="History" testID="history">
      <Group testID="history-list">
        {activity.map((entry, i) => {
          const d = describe(entry)
          const facts = [...d.details, entry.evidence?.from ? `from ${entry.evidence.from}` : '', ago(entry.at, now)]
          return (
            <Rise key={entry.id} index={i}>
              <Row
                testID={`event-${i}`}
                align="flex-start"
                titleLines={2}
                muted={entry.undoneAt !== null}
                leading={<EventTile tile={d.tile} entry={entry} size="md" />}
                title={d.title}
                meta={
                  <>
                    {`${d.preposition} `}
                    <Text variant="rowMeta" style={{ fontFamily: FONT.medium }}>
                      {entry.actor.kind === 'you' ? 'you' : actorName(entry.actor)}
                    </Text>
                    {facts.flatMap((fact) => (fact === '' ? [] : [` · ${fact}`])).join('')}
                    {entry.undoneAt ? ' · undone' : ''}
                  </>
                }
              />
            </Rise>
          )
        })}
      </Group>
    </Section>
  )
}
