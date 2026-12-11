import type { InterviewInput } from '@job-tracker/contracts/api'
import type { Interview } from '@job-tracker/contracts/models'
import {
  INTERVIEW_KINDS,
  INTERVIEW_KIND_LABELS,
  INTERVIEW_OUTCOMES,
  INTERVIEW_OUTCOME_LABELS,
} from '@job-tracker/contracts/types'
import { useState } from 'react'
import { View } from 'react-native'

import { errorMessage } from '~/lib/api'
import { formatDateTime } from '~/lib/format'
import { localDateTime, parseRound } from '~/lib/forms'
import type { RoundDraft } from '~/lib/forms'
import { Button, Choices, Field, Notice } from '~/ui/controls'
import { Confirm, Group, Row, Section, Sheet } from '~/ui/layout'
import { CalendarTile, Tile } from '~/ui/status'
import { Text } from '~/ui/text'

type Props = {
  interviews: ReadonlyArray<Interview>
  onAdd: (round: InterviewInput) => Promise<void>
  onUpdate: (interview: Interview, round: InterviewInput) => Promise<void>
  onRemove: (interview: Interview) => Promise<void>
}

const KIND_OPTIONS = INTERVIEW_KINDS.map((value) => ({ value, label: INTERVIEW_KIND_LABELS[value] }))
const OUTCOME_OPTIONS = INTERVIEW_OUTCOMES.map((value) => ({ value, label: INTERVIEW_OUTCOME_LABELS[value] }))

type Editing = { kind: 'add' } | { kind: 'edit'; interview: Interview } | null

/** Interview rounds: add, change (kind, outcome, time, notes) and remove. */
export function Interviews({ interviews, onAdd, onUpdate, onRemove }: Props) {
  const [editing, setEditing] = useState<Editing>(null)
  const [removing, setRemoving] = useState<Interview | null>(null)
  const [removePending, setRemovePending] = useState(false)
  const [removeError, setRemoveError] = useState<string | null>(null)

  async function remove(interview: Interview) {
    setRemovePending(true)
    setRemoveError(null)
    try {
      await onRemove(interview)
      setRemoving(null)
    } catch (error) {
      setRemoveError(errorMessage(error))
    } finally {
      setRemovePending(false)
    }
  }

  return (
    <Section
      title="Interviews"
      count={interviews.length > 0 ? interviews.length : undefined}
      end={
        <Button
          testID="add-round-button"
          label="Add round"
          variant="review"
          compact
          onPress={() => setEditing({ kind: 'add' })}
        />
      }
    >
      {interviews.length === 0 ? (
        <Text variant="meta" tone="secondary" testID="no-rounds">
          No rounds yet. Add one when it gets scheduled.
        </Text>
      ) : (
        <Group testID="rounds-list">
          {interviews.map((i) => (
            <Row
              key={i.id}
              testID={`round-${i.round}`}
              muted={i.outcome === 'cancelled'}
              leading={
                i.scheduledAt ? (
                  <CalendarTile when={i.scheduledAt} month />
                ) : (
                  <Tile kind={i.outcome === 'scheduled' ? 'interview' : 'closed'}>
                    <Text variant="cardTitle" tone="onAccent">
                      {i.round}
                    </Text>
                  </Tile>
                )
              }
              title={`Round ${i.round} · ${INTERVIEW_KIND_LABELS[i.kind]}`}
              meta={`${INTERVIEW_OUTCOME_LABELS[i.outcome]} · ${i.scheduledAt ? formatDateTime(i.scheduledAt) : 'Not scheduled'}${i.notes ? ` · ${i.notes}` : ''}`}
              onPress={() => setEditing({ kind: 'edit', interview: i })}
            />
          ))}
        </Group>
      )}

      <RoundSheet
        key={editing?.kind === 'edit' ? editing.interview.id : editing?.kind}
        editing={editing}
        nextRound={interviews.length + 1}
        onClose={() => setEditing(null)}
        onSave={async (round) => {
          if (editing?.kind === 'edit') {
            await onUpdate(editing.interview, round)
          } else {
            await onAdd(round)
          }
          setEditing(null)
        }}
        onRemove={() => {
          if (editing?.kind === 'edit') {
            setRemoving(editing.interview)
            setEditing(null)
          }
        }}
      />
      <Confirm
        testID="remove-round"
        visible={removing !== null}
        title={`Remove round ${removing?.round ?? ''}?`}
        body="The round is deleted from this application. It can’t be undone."
        confirmLabel="Remove round"
        pending={removePending}
        error={removeError ? <Notice testID="remove-round-error">{removeError}</Notice> : null}
        onClose={() => setRemoving(null)}
        onConfirm={() => {
          if (removing) {
            void remove(removing)
          }
        }}
      />
    </Section>
  )
}

