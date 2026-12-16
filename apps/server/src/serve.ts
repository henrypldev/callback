/* oxlint-disable no-console -- the process's startup log. */

// Serves the app on PORT: the web build's static files from `clientDir`
// (JS, CSS, fonts), and every other request through the TanStack Start
// handler, whose module also starts the background mailbox sync when it
// loads. Shared by main.ts (Bun on a checkout, Docker) and bin.ts (the
// compiled server).

import { join, normalize } from 'node:path'

/** TanStack Start's server entry: apps/web/dist/server/server.js. */
export interface WebHandler {
  fetch(request: Request): Response | Promise<Response>
}

/** A file under `clientDir` for this path, or null. Never escapes the folder. */
async function staticFile(clientDir: string, pathname: string) {
  const path = normalize(join(clientDir, decodeURIComponent(pathname)))
  if (!path.startsWith(`${clientDir}/`)) {
    return null
  }
  const file = Bun.file(path)
  return (await file.exists()) ? file : null
}

/**
 * The change feed sends nothing until something changes, so a client's request stays unanswered
 * (no status, no headers) and it can't tell "connected" from "still trying". A comment line at
 * the start sends the head at once; clients ignore it.
 */
function openedAtOnce(response: Response) {
  if (!response.ok || !response.body || !response.headers.get('content-type')?.startsWith('text/event-stream')) {
    return response
  }
  const opening = new TransformStream<Uint8Array, Uint8Array>({
    start: (controller) => controller.enqueue(new TextEncoder().encode(': connected\n\n')),
  })
  return new Response(response.body.pipeThrough(opening), response)
}

export function serve(app: WebHandler, clientDir: string) {
  const server = Bun.serve({
    port: Number(process.env.PORT ?? 3000),
    hostname: process.env.HOST ?? '0.0.0.0',
    async fetch(request) {
      const { pathname } = new URL(request.url)
      if (pathname === '/healthz') {
        return new Response('ok')
      }
      // Bun closes a request after 10 idle seconds; the change feed is quiet until something changes.
      if (pathname === '/api/v1/events') {
        server.timeout(request, 0)
      }
      if (request.method === 'GET' && pathname !== '/') {
        const file = await staticFile(clientDir, pathname)
        if (file) {
          // Vite fingerprints everything under /assets, so it can be cached forever.
          const cache = pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'public, max-age=3600'
          return new Response(file, { headers: { 'cache-control': cache } })
        }
      }
      const response = await app.fetch(request)
      return pathname === '/api/v1/events' ? openedAtOnce(response) : response
    },
  })
  console.log(`Listening on port ${server.port}.`)
  return server

  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.on(signal, () => {
      console.log(`${signal}: shutting down.`)
      void server.stop(true).then(() => process.exit(0))
    })
  }
}
