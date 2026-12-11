import type { ReactNode } from 'react'
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native'
import type { PressableProps, StyleProp, TextInputProps, ViewStyle } from 'react-native'

import { SearchIcon } from './icons'
import { Press } from './motion'
import { Text } from './text'
import { FONT, RADIUS, useTheme } from './theme'

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'review' | 'final'

/** The design system's buttons. `final` is ink, not red: irreversible, but calm. */
export function Button({
  label,
  variant = 'secondary',
  loading = false,
  disabled = false,
  compact = false,
  size = 'regular',
  icon,
  style,
  ...props
}: Omit<PressableProps, 'children' | 'style'> & {
  label: string
  variant?: ButtonVariant
  loading?: boolean
  compact?: boolean
  /** `large` is the design's 52pt sheet and footer button. */
  size?: 'regular' | 'large'
  icon?: ReactNode
  style?: StyleProp<ViewStyle>
}) {
  const t = useTheme()
  const look = {
    primary: { bg: t.accent, fg: t.onAccent, border: 'transparent' },
    secondary: { bg: t.sheet, fg: t.ink, border: t.border },
    ghost: { bg: 'transparent', fg: t.secondary, border: 'transparent' },
    review: { bg: t.frame, fg: t.accentText, border: 'transparent' },
    final: { bg: t.ink, fg: t.sheet, border: 'transparent' },
  }[variant]
  const off = disabled || loading
  return (
    <Press
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: off, busy: loading }}
      {...props}
      disabled={off}
      style={[
        styles.button,
        compact && styles.buttonCompact,
        size === 'large' && styles.buttonLarge,
        variant === 'review' && styles.buttonReview,
        { backgroundColor: look.bg, borderColor: look.border, opacity: off ? 0.45 : 1 },
        style,
      ]}
    >
      {loading ? <ActivityIndicator size="small" color={look.fg} /> : icon}
      <Text variant="small" style={{ color: look.fg, fontSize: size === 'large' ? 16 : 14 }}>
        {label}
      </Text>
    </Press>
  )
}

export function Field({
  label,
  hint,
  style,
  multiline,
  ...props
}: TextInputProps & { label: string; hint?: string; style?: StyleProp<ViewStyle> }) {
  const t = useTheme()
  return (
    <View style={[styles.field, style]}>
      <Text variant="small" tone="body2">
        {label}
      </Text>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={t.secondary}
        multiline={multiline}
        {...props}
        style={[
          styles.input,
          { backgroundColor: t.sheet, borderColor: t.border, color: t.ink, outlineColor: t.accent },
          multiline && styles.inputMultiline,
        ]}
      />
      {hint ? (
        <Text variant="small" tone="secondary" style={styles.hint}>
          {hint}
        </Text>
      ) : null}
    </View>
  )
}

export interface ChoiceOption<T extends string> {
  value: T
  label: string
  count?: number
  /** A dot of this colour before the label. */
  dot?: string
}

/**
 * One row of choices with radio semantics: status filters, status changes,
 * round kinds. Scrolls sideways, or wraps when there are many and `wrap` is set.
 */
export function Choices<T extends string>({
  label,
  options,
  value,
  onChange,
  testID,
  wrap = false,
}: {
  label: string
  options: ReadonlyArray<ChoiceOption<T>>
  value: T
  onChange: (value: T) => void
  /** Each option gets `${testID}-${value}`. */
  testID: string
  wrap?: boolean
}) {
  const t = useTheme()
  const items = options.map((o) => {
    const selected = o.value === value
    return (
      <Pressable
        key={o.value}
        testID={`${testID}-${o.value}`}
        accessibilityRole="radio"
        accessibilityLabel={o.label}
        accessibilityState={{ selected }}
        onPress={() => onChange(o.value)}
        style={[styles.choice, { backgroundColor: selected ? t.chipOn : t.sheet }]}
      >
        {o.dot ? <View style={[styles.dot, { backgroundColor: o.dot }]} /> : null}
        <Text variant="small" style={{ fontSize: 14, color: selected ? t.chipOnText : t.body2 }}>
          {o.label}
        </Text>
        {o.count === undefined ? null : (
          <Text variant="small" style={{ fontSize: 14, color: selected ? t.chipOnCount : t.count }}>
            {o.count}
          </Text>
        )}
      </Pressable>
    )
  })
  return wrap ? (
    <View accessibilityLabel={label} style={styles.wrap}>
      {items}
    </View>
  ) : (
    <ScrollView
      horizontal
      accessibilityLabel={label}
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.row}
      style={styles.scrollRow}
    >
      {items}
    </ScrollView>
  )
}

/** A warning-tint message. Calm amber, never red. */
export function Notice({ children, testID }: { children: string; testID?: string }) {
  const t = useTheme()
  return (
    <View testID={testID} accessibilityRole="alert" style={[styles.notice, { backgroundColor: t.warningTint }]}>
      <Text variant="meta" tone="warning" style={{ fontFamily: FONT.medium }}>
        {children}
      </Text>
    </View>
  )
}

const styles = StyleSheet.create({
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: 44,
    paddingHorizontal: 16,
    borderRadius: RADIUS.control,
    borderWidth: 1,
  },
  buttonCompact: { minHeight: 36, paddingHorizontal: 14 },
  buttonLarge: { minHeight: 52, borderRadius: 14 },
  buttonReview: { borderRadius: RADIUS.pill, minHeight: 36, paddingHorizontal: 14 },
  field: { gap: 6 },
  input: {
    minHeight: 44,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderWidth: 1,
    borderRadius: RADIUS.control,
    fontFamily: FONT.regular,
    fontSize: 16,
  },
  inputMultiline: { minHeight: 88, textAlignVertical: 'top' },
  hint: { fontFamily: FONT.regular },
  scrollRow: { marginHorizontal: -16, flexGrow: 0 },
  row: { gap: 6, paddingHorizontal: 16 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  choice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 34,
    paddingHorizontal: 12,
    borderRadius: RADIUS.pill,
  },
  dot: { width: 6, height: 6, borderRadius: 3 },
  notice: { padding: 12, borderRadius: RADIUS.control },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: 14,
  },
  searchInput: { flex: 1, fontFamily: FONT.regular, fontSize: 15, paddingVertical: 10 },
})

/** The search box: white, rounded, a glyph at the start. */
export function SearchField({ style, ...props }: TextInputProps & { style?: StyleProp<ViewStyle> }) {
  const t = useTheme()
  return (
    <View style={[styles.search, { backgroundColor: t.sheet }, style]}>
      <SearchIcon color={t.secondary} size={18} />
      <TextInput
        placeholderTextColor={t.secondary}
        autoCapitalize="none"
        autoCorrect={false}
        clearButtonMode="while-editing"
        returnKeyType="search"
        {...props}
        style={[styles.searchInput, { color: t.ink }]}
      />
    </View>
  )
}
