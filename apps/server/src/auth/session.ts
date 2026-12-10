import { Effect } from 'effect'

import { Store } from '../store/Store'
import { randomToken, sha256 } from './crypto'

// Browser sessions: an opaque random token in an HttpOnly cookie, its
// SHA-256 in the database. No JWTs: the session is looked up on every
// request anyway, and a row we can delete is a logout that really logs you
// out. Hashed at rest, so a database leak can't be replayed as logins.
//
// This file is the storage half. Setting the cookie is the caller's job
// (the HTTP API in ../api/auth.ts, the web app's server functions).

export const SESSION_COOKIE = 'callback_session'
export const SESSION_TTL_MS = 30 * 24 * 3600 * 1000
/** Sliding expiry: renew when less than this is left, so active people stay signed in. */
const RENEW_BELOW_MS = 15 * 24 * 3600 * 1000

/** Starts a session and returns the token for the cookie. */
export const createSession = Effect.fn('createSession')(function* (userId: string) {
  const store = yield* Store
  const token = randomToken()
  yield* store.createSession({
    tokenHash: yield* Effect.promise(() => sha256(token)),
    userId,
    expiresAt: new Date(Date.now() + SESSION_TTL_MS),
  })
  return token
})

/**
 * The session's user, or null. Past halfway it's extended, and `renewed`
 * tells the caller to send the cookie again with a fresh max-age.
 */
export const findSession = Effect.fn('findSession')(function* (token: string) {
  const store = yield* Store
  const tokenHash = yield* Effect.promise(() => sha256(token))
  const now = new Date()
  const found = yield* store.findSession(tokenHash, now)
  if (!found) {
    return null
  }
  const renewed = found.expiresAt.getTime() - now.getTime() < RENEW_BELOW_MS
  if (renewed) {
    yield* store.extendSession(tokenHash, new Date(now.getTime() + SESSION_TTL_MS))
  }
  return { user: found.user, renewed }
})

export const deleteSession = Effect.fn('deleteSession')(function* (token: string) {
  const store = yield* Store
  yield* store.deleteSession(yield* Effect.promise(() => sha256(token)))
})
