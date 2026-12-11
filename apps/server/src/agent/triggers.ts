import { Effect } from 'effect'

import type { By, StoreShape } from '../store/Store'
import { dueJobs } from './jobs'
import { claudeSignIn } from './signin'

// When the built-in agent starts a job on its own. Like the change feed
// (../changes.ts), this decorates the Store: every way a round gets added or
// a status changes (the web app, the phone, an outside agent over MCP, the
// inbox, a "yes" under Needs you) ends in one of these Store writes, so
// hooking them here catches all of them, and nothing upstream has to
// remember to.
//
// After a write succeeds, read the application and queue what its new state
// calls for (./jobs.ts decides). Queueing is idempotent per subject, so a
// trigger that fires twice queues once. A trigger that fails is logged and
// never fails the write it followed.

/** The agent's own changes don't start more jobs. */
const byCallback = (by: By) => by.actor.kind === 'agent' && by.actor.client === 'callback'

export const withAgentTriggers = (store: StoreShape): StoreShape => {
  const consider = (userId: string, applicationId: string | null, change: { rejectedNow: boolean }) =>
    Effect.gen(function* () {
      if (applicationId === null || !(yield* claudeSignIn).signedIn) {
        return
      }
      const { builtinAgent } = yield* store.getPreferences(userId)
      if (!builtinAgent.enabled) {
        return
      }
      const now = new Date()
      const app = yield* store.getApplication(userId, applicationId)
      for (const due of dueJobs(app, builtinAgent, change, now)) {
        yield* store.queueAgentRun(userId, { ...due, applicationId, trigger: 'auto' }, now)
      }
    }).pipe(Effect.catchCause((cause) => Effect.logWarning('Agent trigger failed', cause)))

  return {
    ...store,
    addInterview: (userId, input, by) =>
      store
        .addInterview(userId, input, by)
        .pipe(
          Effect.tap(() =>
            byCallback(by) ? Effect.void : consider(userId, input.applicationId, { rejectedNow: false }),
          ),
        ),
    changeStatus: (userId, change, by) =>
      store
        .changeStatus(userId, change, by)
        .pipe(
          Effect.tap((changed) =>
            changed === null || byCallback(by)
              ? Effect.void
              : consider(userId, change.applicationId, { rejectedNow: change.to === 'rejected' }),
          ),
        ),
    applyEmail: (userId, email, plan) =>
      store
        .applyEmail(userId, email, plan)
        .pipe(
          Effect.tap((result) =>
            result.kind === 'recorded' && (result.interviewAdded || result.newStatus !== null)
              ? consider(userId, result.applicationId, { rejectedNow: result.newStatus === 'rejected' })
              : Effect.void,
          ),
        ),
    answerQuestion: (userId, id, answer, by) =>
      store
        .answerQuestion(userId, id, answer, by)
        .pipe(
          Effect.tap((question) =>
            question.answer === 'yes' && question.proposal.kind === 'status'
              ? consider(userId, question.applicationId, { rejectedNow: question.proposal.to === 'rejected' })
              : Effect.void,
          ),
        ),
  }
}
