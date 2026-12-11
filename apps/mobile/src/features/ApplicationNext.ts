import type { ApplicationSummary } from '@job-tracker/contracts/models'
import { nextStep } from '@job-tracker/domain/applications'
import { clock, daysBetween, shortDate } from '@job-tracker/domain/format'

/** "Thu 11". */
const day = (at: Date) => `${at.toLocaleDateString(undefined, { weekday: 'short' })} ${at.getDate()}`

function since(at: Date, now: Date): string {
  const days = daysBetween(at, now)
  return days <= 0 ? 'today' : days === 1 ? 'yesterday' : days < 7 ? `${days} days ago` : shortDate(at, now)
}

export interface RowNext {
  text: string
  /** Amber: something waits on you. */
  needs: boolean
}

/** What comes next for an application, short and lower case for a phone row: "Thu 11, 15:00", "needs you". */
export function rowNext(app: ApplicationSummary, now: Date): RowNext {
  const next = nextStep(app, now)
  switch (next.kind) {
    case 'question':
      return { text: 'needs you', needs: true }
    case 'interview':
      return { text: `${daysBetween(now, next.at) === 0 ? 'today' : day(next.at)}, ${clock(next.at)}`, needs: false }
    case 'follow_up': {
      const label = app.status === 'offer' ? 'reply by' : (app.followUpLabel ?? 'follow up').toLowerCase()
      return { text: `${label} ${day(next.at)}`, needs: false }
    }
    case 'stale':
      return { text: `no reply in ${next.days} days`, needs: true }
    case 'waiting':
      return { text: since(app.lastActivityAt, now), needs: false }
    case 'none':
      return { text: next.text.toLowerCase(), needs: false }
  }
}
