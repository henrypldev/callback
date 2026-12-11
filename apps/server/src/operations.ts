import type { Actor, AgentToken } from '@job-tracker/contracts/models'
import { AGENT_CLIENT_LABELS } from '@job-tracker/contracts/types'
import type { AgentClient, ApplicationStatus } from '@job-tracker/contracts/types'
import { likelyDuplicates } from '@job-tracker/domain/duplicates'
import { Effect } from 'effect'

import { randomToken, sha256 } from './auth/crypto'
import { TOKEN_PREFIX } from './mcp/token'
import { Store } from './store'
import type { ApplicationPatch, By, NewInterview } from './store'

// Operations with a rule attached, shared by every way in: the HTTP API
// (./api) and AI agents over MCP (./mcp). Each takes
// the user id from whoever authenticated the caller. Plain reads and
// one-call writes go straight to the Store instead.

/**
 * Who a bearer token acts as. A device (`full`) is you, named after the
 * token; an agent is named after its app ("Claude"), or after the token when
 * the app is "other".
 */
export function actorForToken(token: Pick<AgentToken, 'id' | 'name' | 'access' | 'client'>): Actor {
  if (token.access === 'full') {
    return { kind: 'you', via: token.name }
  }
  return {
    kind: 'agent',
    name: token.client === 'other' ? token.name : AGENT_CLIENT_LABELS[token.client],
    client: token.client,
    tokenId: token.id,
  }
}

/** Edits an application's fields and, if given, moves it to a new status. Each is logged as `by`'s. */
export const editApplication = Effect.fn('editApplication')(function* (
  userId: string,
  id: string,
  patch: ApplicationPatch,
  status: ApplicationStatus | undefined,
  by: By,
) {
  const store = yield* Store
  yield* store.updateApplication(userId, id, patch, by)
  if (status) {
    yield* store.changeStatus(userId, { applicationId: id, to: status }, by)
  }
})

/**
 * Adds an interview round. Adding a round implies you're interviewing: the
 * same rule the email pipeline uses (domain/status.ts), applied to entries
 * made by hand or by an agent.
 */
export const addInterviewRound = Effect.fn('addInterviewRound')(function* (
  userId: string,
  input: NewInterview,
  by: By,
) {
  const store = yield* Store
  const app = yield* store.getApplication(userId, input.applicationId)
  const interview = yield* store.addInterview(userId, input, by)
  if (app.status === 'applied') {
    yield* store.changeStatus(userId, { applicationId: app.id, to: 'interviewing' }, by)
  }
  return interview
})

/**
 * Applications this one could be merged into, likely duplicates first.
 * Empty when the application doesn't exist.
 */
export const listMergeTargets = Effect.fn('listMergeTargets')(function* (userId: string, id: string) {
  const store = yield* Store
  const apps = yield* store.listApplications(userId)
  const self = apps.find((a) => a.id === id)
  if (!self) {
    return []
  }
  const likely = new Set(likelyDuplicates(self, apps, yield* store.listCompanyAliases(userId)).map((a) => a.id))
  return apps
    .filter((a) => a.id !== self.id)
    .map((a) => ({ id: a.id, company: a.company, role: a.role, status: a.status, likely: likely.has(a.id) }))
    .sort((a, b) => Number(b.likely) - Number(a.likely))
})

/**
 * Makes a bearer token and returns it. This is the only time the token
 * exists in plain text: the store keeps its hash, so a lost token is
 * replaced, not recovered.
 */
export const createToken = Effect.fn('createToken')(function* (
  userId: string,
  input: Pick<AgentToken, 'name' | 'access'> & { client: Exclude<AgentClient, 'callback'> },
) {
  const store = yield* Store
  const token = `${TOKEN_PREFIX}${randomToken()}`
  const created = yield* store.createAgentToken({
    userId,
    name: input.name.slice(0, 80),
    access: input.access,
    // A device token is you, not an app.
    client: input.access === 'full' ? 'other' : input.client,
    hint: token.slice(-4),
    tokenHash: yield* Effect.promise(() => sha256(token)),
  })
  return { ...created, token }
})
