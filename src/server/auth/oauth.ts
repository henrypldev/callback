import { deleteCookie, getCookie, getRequestUrl, setCookie } from '@tanstack/react-start/server'
import { Effect, Exit, Layer, Option } from 'effect'

import { OAuthError } from '../errors'
import { AppLayer, MailLayer, runExit } from '../runtime'
import { Store } from '../store/Store'
import { TokenCipher, randomToken } from './crypto'
import { GMAIL_SCOPE, GoogleOAuth } from './google'
import type { OAuthIntent } from './google'
import { GoogleOAuthLive } from './live'
import { currentUser, requireUser, startSession } from './session'

// The two halves of the Google redirect dance, used by the server routes in
// routes/auth/. Each returns a redirect Response.
//
// CSRF on the callback: we put a random `state` in a short-lived HttpOnly
// cookie before sending you to Google, and only accept a callback whose
// `state` matches it. The PKCE verifier rides in the same cookie.

const STATE_COOKIE = 'callback_oauth'

const redirect = (location: string) => new Response(null, { status: 302, headers: { location } })

/** The typed failure in an Exit, if it failed with one (not a defect). */
const failureOf = <A, E>(exit: Exit.Exit<A, E>) => Option.getOrNull(Exit.findErrorOption(exit))

const callbackUrl = () => `${getRequestUrl().origin}/auth/google/callback`

const errorPage = (intent: OAuthIntent, code: string) =>
  intent === 'gmail' ? `/onboarding?error=${code}` : `/signin?error=${code}`

export async function startGoogleOAuth(request: Request) {
  const intent: OAuthIntent = new URL(request.url).searchParams.get('intent') === 'gmail' ? 'gmail' : 'signin'
  const exit = await runExit(
    Effect.gen(function* () {
      const google = yield* GoogleOAuth
      // Connecting Gmail is for a signed-in person; hint Google at the same account.
      const user = intent === 'gmail' ? yield* requireUser : null
      const state = randomToken()
      const codeVerifier = randomToken()
      setCookie(STATE_COOKIE, `${intent}.${state}.${codeVerifier}`, {
        httpOnly: true,
        sameSite: 'lax',
        secure: getRequestUrl().protocol === 'https:',
        path: '/auth',
        maxAge: 600,
      })
      return yield* google.authorizationUrl({
        intent,
        redirectUri: callbackUrl(),
        state,
        codeVerifier,
        loginHint: user?.email,
      })
    }),
    Layer.mergeAll(AppLayer, GoogleOAuthLive),
  )
  if (Exit.isSuccess(exit)) {
    return redirect(exit.value)
  }
  const tag = failureOf(exit)?._tag
  if (tag === 'NotSignedIn') {
    return redirect('/signin')
  }
  return redirect(errorPage(intent, tag === 'NotConfigured' ? 'not_configured' : 'failed'))
}

export async function finishGoogleOAuth(request: Request) {
  const params = new URL(request.url).searchParams
  const [cookieIntent, expectedState, codeVerifier] = (getCookie(STATE_COOKIE) ?? '').split('.')
  deleteCookie(STATE_COOKIE, { path: '/auth' })
  const intent: OAuthIntent = cookieIntent === 'gmail' ? 'gmail' : 'signin'

  if (params.get('error')) {
    // Usually "access_denied": the person clicked Cancel on Google's screen.
    return redirect(errorPage(intent, 'denied'))
  }
  const code = params.get('code')
  if (!code || !expectedState || !codeVerifier || params.get('state') !== expectedState) {
    return redirect(errorPage(intent, 'state'))
  }

  const exit = await runExit(
    Effect.gen(function* () {
      const google = yield* GoogleOAuth
      const store = yield* Store
      const result = yield* google.exchangeCode({ code, codeVerifier, redirectUri: callbackUrl() })

      if (intent === 'signin') {
        const user = yield* store.upsertUser({
          subject: `google:${result.identity.sub}`,
          email: result.identity.email,
          name: result.identity.name,
          avatarUrl: result.identity.picture,
        })
        yield* startSession(user.id)
        return '/'
      }

      const user = yield* requireUser
      // Google's consent screen lets people untick the Gmail box.
      if (!result.grantedScopes.includes(GMAIL_SCOPE)) {
        return yield* new OAuthError({ reason: 'scope' })
      }
      if (!result.refreshToken) {
        return yield* new OAuthError({ reason: 'no_refresh_token' })
      }
      const cipher = yield* TokenCipher
      yield* store.connectMailbox({
        userId: user.id,
        provider: 'gmail',
        address: result.identity.email,
        refreshTokenEnc: yield* cipher.encrypt(result.refreshToken, user.id),
      })
      return '/onboarding'
    }),
    Layer.mergeAll(AppLayer, MailLayer),
  )
  if (Exit.isSuccess(exit)) {
    return redirect(exit.value)
  }
  const error = failureOf(exit)
  return redirect(errorPage(intent, error?._tag === 'OAuthError' && error.reason === 'scope' ? 'scope' : 'failed'))
}

/**
 * Local development without a Google OAuth client: signs you in as a fixed
 * dev user. Only exists in `vite dev` builds (`import.meta.env.DEV` is
 * compiled to `false` in production, and this branch is dropped).
 */
export async function devSignIn() {
  if (!import.meta.env.DEV) {
    return new Response('Not found', { status: 404 })
  }
  const exit = await runExit(
    Effect.gen(function* () {
      const existing = yield* currentUser
      if (existing) {
        return
      }
      const store = yield* Store
      const user = yield* store.upsertUser({
        subject: null,
        email: 'dev@localhost',
        name: 'Local developer',
        avatarUrl: null,
      })
      yield* startSession(user.id)
    }),
    AppLayer,
  )
  return redirect(Exit.isSuccess(exit) ? '/' : '/signin?error=failed')
}
