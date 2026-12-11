import { LinearGradient } from 'expo-linear-gradient'
import { createContext, use, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { AccessibilityInfo, Animated, Easing, LayoutAnimation, Pressable, StyleSheet, View } from 'react-native'
import type { PressableProps, StyleProp, ViewStyle } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { Text } from './text'
import type { Variant } from './text'
import { RADIUS, useTheme } from './theme'

// The design's motion (Motion board): four curves, each with one job.
// Motion only plays when something changes. With reduced motion on, every
// movement becomes a 150ms crossfade.

const linear = (t: number) => t

export const CURVE = {
  enter: Easing.bezier(0.34, 1.36, 0.64, 1),
  move: Easing.bezier(0.2, 0, 0, 1),
  exit: Easing.bezier(0.4, 0, 1, 1),
  sweep: linear,
} as const

export const MS = { enter: 420, move: 320, exit: 200, sweep: 900, press: 120, reduced: 150, stagger: 40 } as const

export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false)
  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled().then(setReduced)
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduced)
    return () => sub.remove()
  }, [])
  return reduced
}

const timing = (value: Animated.Value, toValue: number, duration: number, easing: (t: number) => number, delay = 0) =>
  Animated.timing(value, { toValue, duration, easing, delay, useNativeDriver: true })

/** Something arriving: fades in and rises 8pt with the spring. `index` staggers a list by 40ms. */
export function Rise({
  children,
  index = 0,
  delay = 0,
  distance = 8,
  duration: ms = MS.enter,
  style,
  testID,
}: {
  children: ReactNode
  index?: number
  delay?: number
  distance?: number
  duration?: number
  style?: StyleProp<ViewStyle>
  testID?: string
}) {
  const reduced = useReducedMotion()
  const progress = useState(() => new Animated.Value(0))[0]
  useEffect(() => {
    const wait = delay + Math.min(index, 12) * MS.stagger
    const animation = reduced
      ? timing(progress, 1, MS.reduced, linear, wait)
      : timing(progress, 1, ms, CURVE.enter, wait)
    animation.start()
    return () => animation.stop()
  }, [progress, reduced, delay, index, ms])
  const translateY = reduced ? 0 : progress.interpolate({ inputRange: [0, 1], outputRange: [distance, 0] })
  const opacity = progress.interpolate({ inputRange: [0, 0.6, 1], outputRange: [0, 1, 1] })
  return (
    <Animated.View testID={testID} style={[style, { opacity, transform: [{ translateY }] }]}>
      {children}
    </Animated.View>
  )
}

/** The next layout change (a row removed, a card opening) moves on the Move curve instead of jumping. */
export function animateNextLayout(duration: number = MS.move) {
  LayoutAnimation.configureNext({
    duration,
    create: { type: 'easeInEaseOut', property: 'opacity', duration: MS.reduced },
    update: { type: 'easeInEaseOut' },
    delete: { type: 'easeOut', property: 'opacity', duration: MS.exit },
  })
}

const AnimatedPressable = Animated.createAnimatedComponent(Pressable)

