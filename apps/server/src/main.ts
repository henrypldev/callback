/* oxlint-disable no-console -- the process entry point; its lines are the container's startup log. */

// Entry on a checkout and in Docker: `bun apps/server/src/main.ts`
// (`bun run start`) after `bun run build`. The installed app is the
// compiled server instead (bin.ts).
//
// Applies database migrations first (idempotent: already-applied ones are
// skipped), so upgrading is just pulling and restarting.

import { join } from 'node:path'

import { migrateDatabase } from './migrate'
import { serve } from './serve'
import type { WebHandler } from './serve'

const webDist = join(import.meta.dir, '../../web/dist')

await migrateDatabase()
console.log('Database is up to date.')

// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the build output has no types; its shape is TanStack Start's server entry.
const { default: app } = (await import(join(webDist, 'server/server.js'))) as { default: WebHandler }
serve(app, join(webDist, 'client'))
