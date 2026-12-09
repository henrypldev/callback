import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import { base64url } from './crypto'
import { GMAIL_SCOPE, makeGoogleOAuth } from './google'

const json = (status: number, body: unknown) =>
  Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }))

const idToken = (claims: Record<string, string>) =>
  `x.${base64url(new TextEncoder().encode(JSON.stringify(claims)))}.sig`

const google = (reply: () => Promise<Response>) =>
  makeGoogleOAuth({ clientId: 'client-1', clientSecret: 'secret', fetch: reply })

const claims = { iss: 'https://accounts.google.com', aud: 'client-1', sub: '42', email: 'me@gmail.com' }

describe('GoogleOAuth', () => {
  it('builds a PKCE consent URL that asks for offline Gmail access', async () => {
    const url = new URL(
      await Effect.runPromise(
        google(() => json(200, {})).authorizationUrl({
          intent: 'gmail',
          redirectUri: 'https://app/cb',
          state: 's',
          codeVerifier: 'v',
          loginHint: 'me@gmail.com',
        }),
      ),
    )
    expect(url.searchParams.get('scope')).toContain(GMAIL_SCOPE)
    expect(url.searchParams.get('access_type')).toBe('offline')
    expect(url.searchParams.get('code_challenge_method')).toBe('S256')
    expect(url.searchParams.get('code_challenge')).not.toBe('v')
  })

  it('reads identity, refresh token and granted scopes from the code exchange', async () => {
    const result = await Effect.runPromise(
      google(() =>
        json(200, {
          access_token: 'a',
          expires_in: 3600,
          refresh_token: 'r',
          scope: `openid ${GMAIL_SCOPE}`,
          id_token: idToken(claims),
        }),
      ).exchangeCode({ code: 'c', codeVerifier: 'v', redirectUri: 'https://app/cb' }),
    )
    expect(result).toEqual({
      identity: { sub: '42', email: 'me@gmail.com', name: null, picture: null },
      refreshToken: 'r',
      grantedScopes: ['openid', GMAIL_SCOPE],
    })
  })

  it('rejects an id_token issued to another app', async () => {
    const exchange = google(() =>
      json(200, { access_token: 'a', expires_in: 1, id_token: idToken({ ...claims, aud: 'someone-else' }) }),
    ).exchangeCode({ code: 'c', codeVerifier: 'v', redirectUri: 'x' })
    await expect(Effect.runPromise(exchange)).rejects.toMatchObject({ _tag: 'OAuthError' })
  })

  it('turns invalid_grant into MailAuthError so the mailbox asks to reconnect', async () => {
    const refresh = google(() => json(400, { error: 'invalid_grant' })).accessToken('r')
    await expect(Effect.runPromise(refresh)).rejects.toMatchObject({ _tag: 'MailAuthError' })
    const flaky = google(() => json(503, { error: 'backend' })).accessToken('r')
    await expect(Effect.runPromise(flaky)).rejects.toMatchObject({ _tag: 'MailError' })
  })
})
