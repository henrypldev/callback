import { STATUS_LABELS } from '@job-tracker/contracts/types'
import type { ApplicationStatus } from '@job-tracker/contracts/types'
import { LinearGradient } from 'expo-linear-gradient'
import type { ReactNode } from 'react'
import { StyleSheet, View } from 'react-native'
import type { ColorValue } from 'react-native'

import { CheckIcon, CrossIcon, SendIcon, UndoIcon, VideoIcon } from './icons'
import { Text } from './text'
import { RADIUS, TILE_GRADIENTS, useTheme } from './theme'
import type { Theme, TileKind } from './theme'

/** Each status maps to an event kind of the design system: its tile, glyph and pill. */
export const STATUS_LOOK: Record<
  ApplicationStatus,
  { tile: TileKind; Icon: (p: { color: ColorValue; size?: number }) => ReactNode; dot: (t: Theme) => string }
> = {
  applied: { tile: 'applied', Icon: SendIcon, dot: (t) => t.purple },
  interviewing: { tile: 'interview', Icon: VideoIcon, dot: (t) => t.accent },
  offer: { tile: 'offer', Icon: CheckIcon, dot: (t) => t.live },
  rejected: { tile: 'closed', Icon: CrossIcon, dot: () => '#767674' },
  withdrawn: { tile: 'closed', Icon: UndoIcon, dot: () => '#767674' },
}

const SIZES = { xl: 56, lg: 44, md: 32, sm: 24 } as const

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
          borderRadius: size === 'md' ? 9 : size === 'sm' ? 7 : size === 'xl' ? 15 : RADIUS.tile,
        },
      ]}
    >
      {children}
    </LinearGradient>
  )
}

export function StatusTile({ status, size = 'lg' }: { status: ApplicationStatus; size?: keyof typeof SIZES }) {
  const { tile, Icon } = STATUS_LOOK[status]
  return (
    <Tile kind={tile} size={size}>
      <Icon color="#fff" size={Math.round(SIZES[size] * 0.5)} />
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

/** Page-a-day tile: weekday band over the day of the month. */
export function CalendarTile({ when, month = false }: { when: Date; month?: boolean }) {
  const t = useTheme()
  return (
    <View style={[styles.cal, { backgroundColor: t.sheet, borderColor: t.border }]}>
      <Text variant="eyebrow" tone="accent" style={styles.calBand}>
        {when.toLocaleDateString(undefined, month ? { month: 'short' } : { weekday: 'short' })}
      </Text>
      <Text variant="cardTitle" style={styles.calDay}>
        {when.getDate()}
      </Text>
    </View>
  )
}

const styles = StyleSheet.create({
  tile: { alignItems: 'center', justifyContent: 'center' },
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
  cal: { width: 48, borderRadius: 12, borderWidth: 1, overflow: 'hidden', alignItems: 'center', paddingVertical: 4 },
  calBand: { fontSize: 10, lineHeight: 14 },
  calDay: { lineHeight: 22 },
})
