import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { query } from '@anthropic-ai/claude-agent-sdk'
import type { SDKResultMessage } from '@anthropic-ai/claude-agent-sdk'
import type { AgentRunRequest } from '@job-tracker/contracts/api'
import { Context, Effect, Layer } from 'effect'

import { randomToken, sha256 } from '../auth/crypto'
import { agentConfig, agentMcpUrl } from '../config'
import type { DatabaseError } from '../errors'
import { TOKEN_PREFIX } from '../mcp/token'
import { Store } from '../store'
import { summaryOf } from './jobs'

// The one place the Claude Agent SDK is called. Everything else (the queue,
// triggers, prompts) talks to `AgentRunner`, so tests swap in a fake that
// makes the tool calls itself.
//
// The agent gets no Claude Code tools but WebSearch and WebFetch. Its
// tracker tools are this server's own MCP endpoint, reached over loopback
// HTTP with a token of client `callback`: the same tools, rules (Settings ›
// Agents), questions and Activity as any outside agent, under the name
// "Callback". The token's secret is new each time the server starts and
// lives only in memory; the database keeps its hash.

export interface AgentTask {
  userId: string
  request: AgentRunRequest
  systemPrompt: string
  prompt: string
}

export type AgentOutcome =
  | { ok: true; summary: string | null; costUsd: number | null }
  | { ok: false; error: string; costUsd: number | null }

export class AgentRunner extends Context.Service<
  AgentRunner,
  { run: (task: AgentTask) => Effect.Effect<AgentOutcome, DatabaseError> }
>()('job-tracker/server/agent/AgentRunner') {}

/** Per job. A prep note with research is typically a dozen turns and well under a dollar. */
const MAX_TURNS = 30
const MAX_BUDGET_USD = 1

const WEB_TOOLS = ['WebSearch', 'WebFetch']

/**
 * What the Claude Code process may see of ours: enough to run, reach the
 * network and sign in. Not the mailbox password, APP_PASSWORD or the rest.
 */
const PASSED_ENV = [
  'PATH',
  'HOME',
  'TMPDIR',
  'LANG',
  'HTTPS_PROXY',
  'https_proxy',
  'HTTP_PROXY',
  'http_proxy',
  'NO_PROXY',
  'no_proxy',
  'NODE_EXTRA_CA_CERTS',
  'SSL_CERT_FILE',
  'ANTHROPIC_API_KEY',
  'ANTHROPIC_BASE_URL',
  'CLAUDE_CODE_OAUTH_TOKEN',
]

function childEnv(configDir: string) {
  const env: NodeJS.ProcessEnv = {
    // Its own config folder, so nothing from a Claude Code install on this
    // computer (settings, CLAUDE.md, MCP servers, sign-in) applies.
    CLAUDE_CONFIG_DIR: configDir,
    CLAUDE_AGENT_SDK_CLIENT_APP: 'callback-job-tracker/1.0',
  }
  for (const name of PASSED_ENV) {
    const value = process.env[name]
    if (value) {
      env[name] = value
    }
  }
  return env
}

const outcomeOf = (result: SDKResultMessage): AgentOutcome => {
  const costUsd = result.total_cost_usd
  if (result.subtype === 'success') {
    return result.is_error
      ? { ok: false, error: summaryOf(result.result) ?? 'The agent failed', costUsd }
      : { ok: true, summary: summaryOf(result.result), costUsd }
  }
  const why = {
    error_max_turns: `Stopped after ${MAX_TURNS} turns.`,
    error_max_budget_usd: `Stopped at its $${MAX_BUDGET_USD} budget.`,
    error_during_execution: 'The agent failed while running.',
    error_max_structured_output_retries: 'The agent failed while running.',
  }[result.subtype]
  return { ok: false, error: summaryOf([why, ...result.errors].join(' ')) ?? why, costUsd }
}

/** Runs one task through the SDK and reads its result message. Never throws: a failure is an outcome. */
async function runQuery(task: AgentTask, token: string, model: string, signal: AbortSignal): Promise<AgentOutcome> {
  const abortController = new AbortController()
  signal.addEventListener('abort', () => abortController.abort())
  const scratch = mkdtempSync(join(tmpdir(), 'callback-agent-'))
  try {
    const session = query({
      prompt: task.prompt,
      options: {
        systemPrompt: task.systemPrompt,
        model,
        tools: WEB_TOOLS,
        allowedTools: [...WEB_TOOLS, 'mcp__tracker'],
        // Nobody is there to approve anything: what isn't allowed above is denied.
        permissionMode: 'dontAsk',
        mcpServers: {
          tracker: { type: 'http', url: agentMcpUrl(), headers: { Authorization: `Bearer ${token}` } },
        },
        strictMcpConfig: true,
        settingSources: [],
        persistSession: false,
        cwd: scratch,
        env: childEnv(join(scratch, '.claude')),
        maxTurns: MAX_TURNS,
        maxBudgetUsd: MAX_BUDGET_USD,
        abortController,
      },
    })
    for await (const message of session) {
      if (message.type === 'result') {
        return outcomeOf(message)
      }
    }
    return { ok: false, error: 'The agent ended without a result.', costUsd: null }
  } catch (error) {
    return {
      ok: false,
      error: summaryOf(error instanceof Error ? error.message : String(error)) ?? 'The agent failed',
      costUsd: null,
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }
}

export const AgentRunnerLive = Layer.effect(
  AgentRunner,
  Effect.gen(function* () {
    const store = yield* Store
    /** This process's secret for each user's Callback token, made on first use. */
    const tokens = new Map<string, string>()

    const tokenFor = Effect.fn('tokenFor')(function* (userId: string) {
      const known = tokens.get(userId)
      if (known) {
        return known
      }
      const token = `${TOKEN_PREFIX}${randomToken()}`
      yield* store.setBuiltinAgentToken(userId, {
        tokenHash: yield* Effect.promise(() => sha256(token)),
        hint: token.slice(-4),
      })
      tokens.set(userId, token)
      return token
    })

    return {
      run: (task) =>
        Effect.gen(function* () {
          const config = agentConfig()
          if (!config.available) {
            return { ok: false, error: config.reason, costUsd: null } as const
          }
          const token = yield* tokenFor(task.userId)
          return yield* Effect.promise((signal) => runQuery(task, token, config.model, signal))
        }),
    }
  }),
)
