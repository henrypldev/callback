import { Api } from '@job-tracker/contracts/api'
import { createIsomorphicFn } from '@tanstack/react-start'
import { Cause, Effect, Exit, Layer, Option, Predicate } from 'effect'
import { FetchHttpClient, HttpClient, HttpClientResponse } from 'effect/http'
import type { HttpClientRequest } from 'effect/http'
import { HttpApiClient } from 'effect/http-api'

// The web app is a client of the server's HTTP API (packages/contracts/src/
// api.ts), like the phone app or an agent. `api(c => c.applications.get(…))`
// calls one endpoint with the typed client and returns a promise.
//
// Where the call goes depends on where the code runs:
// - In the browser: fetch to /api/v1 on this site, with the session cookie.
// - During server rendering (the first page load runs route loaders on the
//   server): straight into the API's handler in this process, carrying the
//   page request's cookie, so there's no network hop. It's marked same-site
//   because it is: the server is rendering the page the browser asked for,
//   and loaders only read.

type Client = HttpApiClient.ForApi<typeof Api>

/** The contract's errors have messages written for people; anything else (a 500, a network error) doesn't. */
const USER_FACING = new Set([
  'ApplicationNotFound',
  'InterviewNotFound',
  'NotSignedIn',
  'WrongPassword',
  'Forbidden',
  'QuestionNotFound',
  'ActivityNotFound',
  'CannotUndo',
  'AgentUnavailable',
  'MailLoginFailed',
])

export class ApiError extends Error {
  constructor(
    readonly tag: string | null,
    message: string,
  ) {
    super(message)
  }
}

function toApiError(cause: Cause.Cause<unknown>): ApiError {
  const error = Cause.findErrorOption(cause)
  if (Option.isSome(error) && Predicate.hasProperty(error.value, '_tag') && typeof error.value._tag === 'string') {
    const tag = error.value._tag
    if (USER_FACING.has(tag) && Predicate.hasProperty(error.value, 'message')) {
      return new ApiError(tag, String(error.value.message))
    }
    return new ApiError(tag, 'Something went wrong')
  }
  return new ApiError(null, 'Something went wrong')
}

const browserHttp = FetchHttpClient.layer

/** In-process HTTP for server rendering. Imported lazily so the browser bundle never sees the server. */
const serverHttp = createIsomorphicFn().server(async () => {
  const [{ handleApi }, { getRequestHeader }] = await Promise.all([
    import('@job-tracker/server/api/handler'),
    import('@tanstack/react-start/server'),
  ])
  const cookie = getRequestHeader('cookie')
  return Layer.succeed(
    HttpClient.HttpClient,
    HttpClient.make((request: HttpClientRequest.HttpClientRequest) =>
      Effect.promise(async () => {
        const headers = new Headers(request.headers)
        headers.set('sec-fetch-site', 'same-origin')
        if (cookie) {
          headers.set('cookie', cookie)
        }
        const body = request.body._tag === 'Uint8Array' ? new Uint8Array(request.body.body) : undefined
        const response = await handleApi(new Request(request.url, { method: request.method, headers, body }))
        return HttpClientResponse.fromWeb(request, response)
      }),
    ),
  )
})

const baseUrl = () => (typeof window === 'undefined' ? 'http://localhost' : window.location.origin)

/** Calls the API. Rejects with an ApiError whose message is safe to show. */
export async function api<A, E>(call: (client: Client) => Effect.Effect<A, E>): Promise<A> {
  const http = (await serverHttp()) ?? browserHttp
  const exit = await Effect.runPromiseExit(
    Effect.flatMap(HttpApiClient.make(Api, { baseUrl: baseUrl() }), call).pipe(Effect.provide(http)),
  )
  if (Exit.isSuccess(exit)) {
    return exit.value
  }
  throw toApiError(exit.cause)
}

/** True when the call failed because nobody is signed in. */
export const isSignedOut = (error: unknown) => error instanceof ApiError && error.tag === 'NotSignedIn'
