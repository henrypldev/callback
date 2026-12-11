import { Api } from '@job-tracker/contracts/api'
import { Preferences } from '@job-tracker/contracts/models'
import { Effect, Layer, Schema } from 'effect'
import { HttpClient, HttpClientResponse } from 'effect/http'
import { HttpApiClient } from 'effect/http-api'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import { createToken } from '../operations'
import { appRuntime } from '../runtime'
import { Store } from '../store'
import { testDatabase } from '../store/sqlite/testing'

// The HTTP API end to end: real Requests into the same handler the server
// mounts at /api/, on the app's runtime and a fresh database. Requests are
// written the way any client would (JSON, ISO dates, headers), so these
// tests pin down the wire format a phone app or an agent relies on.

const BASE = 'http://tracker.test/api/v1'

type Init = Omit<RequestInit, 'headers'> & { headers?: Record<string, string> }

const WithId = Schema.Struct({ id: Schema.String })
const idOf = async (response: Response) => Schema.decodeUnknownSync(WithId)(await response.json()).id

const run = <A, E>(program: Effect.Effect<A, E, Store>) => appRuntime().runPromise(program)

const application = {
  company: 'Acme Robotics',
  role: 'Staff Engineer',
  status: 'applied',
  location: null,
  jobUrl: null,
  companyDomain: null,
  notes: null,
  salary: null,
  appliedAt: '2026-12-01T12:00:00.000Z',
}

const you = { actor: { kind: 'you' as const, via: null } }

