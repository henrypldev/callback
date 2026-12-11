import type { ActivityEntry } from '@job-tracker/contracts/models'
import { STATUS_LABELS } from '@job-tracker/contracts/types'
import type { ApplicationStatus } from '@job-tracker/contracts/types'
import type { Tile as EventKind } from '@job-tracker/domain/describe'
import { LinearGradient } from 'expo-linear-gradient'
import type { ReactNode } from 'react'
import { StyleSheet, View } from 'react-native'
import type { ColorValue } from 'react-native'

import { CalendarIcon, CloseIcon, DocIcon, PersonIcon, QuestionIcon, SendIcon, StarIcon, TickIcon } from './icons'
import { Text } from './text'
import { RADIUS, TILE_GRADIENTS, useTheme } from './theme'
import type { Theme, TileKind } from './theme'

/** Each status maps to an event kind of the design system: its tile, glyph and pill. */
export const STATUS_LOOK: Record<
  ApplicationStatus,
  { tile: TileKind; Icon: (p: { color: ColorValue; size?: number }) => ReactNode; dot: (t: Theme) => string }
> = {
  applied: { tile: 'applied', Icon: SendIcon, dot: (t) => t.purple },
  interviewing: { tile: 'interview', Icon: CalendarIcon, dot: (t) => t.accent },
  offer: { tile: 'offer', Icon: StarIcon, dot: (t) => t.live },
  rejected: { tile: 'closed', Icon: CloseIcon, dot: () => '#767674' },
  withdrawn: { tile: 'closed', Icon: CloseIcon, dot: () => '#767674' },
}

const SIZES = { xl: 44, lg: 40, md: 32, sm: 22 } as const
const RADII = { xl: 12, lg: RADIUS.tile, md: 9, sm: 7 } as const

/** White glyph or text on a two-stop gradient: the brand's signature. */
export function Tile({
  kind,
  size = 'lg',
  children,
}: {
  kind: TileKind
  size?: keyof typeof SIZES
  children: ReactNode
}) {
  const px = SIZES[size]
  return (
    <LinearGradient
      colors={TILE_GRADIENTS[kind]}
      style={[
        styles.tile,
        {
          width: px,
          height: px,
          borderRadius: RADII[size],
          backgroundColor: TILE_GRADIENTS[kind][1],
        },
      ]}
    >
      <View
        aria-hidden
        style={[styles.tileShine, { borderTopLeftRadius: RADII[size], borderTopRightRadius: RADII[size] }]}
      />
      {children}
    </LinearGradient>
  )
}

export function StatusTile({ status, size = 'lg' }: { status: ApplicationStatus; size?: keyof typeof SIZES }) {
  const { tile, Icon } = STATUS_LOOK[status]
  return (
    <Tile kind={tile} size={size}>
      <Icon color="#fff" size={Math.round(SIZES[size] * 0.45)} />
    </Tile>
  )
}

/** Rejections and withdrawals share calm grey: never red. */
export function StatusPill({ status }: { status: ApplicationStatus }) {
  const t = useTheme()
  const look = {
    applied: [t.purpleTint, t.purpleText],
    interviewing: [t.accentTint, t.accentText],
    offer: [t.successTint, t.successText],
    rejected: [t.frame, t.secondary],
    withdrawn: [t.frame, t.secondary],
  }[status]
  return (
    <View style={[styles.pill, { backgroundColor: look[0] }]}>
      <View style={[styles.pillDot, { backgroundColor: look[1] }]} />
      <Text variant="small" style={{ color: look[1] }}>
        {STATUS_LABELS[status]}
      </Text>
    </View>
  )
}

