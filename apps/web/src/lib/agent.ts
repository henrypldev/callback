import { createAgent, registerTools } from '@ui-sdk/react/agent'

/**
 * Lets a browser's built-in agent (WebMCP) read and operate the page through
 * ui-sdk's components. Anything marked `data-agent-confirm`, like deleting an
 * application, asks the person first. A browser without WebMCP ignores this.
 */
export function connectBrowserAgent() {
  const agent = createAgent({
    allow: (step) => !step.confirm || window.confirm(`${step.confirm}. Allow it?`),
  })
  return registerTools(agent, { allow: () => true })
}
