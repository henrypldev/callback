import { Context, Effect, Schema } from 'effect'

import { MailAuthError, MailError, OAuthError } from '../errors'
import { base64url, fromBase64url } from './crypto'

// Google OAuth 2.0, authorization-code flow with PKCE, written against
// Google's endpoints with fetch (no SDK: the googleapis package doesn't run
// on Workers, and we only need four calls).
//
// Two flows share one client:
//   signin → scopes "openid email profile". Proves who you are.
//   gmail  → adds gmail.readonly with access_type=offline, so Google returns
//            a refresh token the cron can use while you're away.
// Splitting them means the sign-in consent screen is the harmless one, and
// the inbox permission is asked for in onboarding, where we explain why.

export const GMAIL_SCOPE = 'https://www.googleapis.com/auth/gmail.readonly'
export type OAuthIntent = 'signin' | 'gmail'

const SCOPES: Record<OAuthIntent, string> = {
  signin: 'openid email profile',
  gmail: `openid email ${GMAIL_SCOPE}`,
}

const TokenResponse = Schema.Struct({
  access_token: Schema.String,
  expires_in: Schema.Number,
  refresh_token: Schema.optional(Schema.String),
  scope: Schema.optional(Schema.String),
  id_token: Schema.optional(Schema.String),
})

const IdTokenClaims = Schema.Struct({
  iss: Schema.String,
  aud: Schema.String,
  sub: Schema.String,
  email: Schema.String,
  email_verified: Schema.optional(Schema.Boolean),
  name: Schema.optional(Schema.String),
  picture: Schema.optional(Schema.String),
})

export interface GoogleIdentity {
  sub: string
  email: string
  name: string | null
  picture: string | null
}

export interface CodeExchange {
  identity: GoogleIdentity
  refreshToken: string | null
  grantedScopes: ReadonlyArray<string>
}

export class GoogleOAuth extends Context.Service<
  GoogleOAuth,
  {
    authorizationUrl(opts: {
      intent: OAuthIntent
      redirectUri: string
      state: string
      codeVerifier: string
      loginHint?: string | undefined
    }): Effect.Effect<string>
    exchangeCode(opts: {
      code: string
      codeVerifier: string
      redirectUri: string
    }): Effect.Effect<CodeExchange, OAuthError>
    /** A fresh 1-hour access token. Fails with MailAuthError when the grant is dead. */
    accessToken(refreshToken: string): Effect.Effect<string, MailAuthError | MailError>
    /** Best effort: tells Google to drop the grant, so the app disappears from the person's Google account. */
    revoke(token: string): Effect.Effect<void>
  }
>()('job-tracker/server/auth/GoogleOAuth') {}

/** PKCE: we send sha256(verifier) up front and the verifier with the code, so a stolen code alone is useless. */
export async function codeChallenge(verifier: string) {
  return base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))))
}

export const makeGoogleOAuth = (config: { clientId: string; clientSecret: string; fetch?: typeof fetch }) => {
  const http = config.fetch ?? fetch
  const postForm = (url: string, body: Record<string, string>) =>
    http(url, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(body),
    })

  return GoogleOAuth.of({
    authorizationUrl: (opts) =>
      Effect.promise(async () => {
        const url = new URL('https://accounts.google.com/o/oauth2/v2/auth')
        const q = url.searchParams
        q.set('client_id', config.clientId)
        q.set('redirect_uri', opts.redirectUri)
        q.set('response_type', 'code')
        q.set('scope', SCOPES[opts.intent])
        q.set('state', opts.state)
        q.set('code_challenge', await codeChallenge(opts.codeVerifier))
        q.set('code_challenge_method', 'S256')
        q.set('include_granted_scopes', 'true')
        if (opts.loginHint) {
          q.set('login_hint', opts.loginHint)
        }
        if (opts.intent === 'gmail') {
          // Offline + consent makes Google return a refresh token every time,
          // not just on the very first grant.
          q.set('access_type', 'offline')
          q.set('prompt', 'consent')
        } else {
          q.set('prompt', 'select_account')
        }
        return url.toString()
      }),

    exchangeCode: Effect.fn('GoogleOAuth.exchangeCode')(function* (opts) {
      const res = yield* Effect.tryPromise({
        try: async () => {
          const r = await postForm('https://oauth2.googleapis.com/token', {
            grant_type: 'authorization_code',
            code: opts.code,
            code_verifier: opts.codeVerifier,
            redirect_uri: opts.redirectUri,
            client_id: config.clientId,
            client_secret: config.clientSecret,
          })
          if (!r.ok) {
            throw new Error(`token endpoint ${r.status}: ${await r.text()}`)
          }
          return r.json<unknown>()
        },
        catch: (cause) => new OAuthError({ reason: String(cause) }),
      })
      const tokens = yield* Schema.decodeUnknownEffect(TokenResponse)(res).pipe(
        Effect.mapError(() => new OAuthError({ reason: 'unexpected token response' })),
      )
      if (!tokens.id_token) {
        return yield* new OAuthError({ reason: 'no id_token (is the openid scope set?)' })
      }
      // The id_token came straight from Google's token endpoint over TLS, in
      // reply to our client secret, so we can read it without checking the
      // JWT signature (Google's docs allow exactly this case). We still check
      // it was issued to us.
      const payload = tokens.id_token.split('.')[1] ?? ''
      const claims = yield* Effect.try({
        try: () => JSON.parse(new TextDecoder().decode(fromBase64url(payload))) as unknown,
        catch: () => new OAuthError({ reason: 'malformed id_token' }),
      }).pipe(
        Effect.flatMap(Schema.decodeUnknownEffect(IdTokenClaims)),
        Effect.mapError(() => new OAuthError({ reason: 'malformed id_token' })),
      )
      if (claims.aud !== config.clientId || !claims.iss.endsWith('accounts.google.com')) {
        return yield* new OAuthError({ reason: 'id_token was not issued for this app' })
      }
      if (claims.email_verified === false) {
        return yield* new OAuthError({ reason: 'Google account email is not verified' })
      }
      return {
        identity: { sub: claims.sub, email: claims.email, name: claims.name ?? null, picture: claims.picture ?? null },
        refreshToken: tokens.refresh_token ?? null,
        grantedScopes: (tokens.scope ?? '').split(' ').filter(Boolean),
      }
    }),

    accessToken: Effect.fn('GoogleOAuth.accessToken')(function* (refreshToken) {
      const res = yield* Effect.tryPromise({
        try: () =>
          postForm('https://oauth2.googleapis.com/token', {
            grant_type: 'refresh_token',
            refresh_token: refreshToken,
            client_id: config.clientId,
            client_secret: config.clientSecret,
          }),
        catch: (cause) => new MailError({ operation: 'refresh token', cause }),
      })
      const body = yield* Effect.tryPromise({
        try: () => res.json<unknown>(),
        catch: (cause) => new MailError({ operation: 'refresh token', cause }),
      })
      // invalid_grant = revoked, expired (7 days for apps in "Testing"), or password changed.
      if (res.status === 400 || res.status === 401) {
        return yield* new MailAuthError({ cause: body })
      }
      const tokens = yield* Schema.decodeUnknownEffect(TokenResponse)(body).pipe(
        Effect.mapError((cause) => new MailError({ operation: 'refresh token', cause })),
      )
      return tokens.access_token
    }),

    revoke: (token) =>
      Effect.tryPromise(() => postForm('https://oauth2.googleapis.com/revoke', { token })).pipe(Effect.ignore),
  })
}
