import type { AgentToken } from '@job-tracker/contracts/models'
import type { AgentClient } from '@job-tracker/contracts/types'
import { AGENT_CLIENT_LABELS } from '@job-tracker/contracts/types'
import { useLoaderData } from '@tanstack/react-router'

import { api } from './api'

// What every signed-in page shows: the sidebar's counts and agents, the
// open questions behind "Needs you", and whether the built-in agent is at
// work. Loaded once by the root route; the event stream keeps it current.

export async function loadRoot() {
  const [apps, tokens, agent, questions] = await Promise.all([
    api((c) => c.applications.list()),
    api((c) => c.tokens.list()),
    api((c) => c.agent.status()),
    api((c) => c.questions.list()),
  ])
  return { apps, tokens, agent, questions }
}

export type RootData = Awaited<ReturnType<typeof loadRoot>>

/** The root data. Every page but sign-in and onboarding has it. */
export function useRootData(): RootData {
  const data = useLoaderData({ from: '__root__' })
  if (!data) {
    throw new Error('useRootData() outside the signed-in app')
  }
  return data
}

/** The root data where it may be missing (onboarding). */
export const useMaybeRootData = (): RootData | null => useLoaderData({ from: '__root__' })

/** An agent you connected: one per app, with its tokens. Device tokens (`full`) aren't agents. */
export interface ConnectedAgent {
  client: AgentClient
  name: string
  tokens: Array<AgentToken>
  /** The latest any of its tokens was used. */
  lastUsedAt: Date | null
}

export function connectedAgents(tokens: ReadonlyArray<AgentToken>): Array<ConnectedAgent> {
  const order: ReadonlyArray<AgentClient> = ['claude', 'chatgpt', 'other']
  return order.flatMap((client) => {
    const mine = tokens.filter((t) => t.access === 'agent' && t.client === client)
    if (mine.length === 0) {
      return []
    }
    const used = mine.flatMap((t) => (t.lastUsedAt ? [t.lastUsedAt.getTime()] : []))
    return [
      {
        client,
        name:
          client === 'other'
            ? mine.length === 1
              ? (mine[0]?.name ?? 'MCP client')
              : 'MCP clients'
            : AGENT_CLIENT_LABELS[client],
        tokens: mine,
        lastUsedAt: used.length > 0 ? new Date(Math.max(...used)) : null,
      },
    ]
  })
}
