import { Effect, Layer } from 'effect'

import { databasePath } from '../config'
import { SqliteStoreLayer } from './sqlite'

export * from './Store'

/**
 * The storage adapter. Another database adds an adapter (see ./Store.ts
 * and ./contract.ts) and a choice here, e.g. on a DATABASE_URL scheme.
 */
export const StoreLive = Layer.unwrap(Effect.sync(() => SqliteStoreLayer(databasePath())))
