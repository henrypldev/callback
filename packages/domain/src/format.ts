import type { Actor } from '@job-tracker/contracts/models'

// How dates, people and confidence read across the app. Pure: every
// function that says "today" or "ago" takes `now`, so the server render
// (whose clock and time zone may differ) never decides it.

const DAY = 86_400_000

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()

/** Whole calendar days from `a` to `b` in local time (b later: positive). */
export const daysBetween = (a: Date, b: Date) => Math.round((startOfDay(b) - startOfDay(a)) / DAY)

/** "just now", "12 min ago", "6h ago", "Yesterday", "3 days ago", then "21 Nov". */
export function ago(at: Date, now: Date): string {
  const ms = now.getTime() - at.getTime()
  if (ms < -60_000) {
    // Later than this browser's clock (another device's clock ran ahead): say when, not "ago".
    return daysBetween(now, at) === 0 ? clock(at) : weekdayDate(at)
  }
  if (ms < 60_000) {
    return 'just now'
  }
  if (ms < 3_600_000) {
    return `${Math.floor(ms / 60_000)} min ago`
  }
  const days = daysBetween(at, now)
  if (days <= 0) {
    return `${Math.floor(ms / 3_600_000)}h ago`
  }
  if (days === 1) {
    return 'Yesterday'
  }
  if (days < 7) {
    return `${days} days ago`
  }
  return shortDate(at, now)
}

/** "21 Nov", with the year when it isn't this year. */
export function shortDate(at: Date, now: Date): string {
  const options: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short' }
  if (at.getFullYear() !== now.getFullYear()) {
    options.year = 'numeric'
  }
  return at.toLocaleDateString(undefined, options)
}

/** "Thu 11 Dec". */
export const weekdayDate = (at: Date) =>
  at.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })

/** "15:00" or "3:00 PM", as the browser's locale writes times. */
export const clock = (at: Date) => at.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })

/** "Thu 11 Dec, 15:00". */
export const when = (at: Date) => `${weekdayDate(at)}, ${clock(at)}`

/** "Wednesday 9 December". */
export const longDate = (at: Date) =>
  at.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })

/** "Today", "Yesterday", or the weekday and date. */
export function dayHeading(at: Date, now: Date): string {
  const days = daysBetween(at, now)
  return days === 0 ? 'Today' : days === 1 ? 'Yesterday' : longDate(at)
}

/** Who made a change, as a name: "You", "Inbox", "Claude". */
export function actorName(actor: Actor): string {
  switch (actor.kind) {
    case 'you':
      return 'You'
    case 'inbox':
      return 'Inbox'
    case 'agent':
      return actor.name
  }
}

/** "98% sure". */
export const sure = (confidence: number) => `${Math.round(confidence * 100)}% sure`

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