/** Presses dip to 97% in 120ms and spring back. */
export function Press({
  children,
  style,
  ...props
}: Omit<PressableProps, 'style' | 'children'> & { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const [scale] = useState(() => new Animated.Value(1))
  return (
    <AnimatedPressable
      {...props}
      onPressIn={(e) => {
        timing(scale, 0.97, MS.press, CURVE.move).start()
        props.onPressIn?.(e)
      }}
      onPressOut={(e) => {
        timing(scale, 1, MS.enter, CURVE.enter).start()
        props.onPressOut?.(e)
      }}
      style={[style, { transform: [{ scale }] }]}
    >
      {children}
    </AnimatedPressable>
  )
}

/** Text that rolls when it changes: the old value leaves upward, the new one rises in (460ms). */
export function Roll({
  value,
  variant,
  style,
  testID,
}: {
  value: string
  variant: Variant
  style?: StyleProp<ViewStyle>
  testID?: string
}) {
  const reduced = useReducedMotion()
  const [shown, setShown] = useState({ current: value, previous: null as string | null })
  const progress = useState(() => new Animated.Value(1))[0]
  if (shown.current !== value) {
    setShown({ current: value, previous: shown.current })
  }
  useEffect(() => {
    if (shown.previous === null) {
      return
    }
    progress.setValue(0)
    const animation = reduced ? timing(progress, 1, MS.reduced, linear) : timing(progress, 1, 460, CURVE.enter)
    animation.start(({ finished }) => {
      if (finished) {
        setShown((s) => ({ current: s.current, previous: null }))
      }
    })
    return () => animation.stop()
  }, [shown.previous, progress, reduced])
  const lift = reduced ? 0 : 1
  return (
    <View style={[styles.roll, style]}>
      {shown.previous === null ? null : (
        <Animated.View
          aria-hidden
          style={[
            StyleSheet.absoluteFill,
            {
              opacity: progress.interpolate({ inputRange: [0, 0.5], outputRange: [1, 0], extrapolate: 'clamp' }),
              transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [0, -14 * lift] }) }],
            },
          ]}
        >
          <Text variant={variant}>{shown.previous}</Text>
        </Animated.View>
      )}
      <Animated.View
        style={{
          opacity: shown.previous === null ? 1 : progress,
          transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [14 * lift, 0] }) }],
        }}
      >
        <Text testID={testID} variant={variant}>
          {shown.current}
        </Text>
      </Animated.View>
    </View>
  )
}

/**
 * A light passing over a row an agent just changed (900ms, linear).
 * Plays each time `token` changes after the first render; `delay` staggers rows.
 */
export function Sweep({ token, delay = 0 }: { token: string | null; delay?: number }) {
  const reduced = useReducedMotion()
  const [width, setWidth] = useState(0)
  const x = useState(() => new Animated.Value(-1))[0]
  const first = useRef(token)
  useEffect(() => {
    if (token === null || token === first.current || width === 0) {
      return
    }
    first.current = token
    x.setValue(-1)
    const animation = reduced
      ? Animated.sequence([timing(x, 0, MS.reduced, linear, delay), timing(x, 1, MS.reduced, linear)])
      : timing(x, 1, MS.sweep, CURVE.sweep, delay)
    animation.start()
    return () => animation.stop()
  }, [token, width, delay, reduced, x])
  return (
    <View pointerEvents="none" style={styles.sweepClip} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      <Animated.View
        style={[
          styles.sweepBand,
          { width, transform: [{ translateX: x.interpolate({ inputRange: [-1, 1], outputRange: [-width, width] }) }] },
        ]}
      >
        <LinearGradient
          colors={['rgba(29,111,242,0)', 'rgba(29,111,242,0.14)', 'rgba(29,111,242,0)']}
          start={{ x: 0, y: 0.5 }}
          end={{ x: 1, y: 0.5 }}
          style={StyleSheet.absoluteFill}
        />
      </Animated.View>
    </View>
  )
}

/**
 * A date tile arriving: it drops in like a page flipping (560ms spring),
 * then rings once (900ms). Plays on mount; key it by the interview so a new
 * booking plays it again.
 */
export function DropIn({ children, radius = 9, delay = 0 }: { children: ReactNode; radius?: number; delay?: number }) {
  const reduced = useReducedMotion()
  const drop = useState(() => new Animated.Value(0))[0]
  const ring = useState(() => new Animated.Value(0))[0]
  useEffect(() => {
    const fall = reduced ? timing(drop, 1, MS.reduced, linear, delay) : timing(drop, 1, 560, CURVE.enter, delay)
    const ringOut = timing(ring, 1, MS.sweep, CURVE.move)
    fall.start(({ finished }) => {
      if (finished && !reduced) {
        ringOut.start()
      }
    })
    return () => {
      fall.stop()
      ringOut.stop()
    }
  }, [drop, ring, reduced, delay])
  const flip = reduced
    ? []
    : [
        { translateY: drop.interpolate({ inputRange: [0, 1], outputRange: [-10, 0] }) },
        { scaleX: drop.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1] }) },
        { scaleY: drop.interpolate({ inputRange: [0, 1], outputRange: [0.34, 1] }) },
      ]
  return (
    <View>
      <Animated.View
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFill,
          {
            borderRadius: radius,
            borderWidth: 2,
            borderColor: 'rgba(29,111,242,0.45)',
            opacity: ring.interpolate({ inputRange: [0, 0.01, 1], outputRange: [0, 1, 0] }),
            transform: [{ scale: ring.interpolate({ inputRange: [0, 1], outputRange: [1, 1.5] }) }],
          },
        ]}
      />
      <Animated.View
        style={{ opacity: drop.interpolate({ inputRange: [0, 0.4, 1], outputRange: [0, 1, 1] }), transform: flip }}
      >
        {children}
      </Animated.View>
    </View>
  )
}

