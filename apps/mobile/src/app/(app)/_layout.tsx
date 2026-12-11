import { Stack } from 'expo-router'

import { ChangesProvider } from '~/lib/changes'
import { ViewerProvider } from '~/lib/viewer'
import { ToastProvider } from '~/ui/motion'
import { useTheme } from '~/ui/theme'

/** Everything behind the connect screen: the live event stream and the account, then the screens. */
export default function AppLayout() {
  const t = useTheme()
  return (
    <ChangesProvider>
      <ViewerProvider>
        <ToastProvider>
          <Stack
            screenOptions={{
              headerStyle: { backgroundColor: t.frame },
              headerTintColor: t.accentText,
              headerShadowVisible: false,
              headerTitleStyle: { color: t.ink },
              contentStyle: { backgroundColor: t.frame },
            }}
          >
            <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
            <Stack.Screen name="settings/index" options={{ title: 'Settings', headerBackTitle: 'Back' }} />
            <Stack.Screen name="applications/[id]" options={{ headerShown: false }} />
          </Stack>
        </ToastProvider>
      </ViewerProvider>
    </ChangesProvider>
  )
}
