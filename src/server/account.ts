import { createServerFn } from '@tanstack/react-start'
import { Effect, Option, Schema } from 'effect'

import type { Mailbox } from '~/domain/models'

import { TokenCipher } from './auth/crypto'
import { GoogleOAuth } from './auth/google'
import { googleConfigured } from './auth/live'
import { currentUser, endSession, requireUser } from './auth/session'
import { syncStep } from './mail/sync'
import { runServer, runServerWithMail } from './runtime'
import { Store } from './store'

// Server functions for the signed-in person: who am I, onboarding, and the
// Gmail connection. Same pattern as ./applications.ts.

/** What the UI may know about a mailbox: never the token. */
export interface MailboxView {
  address: string
  status: Mailbox['status']
  startDate: Date | null
  cursor: Date | null
  scanned: number
  matched: number
  lastSyncedAt: Date | null
  lastError: string | null
  /** 0–1: how far the cursor has walked from the start date to now. */
  progress: number
  caughtUp: boolean
}

function toView(m: Mailbox, now = new Date()): MailboxView {
  const span = m.startDate && m.cursor ? now.getTime() - m.startDate.getTime() : 0
  const done = m.startDate && m.cursor ? m.cursor.getTime() - m.startDate.getTime() : 0
  // The cursor stops a few minutes short of now on purpose (see mail/sync.ts).
  const caughtUp = !!m.cursor && now.getTime() - m.cursor.getTime() < 15 * 60 * 1000
  return {
    address: m.address,
    status: m.status,
    startDate: m.startDate,
    cursor: m.cursor,
    scanned: m.scanned,
    matched: m.matched,
    lastSyncedAt: m.lastSyncedAt,
    lastError: m.lastError,
    progress: caughtUp ? 1 : span > 0 ? Math.min(1, Math.max(0, done / span)) : 0,
    caughtUp,
  }
}

const loadMailbox = (userId: string) =>
  Effect.flatMap(Store, (store) => store.getMailbox(userId)).pipe(Effect.map((m) => (m ? toView(m) : null)))

/** Called by the root route on every navigation to decide where you may go. */
export const getViewer = createServerFn({ method: 'GET' }).handler(() =>
  runServer(
    Effect.gen(function* () {
      const user = yield* currentUser
      return {
        user,
        mailbox: user ? yield* loadMailbox(user.id) : null,
        googleConfigured: googleConfigured(),
        devSignIn: import.meta.env.DEV,
      }
    }),
  ),
)

export type Viewer = Awaited<ReturnType<typeof getViewer>>

export const signOut = createServerFn({ method: 'POST' }).handler(() =>
  runServer(endSession.pipe(Effect.as({ ok: true }))),
)

export const getMailbox = createServerFn({ method: 'GET' }).handler(() =>
  runServer(requireUser.pipe(Effect.flatMap((user) => loadMailbox(user.id)))),
)

/**
 * Last onboarding step: "look at email received since <date>". Points the
 * sync cursor at that date; the onboarding page then pumps `syncNow` and the
 * cron carries on in the background.
 */
export const startSync = createServerFn({ method: 'POST' })
  .validator(Schema.toStandardSchemaV1(Schema.Struct({ startDate: Schema.Date })))
  .handler(({ data }) =>
    runServer(
      Effect.gen(function* () {
        const user = yield* requireUser
        const store = yield* Store
        // Clamp to a sane range: not in the future, not more than two years back.
        const now = Date.now()
        const start = new Date(Math.min(now, Math.max(data.startDate.getTime(), now - 2 * 365 * 24 * 3600 * 1000)))
        yield* store.startMailboxSync(user.id, start)
        yield* store.markOnboarded(user.id, new Date())
        return yield* loadMailbox(user.id)
      }),
    ),
  )

/** "I'll add jobs by hand": finishes onboarding without Gmail. */
export const skipGmail = createServerFn({ method: 'POST' }).handler(() =>
  runServer(
    Effect.gen(function* () {
      const user = yield* requireUser
      const store = yield* Store
      yield* store.markOnboarded(user.id, new Date())
      return { ok: true }
    }),
  ),
)

/** Runs one bounded sync step for the signed-in person and returns where things stand. */
export const syncNow = createServerFn({ method: 'POST' }).handler(() =>
  runServerWithMail(
    Effect.gen(function* () {
      const user = yield* requireUser
      const step = yield* syncStep(user.id)
      return { step, mailbox: yield* loadMailbox(user.id) }
    }),
  ),
)

/** Revokes the grant at Google (best effort) and forgets the token. Applications stay. */
export const disconnectGmail = createServerFn({ method: 'POST' }).handler(() =>
  runServerWithMail(
    Effect.gen(function* () {
      const user = yield* requireUser
      const store = yield* Store
      const sealed = yield* store.disconnectMailbox(user.id)
      if (sealed) {
        const cipher = yield* TokenCipher
        const google = yield* GoogleOAuth
        const token = yield* cipher.decrypt(sealed, user.id).pipe(Effect.option)
        if (Option.isSome(token)) {
          yield* google.revoke(token.value)
        }
      }
      return { ok: true }
    }),
  ),
)