/** Page-a-day tile: a coloured weekday band over the day of the month. Blue for rounds, green for deadlines. */
export function CalendarTile({ when, band = 'interview' }: { when: Date; band?: 'interview' | 'offer' }) {
  const t = useTheme()
  return (
    <View style={[styles.cal, { backgroundColor: t.sheet, borderColor: t.borderGroup }]}>
      <Text style={[styles.calBand, { backgroundColor: band === 'offer' ? '#22a355' : t.accent }]}>
        {when.toLocaleDateString(undefined, { weekday: 'short' }).toUpperCase()}
      </Text>
      <Text variant="cardTitle" style={styles.calDay}>
        {when.getDate()}
      </Text>
    </View>
  )
}

/** The big date tile on an application: white on the blue gradient. */
export function DateTile({ when }: { when: Date }) {
  return (
    <LinearGradient colors={TILE_GRADIENTS.interview} style={styles.date}>
      <Text style={styles.dateBand}>{when.toLocaleDateString(undefined, { weekday: 'short' }).toUpperCase()}</Text>
      <Text variant="cardTitle" style={styles.dateDay}>
        {when.getDate()}
      </Text>
    </LinearGradient>
  )
}

const styles = StyleSheet.create({
  tile: {
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.14,
    shadowRadius: 2,
    shadowOffset: { width: 0, height: 1 },
  },
  tileShine: { position: 'absolute', top: 0, left: 0, right: 0, height: 1, backgroundColor: 'rgba(255,255,255,0.35)' },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 26,
    paddingHorizontal: 10,
    borderRadius: RADIUS.pill,
    alignSelf: 'flex-start',
  },
  pillDot: { width: 6, height: 6, borderRadius: 3 },
  cal: { width: 40, borderRadius: 9, borderWidth: 1, overflow: 'hidden', alignItems: 'stretch' },
  calBand: {
    color: '#ffffff',
    fontFamily: 'Inter_600SemiBold',
    fontSize: 10,
    lineHeight: 14,
    paddingVertical: 1,
    textAlign: 'center',
  },
  calDay: { fontFamily: 'Inter_600SemiBold', fontSize: 16, lineHeight: 20, paddingVertical: 2, textAlign: 'center' },
  date: { width: 48, borderRadius: 11, overflow: 'hidden' },
  dateBand: {
    color: '#ffffff',
    fontFamily: 'Inter_600SemiBold',
    fontSize: 10,
    lineHeight: 14,
    paddingVertical: 3,
    textAlign: 'center',
    backgroundColor: 'rgba(0,0,0,0.14)',
  },
  dateDay: { color: '#ffffff', fontSize: 20, lineHeight: 24, paddingTop: 3, paddingBottom: 5, textAlign: 'center' },
})

/** A few kinds of change read better with their own glyph than their tile's. */
function eventGlyph(tile: EventKind, entry: ActivityEntry | undefined): Glyph {
  switch (entry?.change.kind) {
    case 'note_added':
      return DocIcon
    case 'contact_added':
      return PersonIcon
    case 'follow_up':
    case 'interview_updated':
    case 'answered':
      return tile === 'offer' ? TickIcon : TILE_GLYPH[tile]
    case 'status':
      return entry.change.to === 'offer' ? StarIcon : TILE_GLYPH[tile]
    default:
      return TILE_GLYPH[tile]
  }
}

type Glyph = (p: { color: ColorValue; size?: number }) => ReactNode

const TILE_GLYPH: Record<EventKind, Glyph> = {
  interview: CalendarIcon,
  closed: CloseIcon,
  applied: SendIcon,
  offer: TickIcon,
  needs: QuestionIcon,
}

/** The gradient tile in front of an event: blue interviews, grey closed, purple applied, green done, orange waits on you. */
export function EventTile({
  tile,
  entry,
  size = 'lg',
}: {
  tile: EventKind
  entry?: ActivityEntry
  size?: keyof typeof SIZES
}) {
  return (
    <Tile kind={tile} size={size}>
      {eventGlyph(tile, entry)({ color: '#fff', size: Math.round(SIZES[size] * 0.45) })}
    </Tile>
  )
}
