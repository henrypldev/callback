import { createToken } from '@job-tracker/server/operations'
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

export const createAgentToken = createServerFn({ method: 'POST' })
  .validator(Schema.toStandardSchemaV1(Schema.Struct({ name: Schema.Trim.check(Schema.isNonEmpty()) })))
  .handler(({ data }) =>
    runServer(
      Effect.gen(function* () {
        const user = yield* requireUser
        return yield* createToken(user.id, { name: data.name, access: 'agent' })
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
