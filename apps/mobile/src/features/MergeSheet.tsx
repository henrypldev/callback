import type { MergeTarget } from '@job-tracker/contracts/api'
import { STATUS_LABELS } from '@job-tracker/contracts/types'
import { useState } from 'react'
import { Pressable, View } from 'react-native'

import { errorMessage } from '~/lib/api'
import { Button, Notice } from '~/ui/controls'
import { Group, Sheet } from '~/ui/layout'
import { Text } from '~/ui/text'
import { useTheme } from '~/ui/theme'

/**
 * Folds this application into another one. A merge deletes this application,
 * which an agent token may not do, so it needs the device token.
 */
export function MergeSheet({
  company,
  targets,
  visible,
  onClose,
  onMerge,
}: {
  company: string
  targets: ReadonlyArray<typeof MergeTarget.Type>
  visible: boolean
  onClose: () => void
  onMerge: (targetId: string) => Promise<void>
}) {
  const t = useTheme()
  const [picked, setPicked] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const chosen = picked ?? targets[0]?.id ?? null

  async function submit() {
    if (!chosen) {
      return
    }
    setPending(true)
    setError(null)
    try {
      await onMerge(chosen)
      onClose()
    } catch (error_) {
      setError(errorMessage(error_))
    } finally {
      setPending(false)
    }
  }

  return (
    <Sheet visible={visible} onClose={onClose} title={`Merge ${company} into…`} testID="merge-sheet">
      <Text variant="meta" tone="body2">
        Its emails, interview rounds and history move to the application you pick. An outcome on either one (offer,
        rejection, withdrawal) is kept. Emails that mention {company} will go there from now on.
      </Text>
      <Group>
        {targets.map((target) => {
          const selected = target.id === chosen
          return (
            <Pressable
              key={target.id}
              testID={`merge-target-${target.id}`}
              accessibilityRole="radio"
              accessibilityState={{ selected }}
              accessibilityLabel={`${target.company}, ${target.role}`}
              onPress={() => setPicked(target.id)}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 }}
            >
              <View
                style={{
                  width: 20,
                  height: 20,
                  borderRadius: 10,
                  borderWidth: 2,
                  borderColor: selected ? t.accent : t.border,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                {selected ? (
                  <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: t.accent }} />
                ) : null}
              </View>
              <View style={{ flex: 1 }}>
                <Text variant="bodyMedium">
                  {target.company} · {target.role}
                </Text>
                <Text variant="meta" tone="secondary">
                  {STATUS_LABELS[target.status]}
                  {target.likely ? ' · likely the same job' : ''}
                </Text>
              </View>
            </Pressable>
          )
        })}
      </Group>
      {error ? <Notice testID="merge-error">{error}</Notice> : null}
      <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 8 }}>
        <Button testID="merge-cancel" label="Cancel" onPress={onClose} />
        <Button
          testID="merge-confirm"
          label={pending ? 'Merging…' : 'Merge'}
          variant="primary"
          loading={pending}
          onPress={() => void submit()}
        />
      </View>
    </Sheet>
  )
}
