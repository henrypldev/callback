import { DateInput } from '@ui-sdk/react/date-input'
import { Field, FieldDescription, FieldError, FieldLabel } from '@ui-sdk/react/field'
import { Input } from '@ui-sdk/react/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectItemIndicator,
  SelectTrigger,
  SelectValue,
} from '@ui-sdk/react/select'
import { Textarea } from '@ui-sdk/react/textarea'
import type { ComponentProps, ReactNode } from 'react'

import { useSyncedState } from '~/lib/useSyncedState'

type Labelled = { label: string; description?: ReactNode; className?: string }

export function TextField({ label, description, className, ...input }: Labelled & ComponentProps<typeof Input>) {
  return (
    <Field className={className}>
      <FieldLabel className="label">{label}</FieldLabel>
      <Input className="field" {...input} />
      {description && <FieldDescription className="text-muted mt-1 text-xs">{description}</FieldDescription>}
      <FieldError className="text-peach-ink mt-1 text-xs" />
    </Field>
  )
}

export function TextareaField({
  label,
  description,
  className,
  ...textarea
}: Labelled & ComponentProps<typeof Textarea>) {
  return (
    <Field className={className}>
      <FieldLabel className="label">{label}</FieldLabel>
      <Textarea className="field" {...textarea} />
      {description && <FieldDescription className="text-muted mt-1 text-xs">{description}</FieldDescription>}
    </Field>
  )
}

export function DateField({ label, description, className, ...date }: Labelled & ComponentProps<typeof DateInput>) {
  return (
    <Field className={className}>
      <FieldLabel className="label">{label}</FieldLabel>
      <DateInput className="field date-field" {...date} />
      {description && <FieldDescription className="text-muted mt-1 text-xs">{description}</FieldDescription>}
      <FieldError className="text-peach-ink mt-1 text-xs" />
    </Field>
  )
}

type Option<T extends string> = { value: T; label: string }

type ChoiceProps<T extends string> = {
  items: ReadonlyArray<Option<T>>
  name?: string
  value?: T
  defaultValue?: T
  /** A rejected Promise puts the previous choice back. */
  onValueChange?: (value: T) => void | Promise<void>
  'aria-label'?: string
  className?: string
  triggerClassName?: string
}

/** A Select whose value is always one of `items`. Without a `label` prop it needs `aria-label`. */
export function Choice<T extends string>({
  items,
  name,
  value,
  defaultValue,
  onValueChange,
  className,
  triggerClassName = 'field',
  ...aria
}: ChoiceProps<T>) {
  const [shown, setShown] = useSyncedState(value)
  return (
    <Select<T>
      items={[...items]}
      name={name}
      value={shown}
      defaultValue={defaultValue}
      onValueChange={(next) => {
        if (next !== null && !Array.isArray(next)) {
          if (value === undefined) {
            void onValueChange?.(next)
            return
          }
          setShown(next)
          Promise.resolve(onValueChange?.(next)).catch(() => setShown(value))
        }
      }}
    >
      <SelectTrigger className={`select-trigger ${triggerClassName} ${className ?? ''}`} {...aria}>
        <SelectValue />
        <span aria-hidden="true" className="text-muted ml-auto text-xs">
          ▾
        </span>
      </SelectTrigger>
      <SelectContent className="popup-list" sideOffset={6}>
        {items.map((item) => (
          <SelectItem key={item.value} value={item.value} className="popup-item">
            {item.label}
            <SelectItemIndicator className="ml-auto">✓</SelectItemIndicator>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

export function SelectField<T extends string>({
  label,
  description,
  className,
  ...choice
}: Labelled & Omit<ChoiceProps<T>, 'aria-label'>) {
  return (
    <Field className={className}>
      <FieldLabel className="label">{label}</FieldLabel>
      <Choice {...choice} />
      {description && <FieldDescription className="text-muted mt-1 text-xs">{description}</FieldDescription>}
    </Field>
  )
}
