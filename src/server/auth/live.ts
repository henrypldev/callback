import { env } from 'cloudflare:workers'
import { Effect, Layer } from 'effect'

import { NotConfigured } from '../errors'
import { TokenCipher, makeTokenCipher } from './crypto'
import { GoogleOAuth, makeGoogleOAuth } from './google'

// The real Google and token-cipher layers, built from Worker secrets. Kept
// apart from ./crypto.ts and ./google.ts so those stay importable in tests
// (which run in Node, where `cloudflare:workers` doesn't exist).

export const googleConfigured = () => !!(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET)

export const GoogleOAuthLive = Layer.effect(
  GoogleOAuth,
  Effect.gen(function* () {
    if (!env.GOOGLE_CLIENT_ID) {
      return yield* new NotConfigured({ name: 'GOOGLE_CLIENT_ID' })
    }
    if (!env.GOOGLE_CLIENT_SECRET) {
      return yield* new NotConfigured({ name: 'GOOGLE_CLIENT_SECRET' })
    }
    return makeGoogleOAuth({ clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET })
  }),
)

export const TokenCipherLive = Layer.effect(
  TokenCipher,
  Effect.gen(function* () {
    const key = env.TOKEN_ENCRYPTION_KEY
    if (!key) {
      return yield* new NotConfigured({ name: 'TOKEN_ENCRYPTION_KEY' })
    }
    return yield* makeTokenCipher(key)
  }),
)
