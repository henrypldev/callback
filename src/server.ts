import handler from '@tanstack/react-start/server-entry'

import { startBackgroundSync } from './server/background'

// Server entry. TanStack Start handles HTTP (including its built-in CSRF
// check on server functions: browsers mark cross-site requests with
// Sec-Fetch-Site, and those are refused). We add the background mailbox
// sync, started when the server first loads.

startBackgroundSync()

export default {
  fetch: (request: Request) => handler.fetch(request),
}
