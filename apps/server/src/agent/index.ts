import type { AgentRunRequest } from '@job-tracker/contracts/api'
import { AgentUnavailable } from '@job-tracker/contracts/errors'
import type { AgentRun } from '@job-tracker/contracts/models'
import { Effect, Exit, PubSub } from 'effect'

import { ensureOwner } from '../auth/owner'
import { Changes } from '../changes'
import { agentModel } from '../config'
import { appRuntime } from '../runtime'
import { Store } from '../store'
import { promptFor, staleApplications } from './jobs'
import { AgentRunner, AgentRunnerLive } from './runner'
import { claudeSignIn } from './signin'

// The built-in agent: a queue of jobs (the agent_runs table) and one worker
// per server process that runs them one at a time with the Claude Agent SDK
// (./runner.ts). Jobs come from you (POST /agent/runs) or from triggers
// (./triggers.ts, and the daily follow-up check below). MCP stays for
// outside agents; none of this needs it to be set up.

/** GET /agent: whether it can run, and what it's doing. */
export const agentStatus = Effect.fn('agentStatus')(function* (userId: string) {
  const store = yield* Store
  const signIn = yield* claudeSignIn
  const [running] = yield* store.listAgentRuns(userId, { status: 'running', limit: 1 })
  return {
    available: signIn.signedIn,
    reason: signIn.signedIn ? null : signIn.reason,
    model: agentModel(),
    running: running ?? null,
  }
})

/** POST /agent/runs: queues a job, or returns the identical one already waiting. */
export const startAgentJob = Effect.fn('startAgentJob')(function* (userId: string, request: AgentRunRequest) {
  const signIn = yield* claudeSignIn
  if (!signIn.signedIn) {
    return yield* new AgentUnavailable({ reason: signIn.reason })
  }
  const store = yield* Store
  const { run } = yield* store.queueAgentRun(userId, { ...request, trigger: 'manual', subjectKey: null }, new Date())
  return run
})

/** The job a run row describes, or null when its application was deleted since. */
function requestOf(run: AgentRun): AgentRunRequest | null {
  if (run.job === 'tidy') {
    return { job: 'tidy', applicationId: null }
  }
  return run.applicationId === null ? null : { job: run.job, applicationId: run.applicationId }
}

const DAY_MS = 24 * 60 * 60 * 1000
/** Even with nothing announced, look again this often (for the daily check). */
const IDLE_MS = 60 * 60 * 1000

/** Queues a follow-up draft for each application that has gone quiet, if the person turned that on. */
const queueFollowUps = Effect.gen(function* () {
  if (!(yield* claudeSignIn).signedIn) {
    return
  }
  const store = yield* Store
  const owner = yield* ensureOwner
  const now = new Date()
  const { builtinAgent } = yield* store.getPreferences(owner.id)
  for (const due of staleApplications(yield* store.listApplications(owner.id), builtinAgent, now)) {
    yield* store.queueAgentRun(owner.id, { ...due, trigger: 'auto' }, now)
  }
})

/**
 * Runs queued jobs one at a time, forever. Wakes when something is queued
 * (the change feed's `agent` topic) and at least hourly; checks for stale
 * applications once a day. On start, a run left `running` by a stopped
 * server is marked failed: its agent process died with it.
 */
export const agentWorker = Effect.gen(function* () {
  const store = yield* Store
  const runner = yield* AgentRunner
  const announced = yield* PubSub.subscribe(yield* Changes)
  const queued = PubSub.take(announced).pipe(Effect.repeat({ until: (topic) => topic === 'agent' }))
  yield* store.failInterruptedAgentRuns(new Date())
  let checkedAt = 0
  for (;;) {
    const next = yield* store.claimAgentRun(new Date())
    if (next) {
      const { userId, run } = next
      const request = requestOf(run)
      const outcome = request
        ? yield* runner.run({ userId, request, ...promptFor(request, new Date()) })
        : ({ ok: false, error: 'The application was deleted.', costUsd: null } as const)
      yield* store.finishAgentRun(run.id, {
        status: outcome.ok ? 'done' : 'failed',
        summary: outcome.ok ? outcome.summary : null,
        error: outcome.ok ? null : outcome.error,
        costUsd: outcome.costUsd,
        finishedAt: new Date(),
      })
      continue
    }
    if (Date.now() - checkedAt >= DAY_MS) {
      checkedAt = Date.now()
      yield* queueFollowUps.pipe(Effect.catchCause((cause) => Effect.logWarning('Follow-up check failed', cause)))
      continue
    }
    yield* queued.pipe(Effect.timeoutOption(IDLE_MS))
  }
}).pipe(Effect.scoped)

const startedKey = Symbol.for('job-tracker/agent-started')

/**
 * Starts the worker once per server process. Only the server calls this, so
 * scripts and tests that open the app's runtime don't run jobs. If the
 * worker stops on an error it starts again a minute later.
 */
export function startBuiltinAgent() {
  const g = globalThis as typeof globalThis & { [startedKey]?: boolean }
  if (g[startedKey]) {
    return
  }
  g[startedKey] = true
  const loop = async (): Promise<never> => {
    const exit = await appRuntime().runPromiseExit(
      agentWorker.pipe(
        Effect.provide(AgentRunnerLive),
        Effect.tapCause((cause) => Effect.logError('Built-in agent stopped; restarting in a minute.', cause)),
      ),
    )
    if (Exit.isFailure(exit)) {
      await new Promise((resolve) => {
        setTimeout(resolve, 60_000)
      })
    }
    return loop()
  }
  void loop()
}
