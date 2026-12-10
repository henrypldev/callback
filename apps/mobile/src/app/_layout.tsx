import { Inter_400Regular, Inter_500Medium, Inter_600SemiBold } from '@expo-google-fonts/inter'
import { useFonts } from 'expo-font'
import { Stack } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import { View } from 'react-native'
import { SafeAreaProvider } from 'react-native-safe-area-context'

import { ConnectionProvider, useConnection } from '~/lib/connection'
import { useTheme } from '~/ui/theme'

// Two worlds: the connect screen until a server and token are stored, then
// the app. Stack.Protected switches between them and redirects when the
// connection appears or goes away (disconnect, or a revoked token).

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <ConnectionProvider>
        <Gate />
      </ConnectionProvider>
    </SafeAreaProvider>
  )
}

function Gate() {
  const { ready, connection } = useConnection()
  const t = useTheme()
  const [fontsLoaded, fontError] = useFonts({ Inter_400Regular, Inter_500Medium, Inter_600SemiBold })
  if (!ready || (!fontsLoaded && !fontError)) {
    return <View style={{ flex: 1, backgroundColor: t.frame }} />
  }
  return (
    <>
      <StatusBar style="auto" />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: t.frame } }}>
        <Stack.Protected guard={!connection}>
          <Stack.Screen name="connect" />
        </Stack.Protected>
        <Stack.Protected guard={connection !== null}>
          <Stack.Screen name="(app)" />
        </Stack.Protected>
      </Stack>
    </>
  )
}
