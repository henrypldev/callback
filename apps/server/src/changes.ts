import type { ChangeTopic } from '@job-tracker/contracts/api'
import { Context, Effect, Layer, PubSub } from 'effect'

import { Store } from './store/Store'
import type { StoreShape } from './store/Store'

// "Something changed": the feed behind GET /api/v1/events, so a client can
// refetch when the background sync, an agent or another device writes.
//
// Every write goes through the Store, so the feed is a decorator on it:
// after a write succeeds, publish the kind of data it touched. Events carry
// no data and no user id (some writes, like sync progress, only know the
// mailbox id). That's fine for a single-user app: a client learns only that
// it should refetch, and the refetch is authorized like any other request.

export class Changes extends Context.Service<Changes, PubSub.PubSub<ChangeTopic>>()('job-tracker/server/Changes') {}

/**
 * Sliding: a client that stops reading loses old events instead of growing
 * memory. Losing one is harmless; the next refetch reads everything.
 */
export const ChangesLive = Layer.effect(Changes, PubSub.sliding<ChangeTopic>(64))

const logged: Array<ChangeTopic> = ['applications', 'activity']
const asked: Array<ChangeTopic> = ['applications', 'activity', 'questions']

/** Which writes touch which kinds of data. Reads, sessions and the sync lease are left out. */
const topics = {
  createApplication: logged,
  updateApplication: logged,
  deleteApplication: asked,
  changeStatus: logged,
  setFollowUp: logged,
  mergeApplications: asked,
  addInterview: logged,
  updateInterview: logged,
  deleteInterview: ['applications'],
  addNote: logged,
  deleteNote: ['applications'],
  addContact: logged,
  deleteContact: ['applications'],
  undoActivity: logged,
  markActivitySeen: ['activity'],
  askQuestion: asked,
  answerQuestion: asked,
  applyEmail: asked,
  rescanMailbox: asked,
  setPreferences: ['preferences'],
  deleteEverything: ['applications', 'activity', 'questions', 'preferences', 'mailbox', 'tokens', 'agent'],
  markOnboarded: ['mailbox'],
  saveImapLogin: ['mailbox'],
  connectMailbox: ['mailbox'],
  setMailboxPaused: ['mailbox'],
  startMailboxSync: ['mailbox'],
  recordSyncProgress: ['mailbox'],
  releaseMailbox: ['mailbox'],
  createAgentToken: ['tokens'],
  deleteAgentToken: ['tokens'],
  queueAgentRun: ['agent'],
  claimAgentRun: ['agent'],
  finishAgentRun: ['agent'],
  failInterruptedAgentRuns: ['agent'],
} satisfies Partial<Record<keyof StoreShape, ReadonlyArray<ChangeTopic>>>

type Method = (...args: ReadonlyArray<unknown>) => Effect.Effect<unknown, unknown>

/**
 * Wraps a Store so each write in `topics` publishes its topics once it
 * succeeds. A write that returns null changed nothing (a status it already
 * had, a question already open, no job waiting), so it announces nothing:
 * the built-in agent's worker wakes on `agent` and must not wake itself.
 */
export const announceChanges = (store: StoreShape, changes: PubSub.PubSub<ChangeTopic>): StoreShape => {
  const wrapped: Record<string, Method> = {}
  for (const [name, touched] of Object.entries(topics)) {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- every StoreShape member is a function returning an Effect.
    const write = store[name as keyof StoreShape] as Method
    wrapped[name] = (...args) =>
      write(...args).pipe(Effect.tap((result) => (result === null ? Effect.void : PubSub.publishAll(changes, touched))))
  }
  return { ...store, ...wrapped }
}

/**
 * Provides the decorated Store, plus Changes for the events endpoint to
 * subscribe to. `decorate` wraps it further (the built-in agent's triggers),
 * over the announcing Store so what those queue is announced too.
 */
export const withChanges = <E, R>(
  store: Layer.Layer<Store, E, R>,
  decorate: (store: StoreShape) => StoreShape = (s) => s,
) =>
  Layer.effect(
    Store,
    Effect.gen(function* () {
      return decorate(announceChanges(yield* Store, yield* Changes))
    }),
  ).pipe(Layer.provide(store), Layer.provideMerge(ChangesLive))
