import { env } from 'cloudflare:workers'
import { Effect, Layer } from 'effect'

import { DatabaseNotConfigured } from '../errors'
import { PostgresStoreLayer } from './postgres'

export * from './Store'

/**
 * Chooses the storage adapter from configuration. `Layer.unwrap` lets us
 * decide *which* layer to build at runtime.
 *
 *   1. `HYPERDRIVE` binding  → Postgres via Cloudflare Hyperdrive (recommended on Workers)
 *   2. `DATABASE_URL` secret → Postgres, direct connection
 *
 * A new adapter adds a branch here (e.g. on `env.DB_DRIVER`).
 */
export const StoreLive = Layer.unwrap(
  Effect.gen(function* () {
    const url = env.HYPERDRIVE?.connectionString ?? env.DATABASE_URL
    if (!url) {
      return yield* new DatabaseNotConfigured()
    }
    return PostgresStoreLayer(url)
  }),
)
