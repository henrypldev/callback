import { Tabs } from 'expo-router'

import { TabBar } from '~/ui/TabBar'
import { useTheme } from '~/ui/theme'

export default function TabsLayout() {
  const t = useTheme()
  return (
    <Tabs
      tabBar={(props) => <TabBar {...props} />}
      screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: t.frame } }}
    >
      <Tabs.Screen name="index" options={{ title: 'Home' }} />
      <Tabs.Screen name="applications" options={{ title: 'Applications' }} />
      <Tabs.Screen name="activity" options={{ title: 'Activity' }} />
      <Tabs.Screen name="agents" options={{ title: 'Agents' }} />
    </Tabs>
  )
}
