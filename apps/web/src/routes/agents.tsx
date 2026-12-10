import { createFileRoute } from '@tanstack/react-router'

import { AgentTokens } from '~/components/AgentTokens'
import { Page } from '~/components/Shell'
import { listAgentTokens } from '~/server/agents'

export const Route = createFileRoute('/agents')({
  loader: () => listAgentTokens(),
  component: Agents,
})

function Agents() {
  const tokens = Route.useLoaderData()
  return (
    <Page crumbs={[{ label: 'Agents' }]}>
      <div className="space-y-10">
        <header className="space-y-2">
          <p className="cb-eyebrow">Agents</p>
          <h1 className="text-page-title">Connect the agents you already use</h1>
          <p className="text-lead text-secondary max-w-xl">
            They read your applications and keep them up to date over MCP, with a token you create here.
          </p>
        </header>
        <AgentTokens tokens={tokens} />
      </div>
    </Page>
  )
}