describe('HTTP API', () => {
  let handleApi: (request: Request) => Promise<Response>
  let ownerId: string

  /** A same-site browser request (what the web app sends). */
  const browser = (path: string, { headers, ...init }: Init = {}) =>
    handleApi(
      new Request(`${BASE}${path}`, {
        ...init,
        headers: { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin', ...headers },
      }),
    )
  /** A program with a bearer token (an agent, the phone app). */
  const withToken = (token: string, path: string, { headers, ...init }: Init = {}) =>
    handleApi(
      new Request(`${BASE}${path}`, {
        ...init,
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}`, ...headers },
      }),
    )
  const tokenWith = (access: 'agent' | 'full') =>
    run(createToken(ownerId, { name: `test ${access}`, access, client: 'claude' }))

  beforeAll(async () => {
    const database = await testDatabase()
    database.close()
    process.env.DATABASE_PATH = database.path
    ;({ handleApi } = await import('./handler'))
  })
  beforeEach(async () => {
    await run(
      Effect.gen(function* () {
        const store = yield* Store
        ownerId = (yield* store.upsertUser({ email: 'owner@localhost', name: null })).id
        for (const app of yield* store.listApplications(ownerId)) {
          yield* store.deleteApplication(ownerId, app.id, you)
        }
      }),
    )
  })
  afterEach(() => {
    delete process.env.APP_PASSWORD
  })
  afterAll(() => appRuntime().dispose())

  it('creates, reads, edits and deletes an application, with dates as ISO strings', async () => {
    const created = await browser('/applications', { method: 'POST', body: JSON.stringify(application) })
    expect(created.status).toBe(200)
    const app: unknown = await created.json()
    expect(app).toMatchObject({ company: 'Acme Robotics', appliedAt: '2026-12-01T12:00:00.000Z' })
    const { id } = Schema.decodeUnknownSync(WithId)(app)

    const round = await browser(`/applications/${id}/interviews`, {
      method: 'POST',
      body: JSON.stringify({
        kind: 'technical',
        outcome: 'scheduled',
        scheduledAt: '2026-12-15T15:00:00Z',
        notes: null,
      }),
    })
    expect(await round.json()).toMatchObject({ round: 1, scheduledAt: '2026-12-15T15:00:00.000Z' })

    const detail = await (await browser(`/applications/${id}`)).json()
    // Adding a round moved it to interviewing, as in the web app.
    expect(detail).toMatchObject({ status: 'interviewing', interviews: [{ kind: 'technical' }] })

    const edit = await browser(`/applications/${id}`, {
      method: 'PUT',
      body: JSON.stringify({ ...application, role: 'Principal Engineer', status: 'offer' }),
    })
    expect(edit.status).toBe(204)
    expect(await (await browser('/applications')).json()).toMatchObject([
      { role: 'Principal Engineer', status: 'offer' },
    ])

    expect((await browser(`/applications/${id}`, { method: 'DELETE' })).status).toBe(204)
    expect(await (await browser('/applications')).json()).toEqual([])
  })

  it('answers a missing application with 404 and a tagged error', async () => {
    const response = await browser('/applications/00000000-0000-4000-8000-000000000000')
    expect(response.status).toBe(404)
    expect(await response.json()).toMatchObject({ _tag: 'ApplicationNotFound' })
  })

  it('rejects invalid input with 400', async () => {
    const response = await browser('/applications', {
      method: 'POST',
      body: JSON.stringify({ ...application, status: 'ghosted' }),
    })
    expect(response.status).toBe(400)
  })

  it('refuses cross-site browser requests, even without a password', async () => {
    const response = await browser('/applications', { headers: { 'sec-fetch-site': 'cross-site' } })
    expect(response.status).toBe(403)
  })

  it('needs a valid token when one is sent, even without a password', async () => {
    expect((await withToken('cbk_nope', '/applications')).status).toBe(401)
    expect((await withToken('not-a-token', '/applications')).status).toBe(401)
    const { token } = await tokenWith('full')
    expect((await withToken(token, '/applications')).status).toBe(200)
  })

  it('limits agent tokens: edits yes, deletes, mailbox and tokens no', async () => {
    const { token } = await tokenWith('agent')
    const created = await withToken(token, '/applications', { method: 'POST', body: JSON.stringify(application) })
    expect(created.status).toBe(200)
    const id = await idOf(created)
    const status = await withToken(token, `/applications/${id}/status`, {
      method: 'PUT',
      body: JSON.stringify({ status: 'rejected' }),
    })
    expect(status.status).toBe(204)

    const refused = [
      await withToken(token, `/applications/${id}`, { method: 'DELETE' }),
      await withToken(token, `/applications/${id}/merge`, {
        method: 'POST',
        body: JSON.stringify({ targetId: id }),
      }),
      await withToken(token, '/mailbox/sync', { method: 'POST' }),
      await withToken(token, '/tokens'),
      await withToken(token, '/tokens', { method: 'POST', body: JSON.stringify({ name: 'escalate', access: 'full' }) }),
    ]
    expect(refused.map((r) => r.status)).toEqual([403, 403, 403, 403, 403])

    const { token: device } = await tokenWith('full')
    expect((await withToken(device, `/applications/${id}`, { method: 'DELETE' })).status).toBe(204)
  })

  it('names who made each change: you in the browser, your device, or the agent', async () => {
    const { token: agent } = await tokenWith('agent')
    const { token: device } = await tokenWith('full')
    const id = await idOf(
      await withToken(agent, '/applications', { method: 'POST', body: JSON.stringify(application) }),
    )
    await withToken(device, `/applications/${id}/status`, { method: 'PUT', body: JSON.stringify({ status: 'offer' }) })
    await browser(`/applications/${id}/follow-up`, {
      method: 'PUT',
      body: JSON.stringify({ at: '2026-12-19T12:00:00Z', label: 'Offer deadline' }),
    })
    const page = await (await browser(`/activity?applicationId=${id}`)).json()
    expect(page).toMatchObject({
      entries: [
        { actor: { kind: 'you', via: null }, change: { kind: 'follow_up', label: 'Offer deadline' }, unread: false },
        { actor: { kind: 'you', via: 'test full' }, change: { kind: 'status', to: 'offer' } },
        {
          actor: { kind: 'agent', name: 'Claude', client: 'claude' },
          change: { kind: 'created' },
          unread: true,
          undoable: true,
        },
      ],
      nextBefore: null,
    })
    expect((await browser('/activity/seen', { method: 'POST' })).status).toBe(204)
    const seen = await (await browser(`/activity?applicationId=${id}`)).json()
    expect(seen).toMatchObject({ entries: [{}, {}, { unread: false }] })
  })

  it('undoes an agent’s change, once', async () => {
    const { token } = await tokenWith('agent')
    const id = await idOf(await browser('/applications', { method: 'POST', body: JSON.stringify(application) }))
    await withToken(token, `/applications/${id}/status`, {
      method: 'PUT',
      body: JSON.stringify({ status: 'rejected' }),
    })
    const page = Schema.decodeUnknownSync(Schema.Struct({ entries: Schema.Array(WithId) }))(
      await (await browser(`/activity?applicationId=${id}&limit=1`)).json(),
    )
    const entryId = page.entries[0]?.id ?? ''

    expect((await withToken(token, `/activity/${entryId}/undo`, { method: 'POST' })).status).toBe(403)
    expect((await browser(`/activity/${entryId}/undo`, { method: 'POST' })).status).toBe(204)
    expect(await (await browser(`/applications/${id}`)).json()).toMatchObject({ status: 'applied' })
    const again = await browser(`/activity/${entryId}/undo`, { method: 'POST' })
    expect(again.status).toBe(409)
    expect(await again.json()).toMatchObject({ _tag: 'CannotUndo', reason: 'Already undone.' })
  })

  it('answers a question: yes makes the change, a second answer is a 404', async () => {
    const id = await idOf(await browser('/applications', { method: 'POST', body: JSON.stringify(application) }))
    const question = await run(
      Effect.gen(function* () {
        const store = yield* Store
        return yield* store.askQuestion(ownerId, {
          applicationId: id,
          company: null,
          role: null,
          askedBy: { kind: 'inbox' },
          text: 'Is Acme Robotics’ email an interview invite?',
          yesLabel: 'Yes',
          noLabel: 'No',
          proposal: { kind: 'status', to: 'interviewing', interviewKind: 'recruiter_screen' },
          alsoInChat: false,
          confidence: 0.7,
          evidence: null,
        })
      }),
    )
    expect(await (await browser('/questions')).json()).toMatchObject([{ id: question?.id, company: 'Acme Robotics' }])
    expect(await (await browser('/applications')).json()).toMatchObject([{ question: { id: question?.id } }])

    const answer = await browser(`/questions/${question?.id}/answer`, {
      method: 'POST',
      body: JSON.stringify({ answer: 'yes' }),
    })
    expect(await answer.json()).toMatchObject({ answer: 'yes', answeredBy: { kind: 'you', via: null } })
    expect(await (await browser(`/applications/${id}`)).json()).toMatchObject({
      status: 'interviewing',
      interviews: [{ kind: 'recruiter_screen' }],
      questions: [],
    })
    const twice = await browser(`/questions/${question?.id}/answer`, {
      method: 'POST',
      body: JSON.stringify({ answer: 'no' }),
    })
    expect(twice.status).toBe(404)
    expect(await (await browser('/questions')).json()).toEqual([])
  })

  it('reads and saves the agent and inbox rules; agents may read them but not change them', async () => {
    const rules: unknown = await (await browser('/preferences')).json()
    expect(rules).toMatchObject({ agents: { minConfidence: 0.9, markOffers: false }, inbox: { offers: true } })
    const changed = { ...Schema.decodeUnknownSync(Preferences)(rules) }
    const body = JSON.stringify({ ...changed, agents: { ...changed.agents, minConfidence: 0.75 } })
    const { token } = await tokenWith('agent')
    expect((await withToken(token, '/preferences')).status).toBe(200)
    expect((await withToken(token, '/preferences', { method: 'PUT', body })).status).toBe(403)
    expect(await (await browser('/preferences', { method: 'PUT', body })).json()).toMatchObject({
      agents: { minConfidence: 0.75 },
    })
    await browser('/preferences', { method: 'PUT', body: JSON.stringify(changed) })
  })

  it('searches applications and emails', async () => {
    await browser('/applications', { method: 'POST', body: JSON.stringify(application) })
    expect(await (await browser('/search?q=robot')).json()).toMatchObject({
      applications: [{ company: 'Acme Robotics' }],
      emails: [],
    })
  })

  it('deletes everything for you, never for an agent', async () => {
    await browser('/applications', { method: 'POST', body: JSON.stringify(application) })
    const { token } = await tokenWith('agent')
    expect((await withToken(token, '/data', { method: 'DELETE' })).status).toBe(403)
    expect(await (await browser('/applications')).json()).toHaveLength(1)
    expect((await browser('/data', { method: 'DELETE' })).status).toBe(204)
    expect(await (await browser('/applications')).json()).toEqual([])
    // Its tokens went too.
    expect((await withToken(token, '/applications')).status).toBe(401)
  })

  it('signs in with APP_PASSWORD and uses the session cookie', async () => {
    process.env.APP_PASSWORD = 'correct horse'
    expect((await browser('/applications')).status).toBe(401)

    const wrong = await browser('/session', { method: 'POST', body: JSON.stringify({ password: 'nope' }) })
    expect(wrong.status).toBe(401)
    expect(wrong.headers.get('set-cookie')).toBeNull()

    const signIn = await browser('/session', { method: 'POST', body: JSON.stringify({ password: 'correct horse' }) })
    expect(signIn.status).toBe(204)
    const setCookie = signIn.headers.get('set-cookie') ?? ''
    expect(setCookie).toMatch(/^callback_session=[\w-]+;/)
    expect(setCookie).toMatch(/HttpOnly/)
    const cookie = setCookie.split(';')[0] ?? ''

    const viewer = await browser('/viewer', { headers: { cookie } })
    expect(viewer.status).toBe(200)
    expect(await viewer.json()).toMatchObject({ user: { id: ownerId }, passwordRequired: true })

    const signOut = await browser('/session', { method: 'DELETE', headers: { cookie } })
    expect(signOut.status).toBe(204)
    expect(signOut.headers.get('set-cookie')).toMatch(/^callback_session=;/)
    expect((await browser('/viewer', { headers: { cookie } })).status).toBe(401)
  })

  it('streams a change event when anything writes, including the background sync or MCP', async () => {
    const events = await browser('/events')
    expect(events.status).toBe(200)
    expect(events.headers.get('content-type')).toMatch(/^text\/event-stream/)
    const reader = events.body!.pipeThrough(new TextDecoderStream()).getReader()

    // A write that doesn't go through the API at all: straight to the app's Store.
    await run(
      Effect.gen(function* () {
        const store = yield* Store
        yield* store.createApplication(
          ownerId,
          {
            ...application,
            appliedAt: new Date(application.appliedAt),
            status: 'applied',
          },
          you,
        )
      }),
    )
    let received = ''
    while (!received.includes('\n\n')) {
      const { value, done } = await reader.read()
      if (done) {
        break
      }
      received += value
    }
    await reader.cancel()
    expect(received).toContain('data: {"topic":"applications"}')
  })

  it('lets another origin call with a bearer token (CORS), never with cookies', async () => {
    const preflight = await handleApi(
      new Request(`${BASE}/applications`, {
        method: 'OPTIONS',
        headers: {
          origin: 'http://127.0.0.1:5000',
          'access-control-request-method': 'GET',
          'access-control-request-headers': 'authorization',
        },
      }),
    )
    expect(preflight.status).toBe(204)
    expect(preflight.headers.get('access-control-allow-origin')).toBe('*')
    expect(preflight.headers.get('access-control-allow-headers')).toMatch(/authorization/)
    expect(preflight.headers.get('access-control-allow-credentials')).toBeNull()

    const { token } = await tokenWith('full')
    const call = await withToken(token, '/applications', {
      headers: { origin: 'http://127.0.0.1:5000', 'sec-fetch-site': 'cross-site' },
    })
    expect(call.status).toBe(200)
    expect(call.headers.get('access-control-allow-origin')).toBe('*')
  })

  it('reports the built-in agent off without a credential, and refuses to start a job', async () => {
    delete process.env.ANTHROPIC_API_KEY
    delete process.env.CLAUDE_CODE_OAUTH_TOKEN
    expect(await (await browser('/agent')).json()).toEqual({
      available: false,
      reason: 'Set ANTHROPIC_API_KEY on the server to turn on the built-in agent.',
      model: 'claude-opus-5-5',
      running: null,
    })
    const started = await browser('/agent/runs', {
      method: 'POST',
      body: JSON.stringify({ job: 'tidy', applicationId: null }),
    })
    expect(started.status).toBe(503)
    expect(await started.json()).toMatchObject({
      _tag: 'AgentUnavailable',
      reason: 'Set ANTHROPIC_API_KEY on the server to turn on the built-in agent.',
    })
    // A job about an application must name one.
    const missing = await browser('/agent/runs', {
      method: 'POST',
      body: JSON.stringify({ job: 'prep_notes', applicationId: null }),
    })
    expect(missing.status).toBe(400)
    expect(await (await browser('/agent/runs')).json()).toEqual([])
    // Agents can't start the built-in one.
    const { token } = await tokenWith('agent')
    expect((await withToken(token, '/agent')).status).toBe(403)
  })

  it('keeps the built-in agent’s token out of the token list', async () => {
    await run(Effect.flatMap(Store, (s) => s.setBuiltinAgentToken(ownerId, { tokenHash: 'x', hint: 'xxxx' })))
    await tokenWith('full')
    const listed = Schema.decodeUnknownSync(Schema.Array(Schema.Struct({ client: Schema.String })))(
      await (await browser('/tokens')).json(),
    )
    expect(listed.length).toBeGreaterThan(0)
    expect(listed.map((t) => t.client)).not.toContain('callback')
    const created = await browser('/tokens', {
      method: 'POST',
      body: JSON.stringify({ name: 'Fake', access: 'agent', client: 'callback' }),
    })
    expect(created.status).toBe(400)
  })

  it('serves an OpenAPI document', async () => {
    const response = await handleApi(new Request('http://tracker.test/api/openapi.json'))
    expect(await response.json()).toHaveProperty(['paths', '/api/v1/applications/{id}'])
  })

  it('round-trips through the typed client: dates come back as Dates', async () => {
    const { token } = await tokenWith('full')
    const http = HttpClient.make((request) =>
      Effect.promise(async () => {
        const web = await handleApi(
          new Request(request.url, {
            method: request.method,
            headers: { ...request.headers, authorization: `Bearer ${token}` },
            body: request.body._tag === 'Uint8Array' ? new Uint8Array(request.body.body) : undefined,
          }),
        )
        return HttpClientResponse.fromWeb(request, web)
      }),
    )
    const program = Effect.gen(function* () {
      const client = yield* HttpApiClient.make(Api, { baseUrl: 'http://tracker.test' })
      const created = yield* client.applications.create({
        payload: { ...application, status: 'applied', appliedAt: new Date(application.appliedAt) },
      })
      return yield* client.applications.get({ params: { id: created.id } })
    })
    const detail = await Effect.runPromise(program.pipe(Effect.provide(Layer.succeed(HttpClient.HttpClient, http))))
    expect(detail.appliedAt).toBeInstanceOf(Date)
    expect(detail.appliedAt.toISOString()).toBe(application.appliedAt)
  })
})
