import { useEffect, useState } from 'react'

export const formatDay = (d: Date | string | number) =>
  new Date(d).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })

export const formatShort = (d: Date | string | number) =>
  new Date(d).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })

export const formatDateTime = (d: Date | string | number) =>
  new Date(d).toLocaleString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })

export const formatTime = (d: Date | string | number) =>
  new Date(d).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })

export function daysAgo(d: Date | string | number, now = Date.now()) {
  const days = Math.floor((now - new Date(d).getTime()) / 86_400_000)
  if (days <= 0) {
    return 'Today'
  }
  return days === 1 ? 'Yesterday' : `${days} days ago`
}

export function greeting(now: Date) {
  const hour = now.getHours()
  return hour < 5 ? 'Good evening' : hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'
}

/** The current time, refreshed every minute. */
export function useNow() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000)
    return () => clearInterval(timer)
  }, [])
  return now
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** Home's one-line summary of the pipeline. */
export function summarize(input: {
  total: number
  active: number
  offers: number
  upcoming: number
  mailboxStarted: boolean
}) {
  const { total, active, offers, upcoming, mailboxStarted } = input
  if (total === 0) {
    return mailboxStarted
      ? 'We’re reading your inbox. Applications appear here as we find them.'
      : 'Add the jobs you’ve applied to, or connect your mailbox in Settings.'
  }
  if (upcoming > 0) {
    return `${upcoming === 1 ? 'One interview' : `${upcoming} interviews`} coming up, ${plural(active, 'application', 'applications')} in progress.`
  }
  return `${plural(active, 'application', 'applications')} in progress${offers > 0 ? `, ${plural(offers, 'offer', 'offers')}` : ''}.`
}
