import { Actor } from '@job-tracker/contracts/models'
import { createMcpHandler } from '@modelcontextprotocol/server'
import { Effect, Exit, Schema } from 'effect'

import { sha256 } from '../auth/crypto'
import { actorForToken } from '../operations'
import { runExit } from '../runtime'
import { Store } from '../store'
import { TOKEN_PREFIX } from './token'
import { trackerServer } from './tools'

// POST /mcp: the tracker as an MCP server, for AI agents (Claude Code,
// Claude Desktop, anything that speaks MCP over Streamable HTTP).
//
// Who gets in:
// 1. The network, same as the web app: only devices on your tailnet can
//    open a connection (see auth/session.ts).
// 2. A bearer token, always, even without APP_PASSWORD. An agent can't do
//    the browser sign-in, and unlike a person it's a program that might be
//    running somewhere you've forgotten about, so each one gets its own
//    token from Settings that you can revoke on its own. Only the token's
//    SHA-256 is stored.
//
// The SDK's handler is stateless: every request builds a fresh McpServer
// (cheap, it's a list of tool definitions) bound to the token's owner, and
// nothing is kept between requests. That's why it works behind any proxy
// and survives restarts without clients noticing.

export const MCP_PATH = '/mcp'

const isActor = Schema.is(Actor)

const handler = createMcpHandler(({ authInfo }) => {
  const userId = authInfo?.extra?.userId
  const actor = authInfo?.extra?.actor
  if (typeof userId !== 'string' || !isActor(actor)) {
    // Unreachable: handleMcp only calls fetch with an authenticated caller.
    throw new Error('MCP request without an authenticated user')
  }
  return trackerServer({ userId, actor })
})

const unauthorized = (message: string) =>
  Response.json(
    { error: 'unauthorized', message },
    { status: 401, headers: { 'www-authenticate': 'Bearer realm="job-tracker"' } },
  )

/**
 * Refuses browser requests from another site's page. Agents aren't browsers
 * and send no Origin. This is defence in depth, not the guard: the bearer
 * token is. (It doesn't stop DNS rebinding, where the attacker's page and
 * Host header share one hostname; the token, which that page can't have,
 * does.)
 */
function crossOrigin(request: Request) {
  const origin = request.headers.get('origin')
  if (!origin) {
    return false
  }
  try {
    return new URL(origin).host !== new URL(request.url).host
  } catch {
    return true
  }
}

export async function handleMcp(request: Request): Promise<Response> {
  if (crossOrigin(request)) {
    return Response.json({ error: 'forbidden', message: 'Cross-origin requests are not allowed' }, { status: 403 })
  }
  const token = /^Bearer\s+(\S+)$/i.exec(request.headers.get('authorization') ?? '')?.[1]
  if (!token?.startsWith(TOKEN_PREFIX)) {
    return unauthorized('Send an agent token from Settings as "Authorization: Bearer cbk_…"')
  }
  const found = await runExit(
    Effect.gen(function* () {
      const store = yield* Store
      return yield* store.useAgentToken(yield* Effect.promise(() => sha256(token)), new Date())
    }),
  )
  if (Exit.isFailure(found)) {
    return Response.json({ error: 'server_error', message: 'Could not check the token' }, { status: 500 })
  }
  if (!found.value) {
    return unauthorized('Unknown or revoked token')
  }
  return handler.fetch(request, {
    authInfo: {
      token,
      clientId: found.value.token.id,
      scopes: [],
      extra: { userId: found.value.user.id, actor: actorForToken(found.value.token) },
    },
  })
}
