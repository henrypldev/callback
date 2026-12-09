import { Context, Effect } from 'effect'

import { TokenCryptoError } from '../errors'

// Small WebCrypto helpers. WebCrypto (`crypto.subtle`) is built into
// Workers, browsers, Node and Bun, so there's no crypto dependency.

const enc = new TextEncoder()
const dec = new TextDecoder()

export function base64url(bytes: Uint8Array): string {
  let s = ''
  for (const b of bytes) {
    s += String.fromCharCode(b)
  }
  return btoa(s).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
}

export function fromBase64url(s: string): Uint8Array<ArrayBuffer> {
  const bin = atob(s.replaceAll('-', '+').replaceAll('_', '/'))
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i)
  }
  return out
}

/** Unguessable token for cookies and OAuth state: 32 random bytes (256 bits). */
export function randomToken(): string {
  return base64url(crypto.getRandomValues(new Uint8Array(32)))
}

export async function sha256(text: string): Promise<string> {
  return base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(text))))
}

/**
 * Encrypts OAuth refresh tokens before they touch the database.
 *
 * Why: a Gmail refresh token is a long-lived key to someone's inbox. If the
 * database, a backup or a log export leaks, plaintext tokens would be
 * immediately usable. With this, an attacker also needs the Worker secret
 * `TOKEN_ENCRYPTION_KEY`, which never sits next to the data.
 *
 * How: AES-256-GCM, an authenticated cipher. Each value gets a fresh random
 * 96-bit IV (never reuse an IV with the same key under GCM). The user id is
 * bound in as "additional authenticated data": the ciphertext only decrypts
 * for the row it was written for, so swapping tokens between rows fails.
 *
 * Stored as `v1.<iv>.<ciphertext>`. The version prefix leaves room for key
 * rotation: a v2 could name a second key and old rows decrypt with v1 until
 * they're rewritten.
 */
export class TokenCipher extends Context.Service<
  TokenCipher,
  {
    encrypt(plaintext: string, boundTo: string): Effect.Effect<string, TokenCryptoError>
    decrypt(sealed: string, boundTo: string): Effect.Effect<string, TokenCryptoError>
  }
>()('job-tracker/server/auth/TokenCipher') {}

export const makeTokenCipher = Effect.fn('makeTokenCipher')(function* (keyBase64: string) {
  const key = yield* Effect.tryPromise({
    try: async () => {
      const raw = Uint8Array.from(atob(keyBase64.trim()), (c) => c.charCodeAt(0))
      if (raw.length !== 32) {
        throw new Error(`TOKEN_ENCRYPTION_KEY must be 32 bytes (got ${raw.length})`)
      }
      return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt'])
    },
    catch: (cause) => new TokenCryptoError({ cause }),
  })
  return TokenCipher.of({
    encrypt: (plaintext, boundTo) =>
      Effect.tryPromise({
        try: async () => {
          const iv = crypto.getRandomValues(new Uint8Array(12))
          const ct = await crypto.subtle.encrypt(
            { name: 'AES-GCM', iv, additionalData: enc.encode(boundTo) },
            key,
            enc.encode(plaintext),
          )
          return `v1.${base64url(iv)}.${base64url(new Uint8Array(ct))}`
        },
        catch: (cause) => new TokenCryptoError({ cause }),
      }),
    decrypt: (sealed, boundTo) =>
      Effect.tryPromise({
        try: async () => {
          const [version, iv, ct] = sealed.split('.')
          if (version !== 'v1' || !iv || !ct) {
            throw new Error('Unknown token format')
          }
          const pt = await crypto.subtle.decrypt(
            { name: 'AES-GCM', iv: fromBase64url(iv), additionalData: enc.encode(boundTo) },
            key,
            fromBase64url(ct),
          )
          return dec.decode(pt)
        },
        catch: (cause) => new TokenCryptoError({ cause }),
      }),
  })
})
