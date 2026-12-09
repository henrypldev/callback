import { SegmentedControl, SegmentedControlIndicator, SegmentedControlItem } from '@ui-sdk/react/segmented-control'

import { STATUS_LABELS } from '~/domain/types'
import type { ApplicationStatus } from '~/domain/types'
import { useSyncedState } from '~/lib/useSyncedState'

export const STATUS_TONE: Record<ApplicationStatus, { bg: string; ink: string }> = {
  applied: { bg: 'bg-sky', ink: 'text-sky-ink' },
  interviewing: { bg: 'bg-lavender', ink: 'text-lavender-ink' },
  offer: { bg: 'bg-sage', ink: 'text-sage-ink' },
  rejected: { bg: 'bg-peach', ink: 'text-peach-ink' },
  withdrawn: { bg: 'bg-stone', ink: 'text-stone-ink' },
}

export function StatusPill({ status }: { status: ApplicationStatus }) {
  const tone = STATUS_TONE[status]
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${tone.bg} ${tone.ink}`}>
      {STATUS_LABELS[status]}
    </span>
  )
}

/** Pastel square with the company initial, echoing GoP's section icons. */
export function CompanyTile({
  company,
  status,
  size = 'md',
}: {
  company: string
  status: ApplicationStatus
  size?: 'md' | 'lg'
}) {
  const tone = STATUS_TONE[status]
  const dims = size === 'lg' ? 'size-14 text-2xl rounded-2xl' : 'size-10 text-lg rounded-xl'
  return (
    <span className={`grid shrink-0 place-items-center font-serif ${dims} ${tone.bg} ${tone.ink}`}>
      {company.trim().charAt(0).toUpperCase() || '?'}
    </span>
  )
}

export function formatDay(d: Date | string | number) {
  return new Date(d).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
}

export function daysAgo(d: Date | string | number) {
  const days = Math.floor((Date.now() - new Date(d).getTime()) / 86_400_000)
  if (days <= 0) {
    return 'today'
  }
  if (days === 1) {
    return 'yesterday'
  }
  return `${days} days ago`
}

const STATUS_DOT: Record<ApplicationStatus, string> = {
  applied: 'bg-sky-ink/60',
  interviewing: 'bg-lavender-ink/70',
  offer: 'bg-sage-ink',
  rejected: 'bg-peach-ink/50',
  withdrawn: 'bg-stone-ink/40',
}

/**
 * One row of status choices. A SegmentedControl gives it radio semantics, one
 * tab stop and arrow keys, which a row of plain buttons didn't have.
 */
export function StatusPicker<T extends string>({
  label,
  options,
  value,
  onValueChange,
}: {
  label: string
  options: ReadonlyArray<{ value: T; label: string; count?: number; status?: ApplicationStatus }>
  value: T
  /** A rejected Promise puts the previous choice back. */
  onValueChange: (value: T) => void | Promise<void>
}) {
  const [shown, setShown] = useSyncedState(value)
  return (
    <SegmentedControl
      aria-label={label}
      value={shown}
      onValueChange={(next) => {
        const match = options.find((o) => o.value === next)
        if (match) {
          setShown(match.value)
          Promise.resolve(onValueChange(match.value)).catch(() => setShown(value))
        }
      }}
      className="segmented"
    >
      <SegmentedControlIndicator className="segmented-indicator" />
      {options.map((o) => (
        <SegmentedControlItem key={o.value} value={o.value} className="segmented-item">
          {o.status && <span aria-hidden="true" className={`size-1.5 rounded-full ${STATUS_DOT[o.status]}`} />}
          {o.label}
          {o.count !== undefined && <span className="segmented-count">{o.count}</span>}
        </SegmentedControlItem>
      ))}
    </SegmentedControl>
  )
}
