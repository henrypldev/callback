import { Api } from '@job-tracker/contracts/api'
import { Layer } from 'effect'
import { HttpRouter, HttpServer } from 'effect/http'
import { HttpApiBuilder } from 'effect/http-api'

import { AppLayer, appRuntime } from '../runtime'
import { AuthLive } from './auth'
import { HandlersLive } from './handlers'

// The HTTP API (contract: packages/contracts/src/api.ts) as a fetch-style
// handler, so any server can mount it: the web app's entry routes /api/*
// here, next to /mcp.
//
// The API shares the app's runtime instead of building its own services.
// Passing the runtime's memo map means `AppLayer` is built once per process
// and reused here, so there is one database connection, one write lock and
// one change feed, whoever handles the request.

export const API_PREFIX = '/api/'

export const ApiRoutes = HttpApiBuilder.layer(Api, { openapiPath: '/api/openapi.json' }).pipe(
  Layer.provide(HandlersLive),
  Layer.provide(AuthLive),
  // Handlers ask for the app's services per request; the middleware at build time.
  HttpRouter.provideRequest(AppLayer),
  Layer.provide(AppLayer),
)

const key = Symbol.for('job-tracker/api-handler')
type Global = typeof globalThis & { [key]?: { handler: (request: Request) => Promise<Response> } }

/** Built on first use and kept on globalThis, like the runtime, so Vite's module reloads don't rebuild it. */
const web = () =>
  ((globalThis as Global)[key] ??= HttpRouter.toWebHandler(ApiRoutes.pipe(Layer.provide(HttpServer.layerServices)), {
    memoMap: appRuntime().memoMap,
    disableLogger: true,
  }))

export const handleApi = (request: Request): Promise<Response> => web().handler(request)
