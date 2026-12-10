import { deleteCookie, getCookie, getRequestHeader, getRequestUrl, setCookie } from '@tanstack/react-start/server'
import { Effect } from 'effect'

import { appPassword } from '../config'
import { NotSignedIn } from '../errors'
import { Store } from '../store/Store'
import { randomToken, sha256 } from './crypto'

// Single user. There's one account, the owner, created on first use.
//
// Who can get in is decided in two layers:
// 1. The network. The app listens on 127.0.0.1 only, and `tailscale serve`
//    publishes it to your tailnet over HTTPS. Nobody off your tailnet can
//    even open a connection.
// 2. Optionally, APP_PASSWORD. Without it, whoever reaches the app is the
//    owner. With it, you sign in once per device and get a session cookie.
//
// Sessions: an opaque random token in an HttpOnly cookie, its SHA-256 in
// the database.
//
// - HttpOnly: page JavaScript (and any XSS) can't read the cookie.
// - SameSite=Lax: the browser won't attach it to cross-site POSTs. (Server
//   functions are also behind TanStack Start's CSRF check, which matters
//   most when there's no password and so no cookie at all.)
// - Secure when the request came in over https.
// - Hashed at rest: the database only has sha256(token), so a DB leak can't
//   be replayed as logins. No JWTs: we look the session up on every request
//   anyway, and a row we can delete is a logout that really logs you out.

/** The owner's row. Email is only a stable key; nothing is sent to it. */
const OWNER = { email: 'owner@localhost', name: null }

export const ensureOwner = Effect.flatMap(Store, (store) => store.upsertUser(OWNER))

/** True when APP_PASSWORD is set, so the app asks for it. */
export const passwordRequired = () => appPassword() !== null

const COOKIE = 'callback_session'
const TTL_MS = 30 * 24 * 3600 * 1000
/** Sliding expiry: renew when less than this is left, so active people stay signed in. */
const RENEW_BELOW_MS = 15 * 24 * 3600 * 1000

const cookieOptions = (maxAgeMs: number) => ({
  httpOnly: true,
  sameSite: 'lax' as const,
  // `tailscale serve` terminates HTTPS and says so in X-Forwarded-Proto.
  secure: getRequestUrl().protocol === 'https:' || getRequestHeader('x-forwarded-proto') === 'https',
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

/** The signed-in user, or null. Renews the session when it's past halfway. */
export const currentUser = Effect.gen(function* () {
  if (!passwordRequired()) {
    return yield* ensureOwner
  }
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
