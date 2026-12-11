import { Switch, SwitchThumb } from '@ui-sdk/react/switch'

import { LockIcon } from './icons'

/** A setting in a group: label and note on the left, a switch on the right. `locked` shows it off and fixed. */
export function SwitchRow({
  label,
  note,
  checked,
  onCheckedChange,
  locked = false,
  disabled = false,
}: {
  label: string
  note: string
  checked: boolean
  onCheckedChange?: (checked: boolean) => void
  locked?: boolean
  disabled?: boolean
}) {
  return (
    <div className="cb-row cb-setting" data-locked={locked ? '' : undefined}>
      <div className="cb-row__main">
        <p className="text-body font-medium">{label}</p>
        <p className="cb-row__meta">
          {locked && <LockIcon className="cb-setting__lock" />}
          {note}
        </p>
      </div>
      <Switch
        aria-label={label}
        className="cb-switch"
        checked={locked ? false : checked}
        disabled={locked || disabled}
        onCheckedChange={(next) => onCheckedChange?.(next)}
      >
        <SwitchThumb className="cb-switch__thumb" />
      </Switch>
    </div>
  )
}
