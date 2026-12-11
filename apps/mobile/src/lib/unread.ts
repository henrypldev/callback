import type { ActivityEntry } from '@job-tracker/contracts/models'
import { useEffect, useState } from 'react'

import { useApi } from './connection'

/**
 * The unread dots on Home and Activity. An entry unread when it first showed
 * keeps its dot while the screen stays open, though the server is told it
 * was seen (after 1.2s, like the web app).
 */
export function useUnreadDots(entries: ReadonlyArray<ActivityEntry>) {
  const api = useApi()
  const unread = entries.flatMap((e) => (e.unread ? [e.id] : []))
  const [seenOnOpen, setSeenOnOpen] = useState<ReadonlySet<string>>(() => new Set(unread))
  const fresh = unread.filter((id) => !seenOnOpen.has(id))
  if (fresh.length > 0) {
    setSeenOnOpen(new Set([...seenOnOpen, ...fresh]))
  }
  const unreadKey = unread.join()
  useEffect(() => {
    if (unreadKey === '') {
      return
    }
    const timer = setTimeout(() => void api((c) => c.activity.markSeen()).catch(() => {}), 1200)
    return () => clearTimeout(timer)
  }, [unreadKey, api])
  return (entry: ActivityEntry) => entry.unread || seenOnOpen.has(entry.id)
}
