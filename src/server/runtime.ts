import { Cause, Effect, Exit, Layer, Option } from 'effect'

import { GoogleOAuthLive, TokenCipherLive } from './auth/live'
import { ClassifierLive } from './classifier'
import { GmailProviderLive } from './mail/gmail'
import { StoreLive } from './store'

/** Everything most server code can `yield*`. */
export const AppLayer = Layer.mergeAll(StoreLive, ClassifierLive)
export type AppServices = Layer.Success<typeof AppLayer>

/**
 * Google + Gmail + token encryption. Kept out of AppLayer because building
 * it fails when GOOGLE_CLIENT_ID or TOKEN_ENCRYPTION_KEY is missing, and the
 * tracker itself (and local dev without Google) shouldn't depend on that.
 */
export const MailLayer = Layer.mergeAll(TokenCipherLive, GmailProviderLive.pipe(Layer.provideMerge(GoogleOAuthLive)))
export type MailServices = AppServices | Layer.Success<typeof MailLayer>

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
export function runServer<A, E extends { message: string }>(program: Effect.Effect<A, E, AppServices>): Promise<A> {
  return toPromise(runExit(program, AppLayer))
}

/** runServer for programs that also talk to Google or Gmail. */
export function runServerWithMail<A, E extends { message: string }>(
  program: Effect.Effect<A, E, MailServices>,
): Promise<A> {
  return toPromise(runExit(program, Layer.mergeAll(AppLayer, MailLayer)))
}

/** Runs with every layer and returns the Exit, for callers (cron, OAuth routes) that handle failures themselves. */
export function runExit<A, E, R, E2>(program: Effect.Effect<A, E, R>, layer: Layer.Layer<R, E2>) {
  return Effect.runPromiseExit(
    program.pipe(
      // Log every failure with its full cause (shows up in Workers logs).
      Effect.tapCause((cause) => Effect.logError(cause)),
      Effect.provide(layer),
    ),
  )
}

async function toPromise<A, E extends { message: string }>(exit: Promise<Exit.Exit<A, E | { message: string }>>) {
  const result = await exit
  if (Exit.isSuccess(result)) {
    return result.value
  }
  const failure = Cause.findErrorOption(result.cause)
  throw new Error(Option.isSome(failure) ? failure.value.message : 'Something went wrong')
}
