import { randomToken, sha256 } from '@job-tracker/server/auth/crypto'
import { TOKEN_PREFIX } from '@job-tracker/server/mcp/token'
import { runServer } from '@job-tracker/server/runtime'
import { Store } from '@job-tracker/server/store/index'
import { createServerFn } from '@tanstack/react-start'
import { Effect, Schema } from 'effect'

import { requireUser } from './auth/session'

// Server functions for Settings → Agents: create, list and revoke the
// bearer tokens AI agents use to reach /mcp. Same pattern as
// ./applications.ts.

export const listAgentTokens = createServerFn({ method: 'GET' }).handler(() =>
  runServer(
    Effect.gen(function* () {
      const store = yield* Store
      const user = yield* requireUser
      return yield* store.listAgentTokens(user.id)
    }),
  ),
)

/**
 * Makes a token and returns it. This is the only time the token exists in
 * plain text: we keep its hash, so if it's lost you make a new one.
 */
export const createAgentToken = createServerFn({ method: 'POST' })
  .validator(Schema.toStandardSchemaV1(Schema.Struct({ name: Schema.Trim.check(Schema.isNonEmpty()) })))
  .handler(({ data }) =>
    runServer(
      Effect.gen(function* () {
        const store = yield* Store
        const user = yield* requireUser
        const token = `${TOKEN_PREFIX}${randomToken()}`
        const created = yield* store.createAgentToken({
          userId: user.id,
          name: data.name.slice(0, 80),
          hint: token.slice(-4),
          tokenHash: yield* Effect.promise(() => sha256(token)),
        })
        return { ...created, token }
      }),
    ),
  )

export const revokeAgentToken = createServerFn({ method: 'POST' })
  .validator(Schema.toStandardSchemaV1(Schema.Struct({ id: Schema.String.check(Schema.isUUID()) })))
  .handler(({ data }) =>
    runServer(
      Effect.gen(function* () {
        const store = yield* Store
        const user = yield* requireUser
        yield* store.deleteAgentToken(user.id, data.id)
        return { ok: true }
      }),
    ),
  )
