import type { ActivityEntry } from '@job-tracker/contracts/models'
import type { Tile } from '@job-tracker/domain/describe'
import type { ReactNode } from 'react'

import { CalendarIcon, CheckIcon, CrossIcon, NoteIcon, PersonIcon, QuestionIcon, SendIcon, StarIcon } from './ui/icons'

function tileGlyph(tile: Tile): ReactNode {
  switch (tile) {
    case 'interview':
      return <CalendarIcon />
    case 'closed':
      return <CrossIcon />
    case 'applied':
      return <SendIcon />
    case 'offer':
      return <CheckIcon />
    case 'needs':
      return <QuestionIcon />
  }
}

/** A few kinds read better with their own glyph than their tile's. */
function glyph(tile: Tile, entry: ActivityEntry | undefined): ReactNode {
  switch (entry?.change.kind) {
    case 'note_added':
      return <NoteIcon />
    case 'contact_added':
      return <PersonIcon />
    case 'status':
      return entry.change.to === 'offer' ? <StarIcon /> : tileGlyph(tile)
    default:
      return tileGlyph(tile)
  }
}

/** The gradient tile in front of an event: blue for interviews, grey for closed, purple applied, green done, orange waits on you. */
export function EventTile({
  tile,
  entry,
  size = 'lg',
}: {
  tile: Tile
  entry?: ActivityEntry
  size?: 'lg' | 'md' | 'sm'
}) {
  return (
    <span className={`cb-tile ${size === 'lg' ? '' : `cb-tile--${size}`} cb-tile--${tile}`} aria-hidden="true">
      {glyph(tile, entry)}
    </span>
  )
}
