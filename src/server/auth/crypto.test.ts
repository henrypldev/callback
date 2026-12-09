import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import { makeTokenCipher } from './crypto'

const key = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))

describe('TokenCipher', () => {
  it('round-trips, never repeats ciphertext, and only opens for the row it was sealed for', async () => {
    const result = await Effect.runPromise(
      Effect.gen(function* () {
        const cipher = yield* makeTokenCipher(key)
        const a = yield* cipher.encrypt('1//refresh-token', 'user-1')
        const b = yield* cipher.encrypt('1//refresh-token', 'user-1')
        return {
          a,
          b,
          opened: yield* cipher.decrypt(a, 'user-1'),
          wrongRow: yield* Effect.result(cipher.decrypt(a, 'user-2')),
        }
      }),
    )
    expect(result.a).toMatch(/^v1\./)
    expect(result.a).not.toBe(result.b)
    expect(result.opened).toBe('1//refresh-token')
    expect(result.wrongRow._tag).toBe('Failure')
  })

  it('rejects a key of the wrong size', async () => {
    await expect(Effect.runPromise(makeTokenCipher(btoa('short')))).rejects.toMatchObject({ _tag: 'TokenCryptoError' })
  })
})