/** The design's switch: the knob springs across and stretches while pressed (140ms). */
export function Switch({
  value,
  onValueChange,
  label,
  disabled = false,
  testID,
}: {
  value: boolean
  onValueChange: (value: boolean) => void
  label: string
  disabled?: boolean
  testID?: string
}) {
  const t = useTheme()
  const reduced = useReducedMotion()
  const on = useState(() => new Animated.Value(value ? 1 : 0))[0]
  const squish = useState(() => new Animated.Value(0))[0]
  useEffect(() => {
    const animation = Animated.timing(on, {
      toValue: value ? 1 : 0,
      duration: reduced ? MS.reduced : 340,
      easing: reduced ? linear : CURVE.enter,
      useNativeDriver: false,
    })
    animation.start()
    return () => animation.stop()
  }, [on, value, reduced])
  const press = (toValue: number) =>
    Animated.timing(squish, { toValue, duration: 140, easing: CURVE.move, useNativeDriver: false }).start()
  const knobWidth = squish.interpolate({ inputRange: [0, 1], outputRange: [24, 30] })
  const left = Animated.add(
    on.interpolate({ inputRange: [0, 1], outputRange: [2, 20] }),
    Animated.multiply(on, squish.interpolate({ inputRange: [0, 1], outputRange: [0, -6] })),
  )
  return (
    <Pressable
      testID={testID}
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityState={{ checked: value, disabled }}
      disabled={disabled}
      hitSlop={8}
      onPressIn={() => press(1)}
      onPressOut={() => press(0)}
      onPress={() => onValueChange(!value)}
      style={{ opacity: disabled ? 0.45 : 1 }}
    >
      <Animated.View
        style={[
          styles.track,
          { backgroundColor: on.interpolate({ inputRange: [0, 1], outputRange: [t.switchOff, t.accent] }) },
        ]}
      >
        <Animated.View style={[styles.knob, { width: knobWidth, left }]} />
      </Animated.View>
    </Pressable>
  )
}

/** Three amber dots that blink in turn: an agent is working. Loops only while shown. */
export function WorkingDots({ color }: { color: string }) {
  const reduced = useReducedMotion()
  const beats = useState(() => [0, 1, 2].map(() => new Animated.Value(0)))[0]
  useEffect(() => {
    if (reduced) {
      return
    }
    const loops = beats.map((beat, i) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(i * 150),
          timing(beat, 1, 480, CURVE.move),
          timing(beat, 0, 480, CURVE.move),
          Animated.delay((2 - i) * 150),
        ]),
      ),
    )
    for (const loop of loops) {
      loop.start()
    }
    return () => {
      for (const loop of loops) {
        loop.stop()
      }
    }
  }, [beats, reduced])
  return (
    <View style={styles.dots} aria-hidden>
      {beats.map((beat, i) => (
        <Animated.View
          key={i}
          style={[
            styles.dot,
            {
              backgroundColor: color,
              opacity: reduced ? 0.6 : beat.interpolate({ inputRange: [0, 1], outputRange: [0.25, 1] }),
              transform: [{ translateY: beat.interpolate({ inputRange: [0, 1], outputRange: [0, -2] }) }],
            },
          ]}
        />
      ))}
    </View>
  )
}

