import { STATUS_LABELS } from '@job-tracker/contracts/types'
import type { ApplicationStatus } from '@job-tracker/contracts/types'
import { SegmentedControl, SegmentedControlIndicator, SegmentedControlItem } from '@ui-sdk/react/segmented-control'
import type { ReactNode, SVGProps } from 'react'

import { useSyncedState } from '~/lib/useSyncedState'

import { CheckIcon, CrossIcon, SendIcon, UndoIcon, VideoIcon } from './ui/icons'

type TileKind = 'applied' | 'interview' | 'offer' | 'closed'

/** Each status maps to an event kind of the design system: its tile, glyph and pill. */
export const STATUS_LOOK: Record<
  ApplicationStatus,
  { tile: TileKind; pill: string; dot: string; Icon: (p: SVGProps<SVGSVGElement>) => ReactNode }
> = {
  applied: { tile: 'applied', pill: 'applied', dot: 'var(--purple)', Icon: SendIcon },
  interviewing: { tile: 'interview', pill: 'interviewing', dot: 'var(--accent)', Icon: VideoIcon },
  offer: { tile: 'offer', pill: 'offer', dot: 'var(--live)', Icon: CheckIcon },
  rejected: { tile: 'closed', pill: 'closed', dot: 'var(--tile-closed-bottom)', Icon: CrossIcon },
  withdrawn: { tile: 'closed', pill: 'closed', dot: 'var(--tile-closed-bottom)', Icon: UndoIcon },
}

/** Rejections and withdrawals share calm grey: never red. */
export function StatusPill({ status }: { status: ApplicationStatus }) {
  return <span className={`cb-pill cb-pill--${STATUS_LOOK[status].pill}`}>{STATUS_LABELS[status]}</span>
}

/** Gradient icon tile that says what state an application is in. */
export function StatusTile({ status, size = 'lg' }: { status: ApplicationStatus; size?: 'xl' | 'lg' | 'md' | 'sm' }) {
  const { tile, Icon } = STATUS_LOOK[status]
  const sized = size === 'lg' ? '' : `cb-tile--${size}`
  return (
    <span className={`cb-tile ${sized} cb-tile--${tile}`}>
      <Icon />
    </span>
  )
}

export function formatDay(d: Date | string | number) {
  return new Date(d).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
}

export function daysAgo(d: Date | string | number) {
  const days = Math.floor((Date.now() - new Date(d).getTime()) / 86_400_000)
  if (days <= 0) {
    return 'Today'
  }
  if (days === 1) {
    return 'Yesterday'
  }
  return `${days} days ago`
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
      className="cb-segmented"
    >
      <SegmentedControlIndicator className="cb-segmented__indicator" />
      {options.map((o) => (
        <SegmentedControlItem key={o.value} value={o.value} className="cb-segmented__item">
          {o.status && (
            <span aria-hidden="true" className="cb-segmented__dot" style={{ background: STATUS_LOOK[o.status].dot }} />
          )}
          {o.label}
          {o.count !== undefined && <span className="cb-segmented__count">{o.count}</span>}
        </SegmentedControlItem>
      ))}
    </SegmentedControl>
  )
}

/** White page-a-day tile: weekday band over the day of the month. */
export function CalendarTile({
  when,
  size = 'md',
  tone = 'interview',
}: {
  when: Date
  size?: 'md' | 'lg'
  /** The band's colour: blue for rounds, purple for applied follow-ups, green for offers. */
  tone?: 'interview' | 'applied' | 'offer'
}) {
  return (
    <span className={`cb-cal cb-cal--${tone} ${size === 'lg' ? 'cb-cal--lg' : ''}`} aria-hidden="true">
      <span className="cb-cal__wd">{when.toLocaleDateString(undefined, { weekday: 'short' })}</span>
      <span className="cb-cal__d">{when.getDate()}</span>
    </span>
  )
}
