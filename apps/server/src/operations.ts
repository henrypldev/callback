import type { ApplicationStatus } from '@job-tracker/contracts/types'
import { Effect } from 'effect'

import { Store } from './store'
import type { ApplicationPatch, NewInterview } from './store'

// Writes with a rule attached, shared by every way in: the UI's server
// functions (./applications.ts) and AI agents over MCP (./mcp). Each takes
// the user id from whoever authenticated the caller. Plain reads and
// one-call writes go straight to the Store instead.

/** Edits an application's fields and, if given, moves it to a new status (logged as a manual change). */
export const editApplication = Effect.fn('editApplication')(function* (
  userId: string,
  id: string,
  patch: ApplicationPatch,
  status?: ApplicationStatus,
) {
  const store = yield* Store
  yield* store.updateApplication(userId, id, patch)
  if (status) {
    yield* store.changeStatus(userId, { applicationId: id, to: status, source: 'manual' })
  }
})

/**
 * Adds an interview round. Adding a round implies you're interviewing: the
 * same rule the email pipeline uses (domain/status.ts), applied to entries
 * made by hand or by an agent.
 */
export const addInterviewRound = Effect.fn('addInterviewRound')(function* (userId: string, input: NewInterview) {
  const store = yield* Store
  const app = yield* store.getApplication(userId, input.applicationId)
  const interview = yield* store.addInterview(userId, input)
  if (app.status === 'applied') {
    yield* store.changeStatus(userId, { applicationId: app.id, to: 'interviewing', source: 'manual' })
  }
  return interview
})