/** The live dot. While `pulsing`, a ring breathes out of it. */
export function LiveDot({ color, pulsing = false }: { color: string; pulsing?: boolean }) {
  const reduced = useReducedMotion()
  const ring = useState(() => new Animated.Value(0))[0]
  useEffect(() => {
    if (!pulsing || reduced) {
      ring.setValue(0)
      return
    }
    const loop = Animated.loop(timing(ring, 1, 1400, CURVE.move))
    loop.start()
    return () => loop.stop()
  }, [pulsing, reduced, ring])
  return (
    <View style={styles.live}>
      <Animated.View
        style={[
          StyleSheet.absoluteFill,
          styles.liveDot,
          {
            backgroundColor: color,
            opacity: ring.interpolate({ inputRange: [0, 1], outputRange: [pulsing ? 0.45 : 0, 0] }),
            transform: [{ scale: ring.interpolate({ inputRange: [0, 1], outputRange: [1, 2.6] }) }],
          },
        ]}
      />
      <View style={[styles.liveDot, { backgroundColor: color }]} />
    </View>
  )
}

interface ToastState {
  show: (message: string) => void
}

const ToastContext = createContext<ToastState | null>(null)

/** One short message at a time above the tab bar: rises in with the spring, leaves faster than it came. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const t = useTheme()
  const insets = useSafeAreaInsets()
  const reduced = useReducedMotion()
  const [message, setMessage] = useState<string | null>(null)
  const progress = useState(() => new Animated.Value(0))[0]
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const show = useCallback(
    (next: string) => {
      if (timer.current) {
        clearTimeout(timer.current)
      }
      setMessage(next)
      progress.setValue(0)
      ;(reduced ? timing(progress, 1, MS.reduced, linear) : timing(progress, 1, 460, CURVE.enter)).start()
      timer.current = setTimeout(() => {
        timing(progress, 0, MS.exit, CURVE.exit).start(({ finished }) => {
          if (finished) {
            setMessage(null)
          }
        })
      }, 2600)
    },
    [progress, reduced],
  )
  useEffect(
    () => () => {
      if (timer.current) {
        clearTimeout(timer.current)
      }
    },
    [],
  )
  const value = useMemo(() => ({ show }), [show])
  return (
    <ToastContext value={value}>
      {children}
      {message === null ? null : (
        <Animated.View
          pointerEvents="none"
          accessibilityLiveRegion="polite"
          testID="toast"
          style={[
            styles.toast,
            {
              bottom: insets.bottom + 96,
              backgroundColor: t.ink,
              opacity: progress,
              transform: [
                { translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [reduced ? 0 : 14, 0] }) },
                { scale: progress.interpolate({ inputRange: [0, 1], outputRange: [reduced ? 1 : 0.96, 1] }) },
              ],
            },
          ]}
        >
          <Text variant="small" style={{ color: t.sheet, fontSize: 14 }}>
            {message}
          </Text>
        </Animated.View>
      )}
    </ToastContext>
  )
}

export function useToast(): ToastState {
  const value = use(ToastContext)
  if (!value) {
    throw new Error('useToast() outside ToastProvider')
  }
  return value
}

const styles = StyleSheet.create({
  roll: { overflow: 'hidden' },
  sweepClip: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, overflow: 'hidden' },
  sweepBand: { position: 'absolute', top: 0, bottom: 0, left: 0 },
  track: { width: 46, height: 28, borderRadius: RADIUS.pill },
  knob: {
    position: 'absolute',
    top: 2,
    height: 24,
    borderRadius: RADIUS.pill,
    backgroundColor: '#ffffff',
    shadowColor: '#000',
    shadowOpacity: 0.18,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 1 },
    elevation: 2,
  },
  dots: { flexDirection: 'row', alignItems: 'center', gap: 3, marginLeft: 2 },
  dot: { width: 4, height: 4, borderRadius: 2 },
  live: { width: 8, height: 8 },
  liveDot: { width: 8, height: 8, borderRadius: 4 },
  toast: {
    position: 'absolute',
    alignSelf: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: RADIUS.pill,
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
  },
})
