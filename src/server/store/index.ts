import { Effect, Layer } from 'effect'

import { databaseUrl } from '../config'
import { DatabaseNotConfigured } from '../errors'
import { PostgresStoreLayer } from './postgres'

export * from './Store'

/**
 * Chooses the storage adapter from configuration. `Layer.unwrap` lets us
 * decide *which* layer to build at runtime. Today: DATABASE_URL → Postgres.
 * Another database adds an adapter (see ./Store.ts and ./contract.ts) and a
 * branch here, e.g. on a `postgres://` vs `sqlite://` URL scheme.
 */
export const StoreLive = Layer.unwrap(
  Effect.gen(function* () {
    const url = databaseUrl()
    if (!url) {
      return yield* new DatabaseNotConfigured()
    }
    return PostgresStoreLayer(url)
  }),
)
