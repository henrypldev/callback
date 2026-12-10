import { API_PREFIX, handleApi } from '@job-tracker/server/api/handler'
import { startBackgroundSync } from '@job-tracker/server/background'
import { MCP_PATH, handleMcp } from '@job-tracker/server/mcp/handler'
import handler from '@tanstack/react-start/server-entry'

// Server entry. TanStack Start handles HTTP (including its built-in CSRF
// check on server functions: browsers mark cross-site requests with
// Sec-Fetch-Site, and those are refused). We add the background mailbox
// sync, started when the server first loads, the HTTP API under /api/ (see
// @job-tracker/server/api) and the MCP endpoint for AI agents, which
// authenticates with its own bearer tokens (see server/mcp/handler.ts).

startBackgroundSync()

export default {
  fetch: (request: Request) => {
    const { pathname } = new URL(request.url)
    if (pathname === MCP_PATH) {
      return handleMcp(request)
    }
    return pathname.startsWith(API_PREFIX) ? handleApi(request) : handler.fetch(request)
  },
}
