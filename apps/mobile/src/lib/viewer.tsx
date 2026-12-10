import type { Viewer } from '@job-tracker/contracts/api'
import { createContext, use } from 'react'
import type { ReactNode } from 'react'
import { View } from 'react-native'

import { Button } from '~/ui/controls'
import { Loading } from '~/ui/layout'
import { Text } from '~/ui/text'

import { useApi, useConnection } from './connection'
import { useResource } from './resource'

// The account's view of the server: who you are, the mailbox, the
// classifier. Loaded once behind the connect screen and kept live (a mailbox
// event reloads it), so every screen reads it without its own fetch.

const Context = createContext<Viewer | null>(null)

export function ViewerProvider({ children }: { children: ReactNode }) {
  const api = useApi()
  const { disconnect } = useConnection()
  const viewer = useResource(() => api((c) => c.account.viewer()), ['mailbox'])
  if (viewer.data) {
    return <Context value={viewer.data}>{children}</Context>
  }
  if (viewer.error) {
    return (
      <View testID="viewer-error" style={{ flex: 1, justifyContent: 'center', padding: 24, gap: 16 }}>
        <Text variant="cardTitle">Can’t reach your tracker</Text>
        <Text tone="secondary">{viewer.error}</Text>
        <Button testID="viewer-retry" label="Try again" variant="primary" onPress={() => void viewer.reload()} />
        <Button testID="viewer-disconnect" label="Use another server" onPress={() => void disconnect()} />
      </View>
    )
  }
  return <Loading />
}

export function useViewer(): Viewer {
  const value = use(Context)
  if (!value) {
    throw new Error('useViewer() outside ViewerProvider')
  }
  return value
}
