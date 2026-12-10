import { isOneOf } from '@job-tracker/contracts/types'
import { Predicate } from 'effect'

/** Reads a text field from FormData. File inputs (and missing fields) read as ''. */
export function formText(form: FormData, name: string): string {
  const value = form.get(name)
  return typeof value === 'string' ? value.trim() : ''
}

/** Reads a field that must be one of `values` (a <select>), falling back if it isn't. */
export function formChoice<T extends string>(form: FormData, name: string, values: ReadonlyArray<T>, fallback: T): T {
  return parseChoice(formText(form, name), values, fallback)
}

export function parseChoice<T extends string>(value: string, values: ReadonlyArray<T>, fallback: T): T {
  return isOneOf(values)(value) ? value : fallback
}

/** A user-facing message for anything thrown (lib/api.ts rejects with ApiErrors whose messages are safe to show). */
export function errorMessage(error: unknown): string {
  return Predicate.hasProperty(error, 'message') && typeof error.message === 'string'
    ? error.message
    : 'Something went wrong'
}
