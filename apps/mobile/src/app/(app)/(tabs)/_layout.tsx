import { Tabs } from 'expo-router'
import { Platform } from 'react-native'

import { HomeIcon, GearIcon, ListIcon } from '~/ui/icons'
import { FONT, useTheme } from '~/ui/theme'

export default function TabsLayout() {
  const t = useTheme()
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: t.accentText,
        tabBarInactiveTintColor: t.secondary,
        tabBarStyle: {
          backgroundColor: t.tabbar,
          borderTopColor: t.divider,
          // The web preview has no safe-area insets, and its default bar clips the labels.
          height: Platform.OS === 'web' ? 72 : undefined,
          paddingTop: Platform.OS === 'web' ? 8 : undefined,
          paddingBottom: Platform.OS === 'web' ? 14 : undefined,
        },
        tabBarLabelStyle: { fontFamily: FONT.medium, fontSize: 11, lineHeight: 14 },
        sceneStyle: { backgroundColor: t.frame },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Home',
          tabBarButtonTestID: 'tab-home',
          tabBarIcon: ({ color }) => <HomeIcon color={color} />,
        }}
      />
      <Tabs.Screen
        name="applications"
        options={{
          title: 'Applications',
          tabBarButtonTestID: 'tab-applications',
          tabBarIcon: ({ color }) => <ListIcon color={color} />,
        }}
      />
      <Tabs.Screen
        name="settings"
        options={{
          title: 'Settings',
          tabBarButtonTestID: 'tab-settings',
          tabBarIcon: ({ color }) => <GearIcon color={color} />,
        }}
      />
    </Tabs>
  )
}
