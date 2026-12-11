import { Children, Fragment } from 'react'
import type { ReactNode } from 'react'
import { ActivityIndicator, Modal, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native'
import type { StyleProp, ViewStyle } from 'react-native'
import { KeyboardAvoidingView, Platform } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { Button } from './controls'
import { Text } from './text'
import { RADIUS, useTheme } from './theme'

/** A scrolling page on the neutral frame. `top` adds the status bar inset, for screens with no header. */
export function Screen({
  children,
  top = false,
  refreshing,
  onRefresh,
  testID,
  gap = 28,
}: {
  children: ReactNode
  top?: boolean
  refreshing?: boolean
  onRefresh?: () => void
  testID?: string
  gap?: number
}) {
  const t = useTheme()
  const insets = useSafeAreaInsets()
  return (
    <ScrollView
      testID={testID}
      style={{ backgroundColor: t.frame }}
      contentContainerStyle={{
        paddingTop: top ? insets.top + 16 : 12,
        paddingBottom: insets.bottom + 32,
        paddingHorizontal: 20,
        gap,
      }}
      keyboardShouldPersistTaps="handled"
      refreshControl={
        onRefresh ? (
          <RefreshControl refreshing={refreshing ?? false} onRefresh={onRefresh} tintColor={t.secondary} />
        ) : undefined
      }
    >
      {children}
    </ScrollView>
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
    <View testID={testID} style={[styles.group, { backgroundColor: t.sheet, borderColor: t.borderGroup }, style]}>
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
}: {
  leading?: ReactNode
  title: string
  meta?: string
  trailing?: ReactNode
  onPress?: () => void
  testID?: string
  muted?: boolean
}) {
  const body = (
    <>
      {leading}
      <View style={styles.rowMain}>
        <Text variant="bodyMedium" numberOfLines={1}>
          {title}
        </Text>
        {meta ? (
          <Text variant="meta" tone="secondary" numberOfLines={4}>
            {meta}
          </Text>
        ) : null}
      </View>
      {trailing}
    </>
  )
  const style = [styles.row, muted && { opacity: 0.6 }]
  return onPress ? (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={title}
      onPress={onPress}
      style={({ pressed }) => [style, pressed && { opacity: 0.7 }]}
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
  gap = 12,
}: {
  title: string
  count?: number
  end?: ReactNode
  children: ReactNode
  gap?: number
}) {
  return (
    <View style={{ gap }}>
      <View style={styles.sectionHead}>
        <Text variant="section" accessibilityRole="header">
          {title}
        </Text>
        {count === undefined ? null : (
          <Text variant="section" tone="count">
            {count}
          </Text>
        )}
        <View style={styles.sectionEnd}>{end}</View>
      </View>
      {children}
    </View>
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

/** A centred card over a dimmed backdrop. Tapping outside, or the hardware back button, closes it. */
export function Sheet({
  visible,
  onClose,
  title,
  children,
  testID,
}: {
  visible: boolean
  onClose: () => void
  title: string
  children: ReactNode
  testID?: string
}) {
  const t = useTheme()
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.backdrop}>
        <Pressable accessibilityLabel="Close" style={StyleSheet.absoluteFill} onPress={onClose} />
        <View testID={testID} style={[styles.sheet, { backgroundColor: t.sheet }]}>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 14 }}>
            <Text variant="cardTitle" accessibilityRole="header">
              {title}
            </Text>
            {children}
          </ScrollView>
        </View>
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
        <Button testID={`${testID}-cancel`} label={cancelLabel} onPress={onClose} />
        <Button
          testID={`${testID}-confirm`}
          label={confirmLabel}
          variant="final"
          loading={pending}
          onPress={onConfirm}
        />
      </View>
    </Sheet>
  )
}

const styles = StyleSheet.create({
  group: { borderWidth: 1, borderRadius: RADIUS.group, overflow: 'hidden' },
  divider: { height: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 14 },
  rowMain: { flex: 1, minWidth: 0, gap: 1 },
  sectionHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  sectionEnd: { marginLeft: 'auto' },
  loading: { padding: 48, alignItems: 'center' },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'center', padding: 20 },
  sheet: { maxHeight: '85%', borderRadius: 20, padding: 20 },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8 },
})
