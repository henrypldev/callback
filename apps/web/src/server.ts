import { startBackgroundSync } from '@job-tracker/server/background'
import { MCP_PATH, handleMcp } from '@job-tracker/server/mcp/handler'
import handler from '@tanstack/react-start/server-entry'

// Server entry. TanStack Start handles HTTP (including its built-in CSRF
// check on server functions: browsers mark cross-site requests with
// Sec-Fetch-Site, and those are refused). We add the background mailbox
// sync, started when the server first loads, and the MCP endpoint for AI
// agents, which authenticates with its own bearer tokens instead of the
// session cookie (see server/mcp/handler.ts).

startBackgroundSync()

export default {
  fetch: (request: Request) =>
    new URL(request.url).pathname === MCP_PATH ? handleMcp(request) : handler.fetch(request),
}
