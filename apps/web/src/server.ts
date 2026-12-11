import { startBuiltinAgent } from '@job-tracker/server/agent/index'
import { API_PREFIX, handleApi } from '@job-tracker/server/api/handler'
import { startBackgroundSync } from '@job-tracker/server/background'
import { MCP_PATH, handleMcp } from '@job-tracker/server/mcp/handler'
import handler from '@tanstack/react-start/server-entry'

// Server entry. TanStack Start renders the pages; the data lives behind the
// HTTP API under /api/ (@job-tracker/server/api), which the pages call like
// any other client. We also start the background mailbox sync and the
// built-in agent's worker when the server first loads, and route /mcp to the
// MCP endpoint for AI agents (the built-in agent uses it too, over loopback).

startBackgroundSync()
startBuiltinAgent()

export default {
  fetch: (request: Request) => {
    const { pathname } = new URL(request.url)
    if (pathname === MCP_PATH) {
      return handleMcp(request)
    }
    return pathname.startsWith(API_PREFIX) ? handleApi(request) : handler.fetch(request)
  },
}
