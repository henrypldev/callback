import type { ApplicationInput } from '@job-tracker/contracts/api'
import { APPLICATION_STATUSES, STATUS_LABELS } from '@job-tracker/contracts/types'
import { useState } from 'react'
import { View } from 'react-native'

import { errorMessage } from '~/lib/api'
import { appliedDay, isoDay, parseApplication } from '~/lib/forms'
import type { ApplicationDraft } from '~/lib/forms'
import { Button, Choices, Field, Notice } from '~/ui/controls'
import { GroupBody } from '~/ui/layout'
import { STATUS_LOOK } from '~/ui/status'
import { Text } from '~/ui/text'
import { useTheme } from '~/ui/theme'

/** One form for a new application and for editing one: same fields as the web app. */
export function ApplicationForm({
  initial,
  submitLabel,
  onSave,
  onCancel,
}: {
  initial?: Partial<ApplicationInput>
  submitLabel: string
  onSave: (values: ApplicationInput) => Promise<void>
  onCancel?: () => void
}) {
  const t = useTheme()
  const [draft, setDraft] = useState<ApplicationDraft>({
    company: initial?.company ?? '',
    role: initial?.role ?? '',
    status: initial?.status ?? 'applied',
    appliedAt: initial?.appliedAt ? appliedDay(initial.appliedAt) : isoDay(),
    location: initial?.location ?? '',
    companyDomain: initial?.companyDomain ?? '',
    jobUrl: initial?.jobUrl ?? '',
    notes: initial?.notes ?? '',
    salary: initial?.salary ?? null,
  })
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const set =
    <K extends keyof ApplicationDraft>(key: K) =>
    (value: ApplicationDraft[K]) =>
      setDraft((d) => ({ ...d, [key]: value }))

  async function submit() {
    const parsed = parseApplication(draft)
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
      setPending(false)
    }
  }

  return (
    <GroupBody gap={16} testID="application-form">
      <Field
        testID="company-input"
        label="Company"
        value={draft.company}
        onChangeText={set('company')}
        placeholder="Acme"
        autoCapitalize="words"
      />
      <Field
        testID="role-input"
        label="Role"
        value={draft.role}
        onChangeText={set('role')}
        placeholder="Senior React Native Engineer"
        autoCapitalize="words"
      />
      <View style={{ gap: 6 }}>
        <Text variant="small" tone="body2">
          Status
        </Text>
        <Choices
          wrap
          label="Status"
          testID="status-choice"
          value={draft.status}
          onChange={set('status')}
          options={APPLICATION_STATUSES.map((s) => ({ value: s, label: STATUS_LABELS[s], dot: STATUS_LOOK[s].dot(t) }))}
        />
      </View>
      <Field
        testID="applied-input"
        label="Applied on"
        value={draft.appliedAt}
        onChangeText={set('appliedAt')}
        placeholder="YYYY-MM-DD"
        autoCapitalize="none"
        autoCorrect={false}
        hint="Year-month-day, like 2026-03-14"
      />
      <Field
        testID="location-input"
        label="Location"
        value={draft.location}
        onChangeText={set('location')}
        placeholder="Remote"
      />
      <Field
        testID="domain-input"
        label="Email domain"
        value={draft.companyDomain}
        onChangeText={set('companyDomain')}
        placeholder="acme.com"
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
        hint="Helps match their emails later"
      />
      <Field
        testID="url-input"
        label="Job posting URL"
        value={draft.jobUrl}
        onChangeText={set('jobUrl')}
        placeholder="https://"
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
      />
      <Field testID="notes-input" label="Notes" value={draft.notes} onChangeText={set('notes')} multiline />
      {error ? <Notice testID="form-error">{error}</Notice> : null}
      <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 8 }}>
        {onCancel ? <Button testID="form-cancel" label="Cancel" onPress={onCancel} /> : null}
        <Button
          testID="form-submit"
          label={pending ? 'Saving…' : submitLabel}
          variant="primary"
          loading={pending}
          onPress={() => void submit()}
        />
      </View>
    </GroupBody>
  )
}
