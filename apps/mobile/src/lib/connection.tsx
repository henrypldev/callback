import { createContext, use, useCallback, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'

import { createApi, isSignedOut } from './api'
import type { CallApi, Connection } from './api'
import { clearConnection, loadConnection, saveConnection } from './storage'

// Who the app is connected to. `null` means show the connect screen.

interface ConnectionState {
  /** False until the stored connection has been read. */
  ready: boolean
  connection: Connection | null
  /** Why the app went back to the connect screen, if the server turned the token down. */
  notice: string | null
  connect: (connection: Connection) => Promise<void>
  disconnect: () => Promise<void>
  /** The server turned the token down (revoked): go back to the connect screen and say why. */
  tokenRejected: () => Promise<void>
  /** Calls the API as this connection. A refused token disconnects. */
  api: CallApi
}

const Context = createContext<ConnectionState | null>(null)

const unavailable: CallApi = () => Promise.reject(new Error('Not connected'))

export function ConnectionProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false)
  const [connection, setConnection] = useState<Connection | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  useEffect(() => {
    void loadConnection()
      .then(setConnection)
      .catch(() => setConnection(null))
      .finally(() => setReady(true))
  }, [])

  const connect = useCallback(async (next: Connection) => {
    await saveConnection(next)
    setNotice(null)
    setConnection(next)
  }, [])

  const disconnect = useCallback(async () => {
    await clearConnection()
    setConnection(null)
  }, [])

  const tokenRejected = useCallback(async () => {
    setNotice('The server no longer accepts this device token. Connect again with a new one.')
    await disconnect()
  }, [disconnect])

  const api = useMemo<CallApi>(() => {
    if (!connection) {
      return unavailable
    }
    const call = createApi(connection)
    return async (fn) => {
      try {
        return await call(fn)
      } catch (error) {
        if (isSignedOut(error)) {
          await tokenRejected()
        }
        throw error
      }
    }
  }, [connection, tokenRejected])

  const value = useMemo(
    () => ({ ready, connection, notice, connect, disconnect, tokenRejected, api }),
    [ready, connection, notice, connect, disconnect, tokenRejected, api],
  )
  return <Context value={value}>{children}</Context>
}

export function useConnection(): ConnectionState {
  const value = use(Context)
  if (!value) {
    throw new Error('useConnection() outside ConnectionProvider')
  }
  return value
}

/** The API for the connected server. Only call it on screens behind the connect screen. */
export const useApi = () => useConnection().api
