import { LinearGradient } from 'expo-linear-gradient'
import { Children, Fragment, useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import {
  ActivityIndicator,
  Animated,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native'
import type { StyleProp, ViewStyle } from 'react-native'
import { KeyboardAvoidingView, Platform } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { Button } from './controls'
import { CURVE, MS, Press, useReducedMotion } from './motion'
import { Text } from './text'
import { FONT, RADIUS, useTheme } from './theme'

/**
 * A scrolling page on the neutral frame. `top` adds the status bar inset, for
 * screens with no header. `tabs` leaves room for the floating tab bar, and
 * `sky` fades the page in from the design's blue.
 */
export function Screen({
  children,
  top = false,
  tabs = false,
  sky = false,
  refreshing,
  onRefresh,
  testID,
  gap = 18,
  footer = 0,
}: {
  children: ReactNode
  top?: boolean
  tabs?: boolean
  sky?: boolean
  refreshing?: boolean
  onRefresh?: () => void
  testID?: string
  gap?: number
  /** Height of a bar fixed under the page, so the last row can scroll clear of it. */
  footer?: number
}) {
  const t = useTheme()
  const insets = useSafeAreaInsets()
  return (
    <ScrollView
      testID={testID}
      style={{ backgroundColor: t.frame }}
      contentContainerStyle={{
        paddingTop: top ? insets.top + 14 : 12,
        paddingBottom: insets.bottom + (tabs ? 110 : 32) + footer,
        paddingHorizontal: 16,
        gap,
      }}
      keyboardShouldPersistTaps="handled"
      refreshControl={
        onRefresh ? (
          <RefreshControl refreshing={refreshing ?? false} onRefresh={onRefresh} tintColor={t.secondary} />
        ) : undefined
      }
    >
      {sky ? (
        <LinearGradient
          colors={[t.sky, t.sky, t.skyMid, t.frame]}
          locations={skyStops(340 + insets.top)}
          style={[styles.sky, { height: SKY_OVERSCROLL + 340 + insets.top }]}
        />
      ) : null}
      {children}
    </ScrollView>
  )
}

const SKY_OVERSCROLL = 400

const skyStops = (visible: number) => {
  const total = SKY_OVERSCROLL + visible
  return [0, SKY_OVERSCROLL / total, (SKY_OVERSCROLL + visible * 0.59) / total, 1] as const
}

/** The page's large title, with an optional round button at the end. */
export function PageHeader({ title, end }: { title: string; end?: ReactNode }) {
  return (
    <View style={styles.pageHeader}>
      <Text variant="title" accessibilityRole="header">
        {title}
      </Text>
      {end}
    </View>
  )
}

/** A 44pt white circle holding one glyph: the header buttons. */
export function RoundButton({
  label,
  onPress,
  children,
  testID,
}: {
  label: string
  onPress: () => void
  children: ReactNode
  testID?: string
}) {
  const t = useTheme()
  return (
    <Press
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      hitSlop={4}
      style={[styles.round, { backgroundColor: t.sheet }]}
    >
      {children}
    </Press>
  )
}

/** The white rounded card that holds rows. */
export function Group({
  children,
  style,
  testID,
}: {
  children: ReactNode
  style?: StyleProp<ViewStyle>
  testID?: string
}) {
  const t = useTheme()
  const items = Children.toArray(children)
  return (
    <View testID={testID} style={[styles.group, { backgroundColor: t.sheet }, style]}>
      {items.map((child, i) => (
        // Children.toArray keys every child, so the fragment key is stable.
        <Fragment key={i}>
          {i > 0 ? <View style={[styles.divider, { backgroundColor: t.divider }]} /> : null}
          {child}
        </Fragment>
      ))}
    </View>
  )
}

/** A row in a group: leading tile, main text, trailing content. Pressable when `onPress` is set. */
export function Row({
  leading,
  title,
  meta,
  trailing,
  onPress,
  testID,
  muted = false,
  titleLines = 1,
  align = 'center',
}: {
  leading?: ReactNode
  title: string
  meta?: ReactNode
  trailing?: ReactNode
  onPress?: () => void
  testID?: string
  muted?: boolean
  /** Lines the title may wrap to. */
  titleLines?: number
  align?: 'center' | 'flex-start'
}) {
  const body = (
    <>
      {leading}
      <View style={styles.rowMain}>
        <Text variant="bodyMedium" numberOfLines={titleLines}>
          {title}
        </Text>
        {meta ? (
          <Text variant="rowMeta" tone="secondary" numberOfLines={4}>
            {meta}
          </Text>
        ) : null}
      </View>
      {trailing}
    </>
  )
  const style = [styles.row, { alignItems: align }, muted && { opacity: 0.6 }]
  return onPress ? (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={title}
      onPress={onPress}
      style={({ pressed }) => [style, pressed && { opacity: 0.6 }]}
    >
      {body}
    </Pressable>
  ) : (
    <View testID={testID} style={style}>
      {body}
    </View>
  )
}

/** Padding for custom content inside a Group. */
export function GroupBody({ children, gap = 12, testID }: { children: ReactNode; gap?: number; testID?: string }) {
  return (
    <View testID={testID} style={{ padding: 16, gap }}>
      {children}
    </View>
  )
}

export function Section({
  title,
  count,
  end,
  children,
  gap = 10,
  testID,
}: {
  title: string
  count?: number
  end?: ReactNode
  children: ReactNode
  gap?: number
  testID?: string
}) {
  return (
    <View style={{ gap }} testID={testID}>
      <View style={styles.sectionHead}>
        <Text variant="group" accessibilityRole="header">
          {title}
          {count === undefined ? null : (
            <Text variant="group" tone="count" style={{ fontFamily: FONT.medium }}>
              {` ${count}`}
            </Text>
          )}
        </Text>
        <View style={styles.sectionEnd}>{end}</View>
      </View>
      {children}
    </View>
  )
}

/** The blue text link at the end of a section head: "View all", "See all". */
export function SectionLink({ label, onPress, testID }: { label: string; onPress: () => void; testID?: string }) {
  return (
    <Text
      testID={testID}
      variant="small"
      tone="accent"
      accessibilityRole="link"
      onPress={onPress}
      suppressHighlighting
      style={{ fontSize: 14 }}
    >
      {label}
    </Text>
  )
}

export function Loading({ label = 'Loading' }: { label?: string }) {
  const t = useTheme()
  return (
    <View testID="loading" accessibilityLabel={label} style={styles.loading}>
      <ActivityIndicator color={t.secondary} />
    </View>
  )
}

/**
 * A sheet that rises from the bottom over a dimmed page (Enter: 420ms
 * spring) and leaves faster than it came (Exit: 200ms). Tapping outside, or
 * the hardware back button, closes it. `title` is optional for sheets that
 * draw their own heading.
 */
export function Sheet({
  visible,
  onClose,
  title,
  children,
  testID,
}: {
  visible: boolean
  onClose: () => void
  title?: string
  children: ReactNode
  testID?: string
}) {
  const t = useTheme()
  const insets = useSafeAreaInsets()
  const reduced = useReducedMotion()
  const [mounted, setMounted] = useState(visible)
  const [progress] = useState(() => new Animated.Value(0))
  if (visible && !mounted) {
    setMounted(true)
  }
  useEffect(() => {
    if (!mounted) {
      return
    }
    const animation = visible
      ? Animated.timing(progress, {
          toValue: 1,
          duration: reduced ? MS.reduced : MS.enter,
          easing: reduced ? undefined : CURVE.enter,
          useNativeDriver: true,
        })
      : Animated.timing(progress, {
          toValue: 0,
          duration: reduced ? MS.reduced : MS.exit,
          easing: CURVE.exit,
          useNativeDriver: true,
        })
    animation.start(({ finished }) => {
      if (finished && !visible) {
        setMounted(false)
      }
    })
    return () => animation.stop()
  }, [visible, mounted, progress, reduced])
  if (!mounted) {
    return null
  }
  return (
    <Modal visible transparent animationType="none" onRequestClose={onClose} statusBarTranslucent>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.backdrop}>
        <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: t.backdrop, opacity: progress }]}>
          <Pressable accessibilityLabel="Close" style={StyleSheet.absoluteFill} onPress={onClose} />
        </Animated.View>
        <Animated.View
          testID={testID}
          accessibilityViewIsModal
          style={[
            styles.sheet,
            {
              backgroundColor: t.sheet,
              paddingBottom: insets.bottom + 20,
              opacity: reduced ? progress : progress.interpolate({ inputRange: [0, 0.3, 1], outputRange: [0, 1, 1] }),
              transform: [
                { translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [reduced ? 0 : 80, 0] }) },
              ],
            },
          ]}
        >
          <View aria-hidden style={[styles.grabber, { backgroundColor: t.grabber }]} />
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 18 }} bounces={false}>
            {title ? (
              <Text variant="question" accessibilityRole="header">
                {title}
              </Text>
            ) : null}
            {children}
          </ScrollView>
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  )
}

