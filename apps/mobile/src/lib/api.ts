import { Api } from '@job-tracker/contracts/api'
import { Cause, Effect, Exit, Option, Predicate } from 'effect'
import { FetchHttpClient, HttpClient, HttpClientRequest } from 'effect/http'
import { HttpApiClient } from 'effect/http-api'

// The phone app is a client of the server's HTTP API, described once in
// packages/contracts/src/api.ts. The typed client here is the same one the
// web app builds (apps/web/src/lib/api.ts): every request, response and
// error type comes from the contract. The only differences are where the
// call goes (the server URL you connected to) and how it signs in (the
// device token, as a bearer header).

export type Client = HttpApiClient.ForApi<typeof Api>

export interface Connection {
  /** Origin of the tracker, like https://your-mac.your-tailnet.ts.net. */
  serverUrl: string
  /** A full-access device token (`cbk_…`). */
  token: string
}

/** The contract's errors have messages written for people; anything else doesn't. */
const USER_FACING = new Set([
  'ApplicationNotFound',
  'InterviewNotFound',
  'QuestionNotFound',
  'ActivityNotFound',
  'CannotUndo',
  'AgentUnavailable',
  'NotSignedIn',
  'WrongPassword',
  'Forbidden',
])

export class ApiError extends Error {
  constructor(
    readonly tag: string | null,
    message: string,
  ) {
    super(message)
  }
}

export const isSignedOut = (error: unknown) => error instanceof ApiError && error.tag === 'NotSignedIn'

/** A user-facing message for anything thrown by `api` (ApiError messages are safe to show). */
export function errorMessage(error: unknown): string {
  return Predicate.hasProperty(error, 'message') && typeof error.message === 'string'
    ? error.message
    : 'Something went wrong'
}

function toApiError(cause: Cause.Cause<unknown>): ApiError {
  const error = Cause.findErrorOption(cause)
  if (Option.isSome(error) && Predicate.hasProperty(error.value, '_tag') && typeof error.value._tag === 'string') {
    const tag = error.value._tag
    if (USER_FACING.has(tag) && Predicate.hasProperty(error.value, 'message')) {
      return new ApiError(tag, String(error.value.message))
    }
    if (tag === 'HttpClientError') {
      return new ApiError(tag, 'Couldn’t reach the server. Check the address and your connection.')
    }
    return new ApiError(tag, 'Something went wrong')
  }
  return new ApiError(null, 'Something went wrong')
}

export type CallApi = <A, E>(call: (client: Client) => Effect.Effect<A, E>) => Promise<A>

/** Turns `https://host/`, `host:3000` or a pasted `/api/v1` URL into the origin, or null if it isn't one. */
export function normalizeServerUrl(input: string): string | null {
  const trimmed = input.trim().replace(/\/+$/, '')
  if (!trimmed) {
    return null
  }
  const local = /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|[^./]+(:\d+)?$)/.test(trimmed)
  const withScheme = /^[a-z][a-z\d+.-]*:\/\//i.test(trimmed) ? trimmed : `${local ? 'http' : 'https'}://${trimmed}`
  try {
    const url = new URL(withScheme)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      return null
    }
    return url.origin
  } catch {
    return null
  }
}

/** The typed client for one connection. Calls reject with an ApiError whose message is safe to show. */
export function createApi({ serverUrl, token }: Connection): CallApi {
  const withToken = HttpClient.mapRequest(HttpClientRequest.bearerToken(token))
  return async (call) => {
    const exit = await Effect.runPromiseExit(
      Effect.flatMap(HttpApiClient.make(Api, { baseUrl: serverUrl, transformClient: withToken }), call).pipe(
        Effect.provide(FetchHttpClient.layer),
        // Effect adds a `traceparent` header, which the server's CORS rules don't allow. Browsers (the web preview) would refuse the call.
        Effect.provideService(HttpClient.TracerPropagationEnabled, false),
      ),
    )
    if (Exit.isSuccess(exit)) {
      return exit.value
    }
    throw toApiError(exit.cause)
  }
}
