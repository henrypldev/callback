import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { Effect } from 'effect'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import { sha256 } from '../auth/crypto'
import { appRuntime } from '../runtime'
import { Store } from '../store'
import { testDatabase } from '../store/sqlite/testing'

// The MCP endpoint end to end on a real database: bearer auth in front,
// then a real MCP client calling the tools through handleMcp.

const ENDPOINT = 'http://tracker.test/mcp'
const TOKEN = 'cbk_test-token-0123456789'

type ToolArgs = Parameters<Client['callTool']>[0]['arguments']

const run = <A, E>(program: Effect.Effect<A, E, Store>) => appRuntime().runPromise(program)

const text = (result: Awaited<ReturnType<Client['callTool']>>) => {
  const [block] = 'content' in result && Array.isArray(result.content) ? result.content : []
  return block && block.type === 'text' ? String(block.text) : ''
}

const call = async (client: Client, name: string, args: ToolArgs) => {
  const result = await client.callTool({ name, arguments: args })
  return { isError: 'isError' in result && result.isError === true, body: text(result) }
}
const data = async (client: Client, name: string, args: ToolArgs) => {
  const { isError, body } = await call(client, name, args)
  expect(isError, body).toBe(false)
  // oxlint-disable-next-line typescript/no-unsafe-return -- test helper reading the tool's JSON.
  return JSON.parse(body)
}

describe('MCP endpoint', () => {
  let handleMcp: (request: Request) => Promise<Response>
  let userId: string

  beforeAll(async () => {
    // The app's own runtime, pointed at a fresh database.
    const database = await testDatabase()
    database.close()
    process.env.DATABASE_PATH = database.path
    ;({ handleMcp } = await import('./handler'))
  })
  beforeEach(async () => {
    await run(
      Effect.gen(function* () {
        const store = yield* Store
        userId = (yield* store.upsertUser({ email: 'mcp-test@example.com', name: null })).id
        for (const token of yield* store.listAgentTokens(userId)) {
          yield* store.deleteAgentToken(userId, token.id)
        }
        for (const app of yield* store.listApplications(userId)) {
          yield* store.deleteApplication(userId, app.id)
        }
        const tokenHash = yield* Effect.promise(() => sha256(TOKEN))
        yield* store.createAgentToken({ userId, name: 'test', hint: '6789', access: 'agent', tokenHash })
      }),
    )
  })
  afterAll(() => appRuntime().dispose())

  const post = (headers: Record<string, string>, body: unknown = {}) =>
    handleMcp(
      new Request(ENDPOINT, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...headers },
        body: JSON.stringify(body),
      }),
    )

  async function connect() {
    const client = new Client({ name: 'test', version: '1.0.0' })
    await client.connect(
      new StreamableHTTPClientTransport(new URL(ENDPOINT), {
        fetch: (input, init) => handleMcp(new Request(input, init)),
        requestInit: { headers: { authorization: `Bearer ${TOKEN}` } },
      }),
    )
    return client
  }

  it('refuses requests without a valid token', async () => {
    expect((await post({})).status).toBe(401)
    expect((await post({ authorization: 'Bearer cbk_wrong' })).status).toBe(401)
    expect((await post({ authorization: 'Basic abc' })).status).toBe(401)
    const res = await post({ authorization: `Bearer ${TOKEN}`, origin: 'https://evil.example' })
    expect(res.status).toBe(403)
  })

  it('stops accepting a token once it is revoked', async () => {
    await run(
      Effect.gen(function* () {
        const store = yield* Store
        for (const token of yield* store.listAgentTokens(userId)) {
          yield* store.deleteAgentToken(userId, token.id)
        }
      }),
    )
    expect((await post({ authorization: `Bearer ${TOKEN}` })).status).toBe(401)
  })

  it('serves 2025-era clients that start with initialize', async () => {
    const res = await post(
      { authorization: `Bearer ${TOKEN}` },
      {
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'legacy', version: '1' } },
      },
    )
    expect(res.status).toBe(200)
    expect(await res.text()).toContain('job-tracker')
  })

  it('lists read and write tools, and no delete', async () => {
    const client = await connect()
    const { tools } = await client.listTools()
    expect(tools.map((t) => t.name).sort()).toEqual([
      'add_interview',
      'create_application',
      'get_application',
      'list_applications',
      'set_status',
      'update_application',
      'update_interview',
    ])
    expect(tools.find((t) => t.name === 'list_applications')?.annotations?.readOnlyHint).toBe(true)
    await client.close()
  })

  it('tracks an application from creation to rejection', async () => {
    const client = await connect()
    const { id } = await data(client, 'create_application', {
      company: 'Acme',
      role: 'Mobile Engineer',
      appliedAt: '2026-12-01',
    })

    const round = await data(client, 'add_interview', {
      applicationId: id,
      kind: 'recruiter_screen',
      scheduledAt: '2026-12-12T15:00:00Z',
    })
    expect(round.round).toBe(1)
    await data(client, 'update_interview', { id: round.id, outcome: 'completed' })
    await data(client, 'update_application', { id, notes: 'Liked the team', location: 'Remote' })
    expect((await call(client, 'update_application', { id })).isError).toBe(true)
    expect(await data(client, 'set_status', { id, status: 'rejected' })).toMatchObject({
      changed: true,
      from: 'interviewing',
    })

    const app = await data(client, 'get_application', { id })
    expect(app).toMatchObject({
      company: 'Acme',
      status: 'rejected',
      notes: 'Liked the team',
      location: 'Remote',
      appliedAt: '2026-12-01T12:00:00.000Z',
      interviews: [
        { round: 1, kind: 'recruiter_screen', outcome: 'completed', scheduledAt: '2026-12-12T15:00:00.000Z' },
      ],
    })
    expect(app.statusHistory).toMatchObject([{ to: 'rejected' }, { to: 'interviewing' }, { to: 'applied' }])

    expect(await data(client, 'list_applications', { status: ['rejected'], search: 'acme' })).toMatchObject({
      count: 1,
      applications: [{ id, interviewRounds: 1 }],
    })
    expect((await data(client, 'list_applications', { status: ['offer'] })).count).toBe(0)
    await client.close()
  })

  it('returns readable errors for bad input and unknown ids', async () => {
    const client = await connect()
    const bad = await call(client, 'set_status', { id: 'not-a-uuid', status: 'hired' })
    expect(bad.isError).toBe(true)
    expect(bad.body).toMatch(/UUID/)
    const unknown = '00000000-0000-4000-8000-000000000000'
    expect(await call(client, 'get_application', { id: unknown })).toEqual({
      isError: true,
      body: 'Application not found',
    })
    expect(await call(client, 'update_interview', { id: unknown, outcome: 'completed' })).toEqual({
      isError: true,
      body: 'Interview round not found',
    })
    expect((await call(client, 'update_interview', { id: unknown })).body).toMatch(/Nothing to change/)
    expect((await call(client, 'create_application', { company: 'A', role: 'B', appliedAt: '12' })).isError).toBe(true)
    expect((await call(client, 'create_application', { company: 'A', role: 'B', salary: 1 })).isError).toBe(true)
    await client.close()
  })
})
