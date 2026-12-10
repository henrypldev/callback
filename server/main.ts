/* oxlint-disable no-console -- the process entry point; its lines are the container's startup log. */

// Production entry: `bun server/main.ts` after `vite build`. Docker runs this.
//
// 1. Applies database migrations (idempotent: already-applied ones are
//    skipped), so upgrading is just pulling and restarting.
// 2. Serves dist/client (JS, CSS, fonts) as static files.
// 3. Hands every other request to the TanStack Start handler, whose module
//    also starts the background mailbox sync when it loads.

import { join, normalize } from 'node:path'

import { drizzle } from 'drizzle-orm/node-postgres'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import { Pool } from 'pg'

const root = join(import.meta.dir, '..')
const clientDir = join(root, 'dist/client')

async function migrateDatabase() {
  const url = process.env.DATABASE_URL
  if (!url) {
    throw new Error('DATABASE_URL is not set. See .env.example.')
  }
  const pool = new Pool({ connectionString: url, max: 1 })
  try {
    await migrate(drizzle(pool), { migrationsFolder: join(root, 'migrations/postgres') })
  } finally {
    await pool.end()
  }
}

/** A file under dist/client for this path, or null. Never escapes the folder. */
async function staticFile(pathname: string) {
  const path = normalize(join(clientDir, decodeURIComponent(pathname)))
  if (!path.startsWith(`${clientDir}/`)) {
    return null
  }
  const file = Bun.file(path)
  return (await file.exists()) ? file : null
}

await migrateDatabase()
console.log('Database is up to date.')

// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the build output has no types; its shape is TanStack Start's server entry.
const { default: app } = (await import(join(root, 'dist/server/server.js'))) as {
  default: { fetch(request: Request): Response | Promise<Response> }
}

const port = Number(process.env.PORT ?? 3000)
const server = Bun.serve({
  port,
  hostname: process.env.HOST ?? '0.0.0.0',
  async fetch(request) {
    const { pathname } = new URL(request.url)
    if (pathname === '/healthz') {
      return new Response('ok')
    }
    if (request.method === 'GET' && pathname !== '/') {
      const file = await staticFile(pathname)
      if (file) {
        // Vite fingerprints everything under /assets, so it can be cached forever.
        const cache = pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'public, max-age=3600'
        return new Response(file, { headers: { 'cache-control': cache } })
      }
    }
    return app.fetch(request)
  },
})
console.log(`Listening on port ${server.port}.`)

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    console.log(`${signal}: shutting down.`)
    void server.stop().then(() => process.exit(0))
  })
}
