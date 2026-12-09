import { useState } from 'react'

/**
 * Local state that follows `value` whenever the parent changes it. ui-sdk's
 * controlled components expect the value to change in the same tick as
 * `onValueChange`, while ours only change after a server round-trip, so the
 * control shows the choice right away and snaps to whatever the server says.
 */
export function useSyncedState<T>(value: T) {
  const [shown, setShown] = useState(value)
  const [seen, setSeen] = useState(value)
  if (seen !== value) {
    setSeen(value)
    setShown(value)
  }
  return [shown, setShown] as const
}
