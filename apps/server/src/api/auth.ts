import { Authenticated, CurrentUser, FullAccess } from '@job-tracker/contracts/api'
import { Forbidden, NotSignedIn } from '@job-tracker/contracts/errors'
import type { Actor } from '@job-tracker/contracts/models'
import { Effect, Layer } from 'effect'
import { HttpEffect, HttpServerRequest, HttpServerResponse } from 'effect/http'

import { sha256 } from '../auth/crypto'
import { ensureOwner, passwordRequired } from '../auth/owner'
import { SESSION_COOKIE, SESSION_TTL_MS, findSession } from '../auth/session'
import { TOKEN_PREFIX } from '../mcp/token'
import { actorForToken } from '../operations'
import { Store } from '../store'

// Who is calling the API, decided once per request:
//
// 1. An Authorization header means a program (an agent, the phone app). The
//    token must be valid; a bad one is refused even when the app has no
//    password, so a typo never silently falls back to some other identity.
// 2. No header means a browser. Only same-site requests get in, so another
//    site's page can't drive the API with your cookie (or, without
//    APP_PASSWORD, with no cookie at all). Then it's the session cookie, or
//    the owner when there's no password.

/** The web app is you, in person. */
const YOU: Actor = { kind: 'you', via: null }

/** The browser says where a request came from: Sec-Fetch-Site everywhere current, Origin as a fallback. */
function crossSite(request: HttpServerRequest.HttpServerRequest) {
  const site = request.headers['sec-fetch-site']
  if (site) {
    return site !== 'same-origin' && site !== 'none'
  }
  const origin = request.headers.origin
  if (!origin) {
    return false
  }
  try {
    return new URL(origin).host !== request.headers.host
  } catch {
    return true
  }
}

const viaHttps = (request: HttpServerRequest.HttpServerRequest) =>
  request.headers['x-forwarded-proto'] === 'https' || request.url.startsWith('https:')

/** Sends the session cookie with this response. `token: null` clears it. */
export const setSessionCookie = (token: string | null) =>
  HttpEffect.appendPreResponseHandler((request, response) =>
    (token === null
      ? HttpServerResponse.expireCookie(response, SESSION_COOKIE, { path: '/' })
      : HttpServerResponse.setCookie(response, SESSION_COOKIE, token, {
          httpOnly: true,
          sameSite: 'lax',
          secure: viaHttps(request),
          path: '/',
          maxAge: `${SESSION_TTL_MS} millis`,
        })
    ).pipe(Effect.orDie),
  )

const authenticate = Effect.gen(function* () {
  const request = yield* HttpServerRequest.HttpServerRequest
  const authorization = request.headers.authorization
  if (authorization !== undefined) {
    const token = /^Bearer\s+(\S+)$/i.exec(authorization)?.[1]
    if (!token?.startsWith(TOKEN_PREFIX)) {
      return yield* new NotSignedIn()
    }
    const store = yield* Store
    const found = yield* store.useAgentToken(yield* Effect.promise(() => sha256(token)), new Date())
    if (!found) {
      return yield* new NotSignedIn()
    }
    return { user: found.user, access: found.token.access, actor: actorForToken(found.token) }
  }
  if (crossSite(request)) {
    return yield* new Forbidden({ reason: 'Requests from another site need a bearer token' })
  }
  if (!passwordRequired()) {
    return { user: yield* ensureOwner, access: 'full' as const, actor: YOU }
  }
  const cookie = request.cookies[SESSION_COOKIE]
  const session = cookie ? yield* findSession(cookie) : null
  if (!cookie || !session) {
    return yield* new NotSignedIn()
  }
  if (session.renewed) {
    yield* setSessionCookie(cookie)
  }
  return { user: session.user, access: 'full' as const, actor: YOU }
})

/** Middleware implementations. They need the Store, which the API's layer provides from the app's runtime. */
export const AuthLive = Layer.mergeAll(
  Layer.effect(
    Authenticated,
    Effect.gen(function* () {
      const store = yield* Store
      return (httpEffect) =>
        authenticate.pipe(
          Effect.provideService(Store, store),
          Effect.catchTag('DatabaseError', Effect.die),
          Effect.flatMap((current) => Effect.provideService(httpEffect, CurrentUser, current)),
        )
    }),
  ),
  Layer.succeed(FullAccess, (httpEffect) =>
    Effect.gen(function* () {
      if ((yield* CurrentUser).access !== 'full') {
        return yield* new Forbidden({ reason: 'This token is for agents: it cannot do that' })
      }
      return yield* httpEffect
    }),
  ),
)
