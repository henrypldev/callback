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

/** Which writes touch which kind of data. Reads, sessions and the sync lease are left out. */
const topics = {
  createApplication: 'applications',
  updateApplication: 'applications',
  deleteApplication: 'applications',
  changeStatus: 'applications',
  mergeApplications: 'applications',
  addInterview: 'applications',
  updateInterview: 'applications',
  deleteInterview: 'applications',
  applyEmail: 'applications',
  rescanMailbox: 'applications',
  markOnboarded: 'mailbox',
  connectMailbox: 'mailbox',
  startMailboxSync: 'mailbox',
  recordSyncProgress: 'mailbox',
  releaseMailbox: 'mailbox',
  createAgentToken: 'tokens',
  deleteAgentToken: 'tokens',
} satisfies Partial<Record<keyof StoreShape, ChangeTopic>>

type Method = (...args: ReadonlyArray<unknown>) => Effect.Effect<unknown, unknown>

/** Wraps a Store so each write in `topics` publishes its topic once it succeeds. */
export const announceChanges = (store: StoreShape, changes: PubSub.PubSub<ChangeTopic>): StoreShape => {
  const wrapped: Record<string, Method> = {}
  for (const [name, topic] of Object.entries(topics)) {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- every StoreShape member is a function returning an Effect.
    const write = store[name as keyof StoreShape] as Method
    wrapped[name] = (...args) => write(...args).pipe(Effect.tap(() => PubSub.publish(changes, topic)))
  }
  return { ...store, ...wrapped }
}

/** Provides the decorated Store, plus Changes for the events endpoint to subscribe to. */
export const withChanges = <E, R>(store: Layer.Layer<Store, E, R>) =>
  Layer.effect(
    Store,
    Effect.gen(function* () {
      return announceChanges(yield* Store, yield* Changes)
    }),
  ).pipe(Layer.provide(store), Layer.provideMerge(ChangesLive))
