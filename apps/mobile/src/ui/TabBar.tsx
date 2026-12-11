import type { Tabs } from 'expo-router'
import { useEffect, useRef, useState } from 'react'
import type { ComponentProps, ReactNode } from 'react'
import { Animated, LayoutAnimation, Pressable, StyleSheet, View } from 'react-native'
import type { ColorValue } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { GridIcon, HomeIcon, PlugIcon, PulseIcon } from './icons'
import { CURVE, MS, useReducedMotion } from './motion'
import { Text } from './text'
import { RADIUS, useTheme } from './theme'

type TabBarProps = Parameters<NonNullable<ComponentProps<typeof Tabs>['tabBar']>>[0]

type Glyph = (p: { color: ColorValue; size?: number; strokeWidth?: number }) => ReactNode

const TABS = new Map<string, { label: string; Icon: Glyph }>([
  ['index', { label: 'Home', Icon: HomeIcon }],
  ['applications', { label: 'Applications', Icon: GridIcon }],
  ['activity', { label: 'Activity', Icon: PulseIcon }],
  ['agents', { label: 'Agents', Icon: PlugIcon }],
])

interface Box {
  x: number
  width: number
}

/**
 * The design's floating tab bar: a frosted capsule where the current tab is
 * a white pill with its name, and the others are glyphs. The pill slides to
 * the tab you pick with a little overshoot (420ms), and the name fades in (220ms).
 */
export function TabBar({ state, emitter, navigateToTab }: TabBarProps) {
  const t = useTheme()
  const insets = useSafeAreaInsets()
  const reduced = useReducedMotion()
  const [boxes, setBoxes] = useState<Record<string, Box>>({})
  const [pill] = useState(() => ({ x: new Animated.Value(0), width: new Animated.Value(0) }))
  const [label] = useState(() => new Animated.Value(1))
  const [shown] = useState(() => new Animated.Value(0))
  const placed = useRef(false)
  const active = state.routes[state.index]?.key ?? ''
  const target = boxes[active]

  useEffect(() => {
    if (!target) {
      return
    }
    if (!placed.current) {
      placed.current = true
      pill.x.setValue(target.x)
      pill.width.setValue(target.width)
      shown.setValue(1)
      return
    }
    const spring = { duration: reduced ? MS.reduced : MS.enter, easing: CURVE.enter, useNativeDriver: false }
    const animation = Animated.parallel([
      Animated.timing(pill.x, { toValue: target.x, ...spring }),
      Animated.timing(pill.width, { toValue: target.width, ...spring }),
    ])
    animation.start()
    return () => animation.stop()
  }, [target, pill, shown, reduced])

  useEffect(() => {
    label.setValue(0)
    Animated.timing(label, { toValue: 1, duration: 220, delay: 80, easing: CURVE.move, useNativeDriver: true }).start()
  }, [active, label])

  return (
    <View pointerEvents="box-none" style={[styles.dock, { bottom: Math.max(insets.bottom - 8, 16) }]}>
      <View accessibilityRole="tablist" style={[styles.bar, { backgroundColor: t.tabbar }]}>
        <Animated.View
          style={[styles.pill, { backgroundColor: t.tabbarOn, left: pill.x, width: pill.width, opacity: shown }]}
        />
        {state.routes.map((route, index) => {
          const tab = TABS.get(route.name)
          if (!tab) {
            return null
          }
          const focused = index === state.index
          const color = focused ? t.ink : t.tabbarOff
          return (
            <Pressable
              key={route.key}
              testID={`tab-${route.name === 'index' ? 'home' : route.name}`}
              accessibilityRole="tab"
              accessibilityLabel={tab.label}
              accessibilityState={{ selected: focused }}
              onLayout={(e) => {
                const { x, width } = e.nativeEvent.layout
                setBoxes((b) =>
                  b[route.key]?.x === x && b[route.key]?.width === width ? b : { ...b, [route.key]: { x, width } },
                )
              }}
              onPress={() => {
                const event = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true })
                if (!focused && !event.defaultPrevented) {
                  LayoutAnimation.configureNext(
                    LayoutAnimation.create(reduced ? MS.reduced : MS.enter, 'easeInEaseOut', 'scaleX'),
                  )
                  navigateToTab(route.key)
                }
              }}
              style={focused ? styles.on : styles.off}
            >
              <tab.Icon color={color} size={focused ? 20 : 22} strokeWidth={focused ? 2 : 1.8} />
              {focused ? (
                <Animated.View style={{ opacity: label }}>
                  <Text variant="bodyMedium" numberOfLines={1} style={styles.label}>
                    {tab.label}
                  </Text>
                </Animated.View>
              ) : null}
            </Pressable>
          )
        })}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  dock: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    padding: 6,
    borderRadius: RADIUS.pill,
    shadowColor: '#000',
    shadowOpacity: 0.18,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 10 },
    elevation: 8,
  },
  pill: {
    position: 'absolute',
    top: 6,
    height: 48,
    borderRadius: RADIUS.pill,
    shadowColor: '#000',
    shadowOpacity: 0.08,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 1 },
  },
  on: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 48, paddingHorizontal: 18 },
  off: { width: 52, height: 48, alignItems: 'center', justifyContent: 'center' },
  label: { fontFamily: 'Inter_600SemiBold' },
})
