import type { ChangeTopic } from '@job-tracker/contracts/api'
import { useRouter } from '@tanstack/react-router'
import { useEffect } from 'react'

// Keeps every open page current. The server's event stream says which kind
// of data changed (the inbox, an agent over MCP, the built-in agent, another
// tab); the page re-runs its loaders. Bursts (an agent making five changes)
// collapse into one refetch.

export function useLiveUpdates(onTopic?: (topic: ChangeTopic) => void) {
  const router = useRouter()
  useEffect(() => {
    const source = new EventSource('/api/v1/events')
    let timer: ReturnType<typeof setTimeout> | undefined
    source.onmessage = (event: MessageEvent<string>) => {
      try {
        const { topic } = JSON.parse(event.data) as { topic: ChangeTopic }
        onTopic?.(topic)
      } catch {
        // Not ours; refetch anyway.
      }
      clearTimeout(timer)
      timer = setTimeout(() => void router.invalidate(), 250)
    }
    return () => {
      clearTimeout(timer)
      source.close()
    }
  }, [router, onTopic])
}
