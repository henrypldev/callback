import { NotSignedIn } from '@job-tracker/contracts/errors'
import { ensureOwner, passwordRequired } from '@job-tracker/server/auth/owner'
import {
  SESSION_COOKIE,
  SESSION_TTL_MS,
  createSession,
  deleteSession,
  findSession,
} from '@job-tracker/server/auth/session'
import { deleteCookie, getCookie, getRequestHeader, getRequestUrl, setCookie } from '@tanstack/react-start/server'
import { Effect } from 'effect'

// Single user. There's one account, the owner, created on first use.
//
// Who can get in is decided in two layers:
// 1. The network. The app listens on 127.0.0.1 only, and `tailscale serve`
//    publishes it to your tailnet over HTTPS. Nobody off your tailnet can
//    even open a connection.
// 2. Optionally, APP_PASSWORD. Without it, whoever reaches the app is the
//    owner. With it, you sign in once per device and get a session cookie.
//
// Sessions are stored by @job-tracker/server/auth/session; this file sets
// the cookie:
//
// - HttpOnly: page JavaScript (and any XSS) can't read the cookie.
// - SameSite=Lax: the browser won't attach it to cross-site POSTs. (Server
//   functions are also behind TanStack Start's CSRF check, which matters
//   most when there's no password and so no cookie at all.)
// - Secure when the request came in over https.

const cookieOptions = (maxAgeMs: number) => ({
  httpOnly: true,
  sameSite: 'lax' as const,
  // `tailscale serve` terminates HTTPS and says so in X-Forwarded-Proto.
  secure: getRequestUrl().protocol === 'https:' || getRequestHeader('x-forwarded-proto') === 'https',
  path: '/',
  maxAge: Math.floor(maxAgeMs / 1000),
})

export const startSession = Effect.fn('startSession')(function* (userId: string) {
  setCookie(SESSION_COOKIE, yield* createSession(userId), cookieOptions(SESSION_TTL_MS))
})

/** The signed-in user, or null. Renews the session when it's past halfway. */
export const currentUser = Effect.gen(function* () {
  if (!passwordRequired()) {
    return yield* ensureOwner
  }
  const token = getCookie(SESSION_COOKIE)
  if (!token) {
    return null
  }
  const found = yield* findSession(token)
  if (found?.renewed) {
    setCookie(SESSION_COOKIE, token, cookieOptions(SESSION_TTL_MS))
  }
  return found?.user ?? null
})

export const requireUser = currentUser.pipe(
  Effect.flatMap((user) => (user ? Effect.succeed(user) : Effect.fail(new NotSignedIn()))),
)

export const endSession = Effect.gen(function* () {
  const token = getCookie(SESSION_COOKIE)
  if (token) {
    yield* deleteSession(token)
  }
  deleteCookie(SESSION_COOKIE, { path: '/' })
})
