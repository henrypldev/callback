import type { ActivityEntry } from '@job-tracker/contracts/models'
import { describe, metaLine } from '@job-tracker/domain/describe'
import { actorName, clock } from '@job-tracker/domain/format'
import { useRouter } from 'expo-router'
import { useEffect, useState } from 'react'
import { Animated, Pressable, StyleSheet, View } from 'react-native'

import { errorMessage } from '~/lib/api'
import { useApi } from '~/lib/connection'
import { Button, Notice } from '~/ui/controls'
import { UndoIcon } from '~/ui/icons'
import { CURVE, MS, Rise, Sweep, useReducedMotion } from '~/ui/motion'
import { EventTile } from '~/ui/status'
import { Text } from '~/ui/text'
import { FONT, RADIUS, useTheme } from '~/ui/theme'

import { Quote } from './ReviewSheet'

const UNDONE_OPACITY = 0.5

/** "Why Stripe was closed", "Why Figma moved to Talking". */
export function whyLabel(entry: ActivityEntry): string {
  const company = entry.company ?? 'this application'
  const { change } = entry
  if (change.kind !== 'status') {
    return 'Why this changed'
  }
  if (change.to === 'rejected' || change.to === 'withdrawn') {
    return `Why ${company} was closed`
  }
  const verb = describe(entry).verb
  return `Why ${company} ${verb.charAt(0).toLowerCase()}${verb.slice(1)}`
}

/**
 * One change in the feed. Rows of a day sit in one white card; `first` and
 * `last` round its ends, so the why card can open between two rows without
 * remounting either.
 */
export function ActivityRow({
  entry,
  index,
  first,
  last,
  unread,
  arrivedLive,
  onPress,
}: {
  entry: ActivityEntry
  index: number
  first: boolean
  last: boolean
  unread: boolean
  arrivedLive: boolean
  onPress: () => void
}) {
  const t = useTheme()
  const reduced = useReducedMotion()
  const d = describe(entry)
  const undone = entry.undoneAt !== null
  const [fade] = useState(() => new Animated.Value(undone ? UNDONE_OPACITY : 1))
  const [laidOut, setLaidOut] = useState(false)
  useEffect(() => {
    const animation = Animated.timing(fade, {
      toValue: undone ? UNDONE_OPACITY : 1,
      duration: reduced ? MS.reduced : 260,
      easing: CURVE.move,
      useNativeDriver: true,
    })
    animation.start()
    return () => animation.stop()
  }, [fade, undone, reduced])
  const details = [...d.details.filter(Boolean), clock(entry.at), ...(undone ? ['Undone'] : [])]
  return (
    <Rise index={index}>
      <View
        onLayout={() => setLaidOut(true)}
        style={[styles.card, { backgroundColor: t.sheet }, first && styles.first, last && styles.last]}
      >
        {first ? null : <View style={[styles.divider, { backgroundColor: t.divider }]} />}
        <Sweep token={arrivedLive && laidOut ? entry.id : null} />
        <Pressable
          testID={`activity-${entry.id}`}
          accessibilityRole="button"
          accessibilityLabel={d.title}
          accessibilityHint="Shows why"
          onPress={onPress}
          style={({ pressed }) => pressed && { opacity: 0.6 }}
        >
          <Animated.View style={[styles.row, { opacity: fade }]}>
            <EventTile tile={d.tile} entry={entry} />
            <View style={styles.main}>
              <Text variant="bodyMedium" numberOfLines={2}>
                {d.title}
              </Text>
              <Text variant="rowMeta" tone="secondary" numberOfLines={2}>
                <Text variant="rowMeta" style={{ fontFamily: FONT.medium }}>
                  {actorName(entry.actor)}
                </Text>
                {details.map((part) => ` · ${part}`).join('')}
              </Text>
            </View>
            {unread ? (
              <View
                accessibilityRole="image"
                accessibilityLabel="Unread"
                style={[styles.unread, { backgroundColor: t.accent }]}
              />
            ) : null}
          </Animated.View>
        </Pressable>
      </View>
    </Rise>
  )
}

/** Opens under a row: what the change rested on, and the way back. */
export function ActivityWhy({ entry, now }: { entry: ActivityEntry; now: Date }) {
  const api = useApi()
  const router = useRouter()
  const t = useTheme()
  const [undo, setUndo] = useState<{ kind: 'idle' } | { kind: 'busy' } | { kind: 'refused'; reason: string }>({
    kind: 'idle',
  })
  const applicationId = entry.applicationId

  async function undoEntry() {
    setUndo({ kind: 'busy' })
    try {
      await api((c) => c.activity.undo({ params: { id: entry.id } }))
      setUndo({ kind: 'idle' })
    } catch (error) {
      setUndo({ kind: 'refused', reason: errorMessage(error) })
    }
  }

  return (
    <View testID="activity-why" style={[styles.why, { backgroundColor: t.sheet }]}>
      <Rise>
        <Text variant="rowMeta" tone="secondary">
          {entry.undoneAt ? `${whyLabel(entry)} · Undone` : whyLabel(entry)}
        </Text>
      </Rise>
      <Rise index={1}>
        {entry.evidence ? (
          <Quote evidence={entry.evidence} now={now} />
        ) : (
          <Text variant="quote" tone="body2">
            {metaLine(entry)}
          </Text>
        )}
      </Rise>
      {undo.kind === 'refused' ? (
        <Rise>
          <Notice testID="activity-undo-error">{undo.reason}</Notice>
        </Rise>
      ) : null}
      {entry.undoable || applicationId ? (
        <Rise index={2} style={styles.actions}>
          {entry.undoable && undo.kind !== 'refused' ? (
            <Button
              testID="activity-undo"
              label="Undo"
              icon={<UndoIcon color={t.ink} size={16} />}
              loading={undo.kind === 'busy'}
              compact
              style={styles.action}
              onPress={() => void undoEntry()}
            />
          ) : null}
          {applicationId ? (
            <Button
              testID="activity-open"
              label={entry.evidence?.emailId ? 'Open email' : 'Open application'}
              compact
              style={styles.action}
              onPress={() => router.push({ pathname: '/applications/[id]', params: { id: applicationId } })}
            />
          ) : null}
        </Rise>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  card: { paddingHorizontal: 14, overflow: 'hidden' },
  first: { borderTopLeftRadius: RADIUS.card, borderTopRightRadius: RADIUS.card, paddingTop: 2 },
  last: { borderBottomLeftRadius: RADIUS.card, borderBottomRightRadius: RADIUS.card, paddingBottom: 2 },
  divider: { height: StyleSheet.hairlineWidth * 2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  main: { flex: 1, minWidth: 0, gap: 2 },
  unread: { width: 8, height: 8, borderRadius: 4 },
  why: { borderRadius: RADIUS.card, paddingVertical: 14, paddingHorizontal: 16, gap: 10, marginVertical: 10 },
  actions: { flexDirection: 'row', gap: 8 },
  action: { flex: 1 },
})
