import { Cause, Effect, Exit, Layer, Option } from 'effect'

import { ClassifierLive } from './classifier'
import { StoreLive } from './store'

/**
 * Everything server code can `yield*`. Add services here as they appear
 * (MailSource for Gmail, a Clock for tests, auth, …).
 */
export const AppLayer = Layer.mergeAll(StoreLive, ClassifierLive)
export type AppServices = Layer.Success<typeof AppLayer>

/**
 * The bridge from TanStack Start (promises) to Effect.
 *
 * Each call builds AppLayer fresh, runs the program, then tears the layer
 * down, which closes the DB connection. That's deliberate: on Workers a
 * socket can't outlive the request, so a long-lived ManagedRuntime holding
 * a connection (the usual pattern on a Node server) doesn't fit.
 *
 * Typed failures are re-thrown as plain Errors with a safe message so
 * TanStack can serialize them to the client; defects (bugs) are logged and
 * hidden behind a generic message.
 */
export async function runServer<A, E extends { message: string }>(
  program: Effect.Effect<A, E, AppServices>,
): Promise<A> {
  const exit = await Effect.runPromiseExit(
    program.pipe(
      // Log every failure with its full cause (shows up in Workers logs).
      Effect.tapCause((cause) => Effect.logError(cause)),
      Effect.provide(AppLayer),
    ),
  )
  if (Exit.isSuccess(exit)) {
    return exit.value
  }
  const failure = Cause.findErrorOption(exit.cause)
  throw new Error(Option.isSome(failure) ? failure.value.message : 'Something went wrong')
}