/** Asks before something that can't be undone. */
export function Confirm({
  visible,
  title,
  body,
  confirmLabel,
  cancelLabel = 'Cancel',
  pending = false,
  error,
  onConfirm,
  onClose,
  testID,
}: {
  visible: boolean
  title: string
  body: string
  confirmLabel: string
  cancelLabel?: string
  pending?: boolean
  error?: ReactNode
  onConfirm: () => void
  onClose: () => void
  testID: string
}) {
  return (
    <Sheet visible={visible} onClose={onClose} title={title} testID={testID}>
      <Text variant="body" tone="body2">
        {body}
      </Text>
      {error}
      <View style={styles.actions}>
        <Button
          testID={`${testID}-confirm`}
          label={confirmLabel}
          variant="final"
          size="large"
          loading={pending}
          onPress={onConfirm}
        />
        <Button testID={`${testID}-cancel`} label={cancelLabel} size="large" onPress={onClose} />
      </View>
    </Sheet>
  )
}

const styles = StyleSheet.create({
  sky: { position: 'absolute', top: -SKY_OVERSCROLL, left: -16, right: -16 },
  pageHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
    minHeight: 44,
  },
  round: {
    width: 44,
    height: 44,
    borderRadius: RADIUS.pill,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.04,
    shadowRadius: 2,
    shadowOffset: { width: 0, height: 1 },
  },
  group: { borderRadius: RADIUS.card, paddingHorizontal: 14, paddingVertical: 2, overflow: 'hidden' },
  divider: { height: StyleSheet.hairlineWidth * 2 },
  row: { flexDirection: 'row', gap: 12, paddingVertical: 12 },
  rowMain: { flex: 1, minWidth: 0, gap: 2 },
  sectionHead: { flexDirection: 'row', alignItems: 'baseline', gap: 8, paddingHorizontal: 4 },
  sectionEnd: { marginLeft: 'auto' },
  loading: { padding: 48, alignItems: 'center' },
  backdrop: { flex: 1, justifyContent: 'flex-end' },
  sheet: {
    maxHeight: '88%',
    borderTopLeftRadius: RADIUS.sheet,
    borderTopRightRadius: RADIUS.sheet,
    paddingTop: 10,
    paddingHorizontal: 20,
    gap: 14,
    shadowColor: '#000',
    shadowOpacity: 0.12,
    shadowRadius: 32,
    shadowOffset: { width: 0, height: -8 },
  },
  grabber: { alignSelf: 'center', width: 40, height: 5, borderRadius: RADIUS.pill },
  actions: { gap: 8 },
})
