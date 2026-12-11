import type { ChangeTopic } from '@job-tracker/contracts/api'
import { useCallback, useEffect, useRef, useState } from 'react'

import { errorMessage } from './api'
import { useOnChange } from './changes'

export interface Resource<T> {
  data: T | undefined
  error: string | null
  /** True until the first answer. */
  loading: boolean
  /** True while a reload runs (pull to refresh, or a live update). */
  refreshing: boolean
  reload: () => Promise<void>
}

/**
 * Loads data when the screen opens and again whenever the server reports a
 * change in one of `topics`. The previous data stays on screen while it
 * reloads, so a live update never flashes a spinner.
 */
export function useResource<T>(
  load: () => Promise<T>,
  topics: ReadonlyArray<ChangeTopic>,
  /** Changing it loads again, for a screen whose `load` depends on a parameter. */
  key = '',
): Resource<T> {
  const [data, setData] = useState<T>()
  const [error, setError] = useState<string | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const loadRef = useRef(load)
  useEffect(() => {
    loadRef.current = load
  }, [load])
  // Answers can arrive out of order; only the newest request may set state.
  const latest = useRef(0)

  const reload = useCallback(async () => {
    const request = ++latest.current
    setRefreshing(true)
    try {
      const next = await loadRef.current()
      if (request === latest.current) {
        setData(next)
        setError(null)
      }
    } catch (error_) {
      if (request === latest.current) {
        setError(errorMessage(error_))
      }
    } finally {
      if (request === latest.current) {
        setRefreshing(false)
      }
    }
  }, [])

  useEffect(() => {
    // Fetching from the server on open is the point of the effect; the state it sets is the answer.
    // oxlint-disable-next-line react/set-state-in-effect
    void reload()
  }, [reload, key])
  useOnChange(topics, () => void reload())

  return { data, error, loading: data === undefined && error === null, refreshing, reload }
}
