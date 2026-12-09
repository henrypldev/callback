import { useState } from 'react'

import { errorMessage } from './form'

/**
 * Wraps async event handlers so React gets a plain `void` callback and
 * failures land in `error` instead of becoming unhandled rejections.
 *
 *   const { act, error } = useAction()
 *   <button onClick={act(async () => save())}>
 */
export function useAction() {
  const [error, setError] = useState<string | null>(null)
  const act =
    <Args extends Array<unknown>>(fn: (...args: Args) => Promise<void>) =>
    (...args: Args): void => {
      setError(null)
      fn(...args).catch((error_: unknown) => setError(errorMessage(error_)))
    }
  return { act, error }
}
