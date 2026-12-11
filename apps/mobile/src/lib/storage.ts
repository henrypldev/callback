import { deleteItemAsync, getItemAsync, setItemAsync } from 'expo-secure-store'
import { Platform } from 'react-native'

import type { Connection } from './api'

// The server address and device token live in the Keychain (iOS) or
// Keystore (Android) through expo-secure-store. A browser has no secure
// store, so the web build, which exists to preview and test the app, keeps
// them in localStorage instead.

const KEY = 'callback.connection'

const isConnection = (value: unknown): value is Connection =>
  typeof value === 'object' &&
  value !== null &&
  'serverUrl' in value &&
  typeof value.serverUrl === 'string' &&
  'token' in value &&
  typeof value.token === 'string'

export async function loadConnection(): Promise<Connection | null> {
  const raw = Platform.OS === 'web' ? globalThis.localStorage.getItem(KEY) : await getItemAsync(KEY)
  if (!raw) {
    return null
  }
  try {
    const parsed: unknown = JSON.parse(raw)
    return isConnection(parsed) ? { serverUrl: parsed.serverUrl, token: parsed.token } : null
  } catch {
    return null
  }
}

export async function saveConnection(connection: Connection): Promise<void> {
  const raw = JSON.stringify(connection)
  if (Platform.OS === 'web') {
    globalThis.localStorage.setItem(KEY, raw)
    return
  }
  await setItemAsync(KEY, raw)
}

export async function clearConnection(): Promise<void> {
  if (Platform.OS === 'web') {
    globalThis.localStorage.removeItem(KEY)
    return
  }
  await deleteItemAsync(KEY)
}
