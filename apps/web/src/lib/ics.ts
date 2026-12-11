// "Add to calendar": an interview round as an .ics file any calendar app opens.

const stamp = (d: Date) =>
  d
    .toISOString()
    .replaceAll(/[-:]/g, '')
    .replace(/\.\d{3}/, '')

/** RFC 5545 text: backslash, comma, semicolon and newlines escaped. */
const text = (value: string) =>
  value
    .replaceAll('\\', String.raw`\\`)
    .replaceAll(';', String.raw`\;`)
    .replaceAll(',', String.raw`\,`)
    .replaceAll('\n', String.raw`\n`)

export function interviewIcs(event: {
  uid: string
  title: string
  start: Date
  /** Minutes. */
  duration?: number
  description?: string | null
  url?: string | null
  now: Date
}): string {
  const end = new Date(event.start.getTime() + (event.duration ?? 60) * 60_000)
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Callback//Job search//EN',
    'BEGIN:VEVENT',
    `UID:${event.uid}@callback`,
    `DTSTAMP:${stamp(event.now)}`,
    `DTSTART:${stamp(event.start)}`,
    `DTEND:${stamp(end)}`,
    `SUMMARY:${text(event.title)}`,
    ...(event.description ? [`DESCRIPTION:${text(event.description)}`] : []),
    ...(event.url ? [`URL:${event.url}`] : []),
    'END:VEVENT',
    'END:VCALENDAR',
  ]
  return `${lines.join('\r\n')}\r\n`
}