function RoundSheet({
  editing,
  nextRound,
  onClose,
  onSave,
  onRemove,
}: {
  editing: Editing
  nextRound: number
  onClose: () => void
  onSave: (round: InterviewInput) => Promise<void>
  onRemove: () => void
}) {
  const existing = editing?.kind === 'edit' ? editing.interview : null
  const [draft, setDraft] = useState<RoundDraft>({
    kind: existing?.kind ?? 'other',
    outcome: existing?.outcome ?? 'scheduled',
    scheduledAt: existing?.scheduledAt ? localDateTime(existing.scheduledAt) : '',
    notes: existing?.notes ?? '',
  })
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit() {
    const parsed = parseRound(draft)
    if (!parsed.ok) {
      setError(parsed.error)
      return
    }
    setPending(true)
    setError(null)
    try {
      await onSave(parsed.value)
    } catch (error_) {
      setError(errorMessage(error_))
    } finally {
      setPending(false)
    }
  }

  return (
    <Sheet
      visible={editing !== null}
      onClose={onClose}
      title={existing ? `Round ${existing.round}` : `Round ${nextRound}`}
      testID="round-sheet"
    >
      <View style={{ gap: 6 }}>
        <Text variant="small" tone="body2">
          Kind
        </Text>
        <Choices
          wrap
          label="Kind"
          testID="round-kind"
          value={draft.kind}
          options={KIND_OPTIONS}
          onChange={(kind) => setDraft((d) => ({ ...d, kind }))}
        />
      </View>
      <View style={{ gap: 6 }}>
        <Text variant="small" tone="body2">
          Outcome
        </Text>
        <Choices
          wrap
          label="Outcome"
          testID="round-outcome"
          value={draft.outcome}
          options={OUTCOME_OPTIONS}
          onChange={(outcome) => setDraft((d) => ({ ...d, outcome }))}
        />
      </View>
      <Field
        testID="round-when-input"
        label="When"
        value={draft.scheduledAt}
        onChangeText={(scheduledAt) => setDraft((d) => ({ ...d, scheduledAt }))}
        placeholder="YYYY-MM-DD HH:mm"
        autoCapitalize="none"
        autoCorrect={false}
        hint="Local time, like 2026-03-14 15:30. Leave empty if it isn’t scheduled."
      />
      <Field
        testID="round-notes-input"
        label="Notes"
        value={draft.notes}
        onChangeText={(notes) => setDraft((d) => ({ ...d, notes }))}
      />
      {error ? <Notice testID="round-error">{error}</Notice> : null}
      <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 8 }}>
        {existing ? <Button testID="round-remove" label="Remove" variant="ghost" onPress={onRemove} /> : null}
        <Button testID="round-cancel" label="Cancel" onPress={onClose} />
        <Button
          testID="round-save"
          label={pending ? 'Saving…' : existing ? 'Save round' : 'Add round'}
          variant="primary"
          loading={pending}
          onPress={() => void submit()}
        />
      </View>
    </Sheet>
  )
}
