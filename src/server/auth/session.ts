import { deleteCookie, getCookie, getRequestUrl, setCookie } from '@tanstack/react-start/server'
import { Effect } from 'effect'

import { signInProvider } from '../config'
import { NotSignedIn } from '../errors'
import { Store } from '../store/Store'
import { clerkUser } from './clerk'
import { randomToken, sha256 } from './crypto'

// Our own sessions, used when Clerk isn't configured (Google sign-in for
// self-hosters, and local dev). With Clerk, Clerk owns the session.
//
// Sessions: an opaque random token in an HttpOnly cookie, its SHA-256 in
// the database.
//
// - HttpOnly: page JavaScript (and any XSS) can't read the cookie.
// - SameSite=Lax: the browser won't attach it to cross-site POSTs, which is
//   what protects our server functions (all POST) from CSRF. Lax still sends
//   it on top-level GET navigations, which the Google redirect back needs.
// - Secure on https, so it never travels in the clear in production.
// - Hashed at rest: the database only has sha256(token), so a DB leak can't
//   be replayed as logins. No JWTs: we look the session up on every request
//   anyway, and a row we can delete is a logout that really logs you out.

const COOKIE = 'callback_session'
const TTL_MS = 30 * 24 * 3600 * 1000
/** Sliding expiry: renew when less than this is left, so active people stay signed in. */
const RENEW_BELOW_MS = 15 * 24 * 3600 * 1000

const cookieOptions = (maxAgeMs: number) => ({
  httpOnly: true,
  sameSite: 'lax' as const,
  secure: getRequestUrl().protocol === 'https:',
  path: '/',
  maxAge: Math.floor(maxAgeMs / 1000),
})

export const startSession = Effect.fn('startSession')(function* (userId: string) {
  const store = yield* Store
  const token = randomToken()
  yield* store.createSession({
    tokenHash: yield* Effect.promise(() => sha256(token)),
    userId,
    expiresAt: new Date(Date.now() + TTL_MS),
  })
  setCookie(COOKIE, token, cookieOptions(TTL_MS))
})

/** The signed-in user per our own session cookie (Google sign-in, local dev). Renews it past halfway. */
const sessionUser = Effect.gen(function* () {
  const token = getCookie(COOKIE)
  if (!token) {
    return null
  }
  const store = yield* Store
  const tokenHash = yield* Effect.promise(() => sha256(token))
  const now = new Date()
  const found = yield* store.findSession(tokenHash, now)
  if (!found) {
    return null
  }
  if (found.expiresAt.getTime() - now.getTime() < RENEW_BELOW_MS) {
    yield* store.extendSession(tokenHash, new Date(now.getTime() + TTL_MS))
    setCookie(COOKIE, token, cookieOptions(TTL_MS))
  }
  return found.user
})

/**
 * The signed-in user, or null: the one seam every server function goes
 * through. Clerk when it's configured, our own sessions otherwise.
 */
export const currentUser = Effect.suspend(() => (signInProvider() === 'clerk' ? clerkUser : sessionUser))

export const requireUser = currentUser.pipe(
  Effect.flatMap((user) => (user ? Effect.succeed(user) : Effect.fail(new NotSignedIn()))),
)

export const endSession = Effect.gen(function* () {
  const token = getCookie(COOKIE)
  if (token) {
    const store = yield* Store
    yield* store.deleteSession(yield* Effect.promise(() => sha256(token)))
  }
  deleteCookie(COOKIE, { path: '/' })
})
