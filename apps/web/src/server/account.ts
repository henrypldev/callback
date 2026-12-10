import { ImportedMessage } from '@job-tracker/contracts/api'
import { IMPORT_BATCH } from '@job-tracker/contracts/types'
import { secretsMatch } from '@job-tracker/server/auth/crypto'
import { ensureOwner, passwordRequired } from '@job-tracker/server/auth/owner'
import { appPassword, classifierConfig, imapConfig } from '@job-tracker/server/config'
import {
  importMessages as importMailMessages,
  loadMailbox,
  rescanMailbox as rescan,
  startMailboxSync,
  syncMailboxNow,
} from '@job-tracker/server/mailbox'
import { runServer } from '@job-tracker/server/runtime'
import { Store } from '@job-tracker/server/store/index'
import { createServerFn } from '@tanstack/react-start'
import { Effect, Schema } from 'effect'

import { currentUser, endSession, requireUser, startSession } from './auth/session'

// Server functions for the owner: who am I, sign-in, onboarding, the mailbox
// and .mbox import. Same pattern as ./applications.ts.

/** Called by the root route on every navigation to decide where you may go. */
export const getViewer = createServerFn({ method: 'GET' }).handler(() =>
  runServer(
    Effect.gen(function* () {
      const user = yield* currentUser
      const classifier = classifierConfig()
      return {
        user,
        mailbox: user ? yield* loadMailbox(user.id) : null,
        /** IMAP_USER and IMAP_PASSWORD are set. */
        imapConfigured: imapConfig() !== null,
        passwordRequired: passwordRequired(),
        classifier:
          classifier.kind === 'jev'
            ? { kind: 'jev' as const, fallbackReason: null }
            : { kind: 'heuristic' as const, fallbackReason: classifier.reason },
      }
    }),
  ),
)

export type Viewer = Awaited<ReturnType<typeof getViewer>>

/**
 * Checks APP_PASSWORD and starts a session. A wrong guess costs a second, so
 * guessing a decent password over the network is hopeless.
 */
export const signIn = createServerFn({ method: 'POST' })
  .validator(Schema.toStandardSchemaV1(Schema.Struct({ password: Schema.String.check(Schema.isMaxLength(1000)) })))
  .handler(({ data }) =>
    runServer(
      Effect.gen(function* () {
        const expected = appPassword()
        if (!expected) {
          return { ok: true }
        }
        if (!(yield* Effect.promise(() => secretsMatch(data.password, expected)))) {
          yield* Effect.sleep('1 second')
          return { ok: false }
        }
        const owner = yield* ensureOwner
        yield* startSession(owner.id)
        return { ok: true }
      }),
    ),
  )

export const signOut = createServerFn({ method: 'POST' }).handler(() =>
  runServer(endSession.pipe(Effect.as({ ok: true }))),
)

/** Onboarding's last step. The onboarding page then pumps `syncNow`; the background loop carries on after you leave. */
export const startSync = createServerFn({ method: 'POST' })
  .validator(Schema.toStandardSchemaV1(Schema.Struct({ startDate: Schema.Date })))
  .handler(({ data }) =>
    runServer(
      Effect.gen(function* () {
        const user = yield* requireUser
        return yield* startMailboxSync(user.id, data.startDate)
      }),
    ),
  )

export const rescanMailbox = createServerFn({ method: 'POST' }).handler(() =>
  runServer(
    Effect.gen(function* () {
      const user = yield* requireUser
      return yield* rescan(user.id)
    }),
  ),
)

/** Onboarding without a mailbox: "I'll add jobs by hand". */
export const finishOnboarding = createServerFn({ method: 'POST' }).handler(() =>
  runServer(
    Effect.gen(function* () {
      const user = yield* requireUser
      const store = yield* Store
      yield* store.markOnboarded(user.id, new Date())
      return { ok: true }
    }),
  ),
)

/** Runs one bounded sync step now and returns where things stand. */
export const syncNow = createServerFn({ method: 'POST' }).handler(() =>
  runServer(
    Effect.gen(function* () {
      const user = yield* requireUser
      return yield* syncMailboxNow(user.id)
    }),
  ),
)

/**
 * Past emails from a Google Takeout .mbox. The browser reads the file,
 * keeps job-looking messages from the chosen date on, sorts them oldest
 * first, and sends them here in small batches.
 */
export const importMessages = createServerFn({ method: 'POST' })
  .validator(
    Schema.toStandardSchemaV1(
      Schema.Struct({ messages: Schema.Array(ImportedMessage).check(Schema.isMaxLength(IMPORT_BATCH)) }),
    ),
  )
  .handler(({ data }) =>
    runServer(
      Effect.gen(function* () {
        const user = yield* requireUser
        return yield* importMailMessages(user.id, data.messages)
      }),
    ),
  )
