import type { Preferences } from '@job-tracker/contracts/models'
import { useRouter } from '@tanstack/react-router'
import { useState } from 'react'

import { api } from './api'
import { errorMessage } from './form'
import { useSyncedState } from './useSyncedState'

/**
 * Preferences as the page shows them: a change shows at once, is saved
 * whole (PUT /preferences), and snaps back with a message if the save fails.
 */
export function usePreferences(saved: Preferences) {
  const router = useRouter()
  const [shown, setShown] = useSyncedState(saved)
  const [error, setError] = useState<string | null>(null)

  async function update(change: (current: Preferences) => Preferences) {
    const next = change(shown)
    setShown(next)
    setError(null)
    try {
      await api((c) => c.account.setPreferences({ payload: next }))
      await router.invalidate()
    } catch (error_) {
      setShown(saved)
      setError(errorMessage(error_))
    }
  }

  return { preferences: shown, update, error }
}
