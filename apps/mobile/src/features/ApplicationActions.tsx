import { APPLICATION_STATUSES, STATUS_LABELS } from '@job-tracker/contracts/types'
import type { ApplicationStatus } from '@job-tracker/contracts/types'

import { TickIcon } from '~/ui/icons'
import { Group, Row, Sheet } from '~/ui/layout'
import { StatusTile } from '~/ui/status'
import { useTheme } from '~/ui/theme'

export type Action = 'edit' | 'merge' | 'delete'

/** What the "More" button offers. Merge shows only when there is something to merge into. */
export function ActionsSheet({
  visible,
  company,
  mergeHint,
  onClose,
  onPick,
}: {
  visible: boolean
  company: string
  /** Null when no other application could be merged with this one. */
  mergeHint: string | null
  onClose: () => void
  onPick: (action: Action) => void
}) {
  return (
    <Sheet visible={visible} onClose={onClose} title={company} testID="actions-sheet">
      <Group>
        <Row
          testID="edit-button"
          title="Edit application"
          meta="Role, place, link and notes"
          onPress={() => onPick('edit')}
        />
        {mergeHint === null ? null : (
          <Row testID="merge-button" title="Merge into…" meta={mergeHint} onPress={() => onPick('merge')} />
        )}
        <Row
          testID="delete-button"
          title="Delete application"
          meta="With its rounds and history"
          onPress={() => onPick('delete')}
        />
      </Group>
    </Sheet>
  )
}

/** The five statuses, the current one ticked. */
export function StatusSheet({
  visible,
  status,
  onClose,
  onPick,
}: {
  visible: boolean
  status: ApplicationStatus
  onClose: () => void
  onPick: (status: ApplicationStatus) => void
}) {
  const t = useTheme()
  return (
    <Sheet visible={visible} onClose={onClose} title="Change status" testID="status-sheet">
      <Group>
        {APPLICATION_STATUSES.map((s) => (
          <Row
            key={s}
            testID={`status-${s}`}
            leading={<StatusTile status={s} size="md" />}
            title={STATUS_LABELS[s]}
            trailing={s === status ? <TickIcon color={t.accent} size={20} /> : null}
            onPress={() => onPick(s)}
          />
        ))}
      </Group>
    </Sheet>
  )
}
