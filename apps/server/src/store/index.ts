import { Effect, Layer } from 'effect'

import { withAgentTriggers } from '../agent/triggers'
import { withChanges } from '../changes'
import { databasePath } from '../config'
import { SqliteStoreLayer } from './sqlite'

export * from './Store'

/**
 * The storage adapter, announcing its writes on `Changes` (../changes.ts)
 * and starting the built-in agent's automatic jobs (../agent/triggers.ts). Another database adds an adapter (see ./Store.ts
 * and ./contract.ts) and a choice here, e.g. on a DATABASE_URL scheme.
 */
export const StoreLive = withChanges(
  Layer.unwrap(Effect.sync(() => SqliteStoreLayer(databasePath()))),
  withAgentTriggers,
)
