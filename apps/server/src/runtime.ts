import { Cause, Effect, Exit, Layer, ManagedRuntime, Option } from 'effect'

import { ClassifierLive } from './classifier'
import { ImapProviderLive } from './mail/imap'
import { StoreLive } from './store'

/** Everything server code can `yield*`: storage, the classifier and the mailbox reader. */
export const AppLayer = Layer.mergeAll(StoreLive, ClassifierLive, ImapProviderLive)
export type AppServices = Layer.Success<typeof AppLayer>

/**
 * One runtime for the life of the process. The app is a long-running
 * server, so the layer (and with it the database file) is opened on first use
 * and shared by every request and the background sync. Kept on globalThis
 * so Vite's dev server, which re-imports modules on edits, doesn't open the
 * database again each time.
 */
const runtimeKey = Symbol.for('job-tracker/runtime')
type Global = typeof globalThis & { [runtimeKey]?: ManagedRuntime.ManagedRuntime<AppServices, unknown> }
export const appRuntime = () => ((globalThis as Global)[runtimeKey] ??= ManagedRuntime.make(AppLayer))

/**
 * The bridge from TanStack Start (promises) to Effect.
 *
 * Typed failures are re-thrown as plain Errors with a safe message so
 * TanStack can serialize them to the client; defects (bugs) are logged and
 * hidden behind a generic message.
 */
export function runServer<A, E extends { message: string }>(program: Effect.Effect<A, E, AppServices>): Promise<A> {
  return toPromise(runExit(program))
}

/** Runs a program and returns its Exit, for callers (the background sync) that handle failures themselves. */
export function runExit<A, E>(program: Effect.Effect<A, E, AppServices>) {
  return appRuntime().runPromiseExit(
    // Log every failure with its full cause.
    program.pipe(Effect.tapCause((cause) => Effect.logError(cause))),
  )
}

async function toPromise<A, E extends { message: string }>(exit: Promise<Exit.Exit<A, E | unknown>>) {
  const result = await exit
  if (Exit.isSuccess(result)) {
    return result.value
  }
  const failure = Cause.findErrorOption(result.cause)
  const message =
    Option.isSome(failure) && typeof failure.value === 'object' && failure.value !== null && 'message' in failure.value
      ? String(failure.value.message)
      : 'Something went wrong'
  throw new Error(message)
}
