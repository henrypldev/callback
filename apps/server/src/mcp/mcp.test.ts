import { DEFAULT_PREFERENCES } from '@job-tracker/domain/policy'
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

const you = { actor: { kind: 'you' as const, via: null } }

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
          yield* store.deleteApplication(userId, app.id, you)
        }
        const tokenHash = yield* Effect.promise(() => sha256(TOKEN))
        yield* store.setPreferences(userId, DEFAULT_PREFERENCES)
        yield* store.createAgentToken({
          userId,
          name: 'test',
          hint: '6789',
          access: 'agent',
          client: 'claude',
          tokenHash,
        })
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

  it('lets the built-in agent in with its own token, as Callback', async () => {
    const internal = 'cbk_builtin-agent-token-0123456789'
    await run(
      Effect.flatMap(Store, (s) =>
        Effect.flatMap(
          Effect.promise(() => sha256(internal)),
          (tokenHash) => s.setBuiltinAgentToken(userId, { tokenHash, hint: '6789' }),
        ),
      ),
    )
    const app = await run(
      Effect.flatMap(Store, (s) =>
        s.createApplication(
          userId,
          { company: 'Acme', role: 'Engineer', status: 'applied', appliedAt: new Date() },
          you,
        ),
      ),
    )
    const client = new Client({ name: 'callback', version: '1.0.0' })
    await client.connect(
      new StreamableHTTPClientTransport(new URL(ENDPOINT), {
        fetch: (input, init) => handleMcp(new Request(input, init)),
        requestInit: { headers: { authorization: `Bearer ${internal}` } },
      }),
    )
    await data(client, 'add_prep_note', { applicationId: app.id, title: 'Prep notes', body: 'Ask about the team.' })
    const detail = await run(Effect.flatMap(Store, (s) => s.getApplication(userId, app.id)))
    expect(detail.prepNotes).toMatchObject([
      { title: 'Prep notes', author: { kind: 'agent', name: 'Callback', client: 'callback' } },
    ])
    await client.close()
  })

  it('lists read and write tools, and no delete', async () => {
    const client = await connect()
    const { tools } = await client.listTools()
    expect(tools.map((t) => t.name).sort()).toEqual([
      'add_contact',
      'add_interview',
      'add_prep_note',
      'answer_question',
      'ask_question',
      'create_application',
      'get_application',
      'list_activity',
      'list_applications',
      'list_questions',
      'set_follow_up',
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
    expect(app.statusHistory).toMatchObject([
      { to: 'rejected', by: 'Claude' },
      { to: 'interviewing', by: 'Claude' },
      { to: 'applied', by: 'Claude' },
    ])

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

  it('asks the person instead of acting when it isn’t sure enough, and learns the answer', async () => {
    const client = await connect()
    const { id } = await data(client, 'create_application', { company: 'Linear', role: 'Engineer' })
    const asked = await data(client, 'set_status', {
      id,
      status: 'interviewing',
      confidence: 0.6,
      evidence: 'Would you be free for a chat next week?',
    })
    expect(asked).toMatchObject({
      asked: { text: 'Are you interviewing with Linear?' },
      reason: expect.stringMatching(/90%/),
      alsoAskInYourChat: true,
    })
    expect((await data(client, 'get_application', { id })).status).toBe('applied')
    // Asking again doesn't pile up questions.
    expect(await data(client, 'set_status', { id, status: 'interviewing', confidence: 0.6 })).toMatchObject({
      asked: { alreadyOpen: true },
    })

    const [open] = await run(Effect.flatMap(Store, (s) => s.listQuestions(userId)))
    expect(open).toMatchObject({
      askedBy: { kind: 'agent', name: 'Claude', client: 'claude' },
      confidence: 0.6,
      evidence: { hit: 'Would you be free for a chat next week?' },
      alsoInChat: true,
    })
    await run(Effect.flatMap(Store, (s) => s.answerQuestion(userId, open?.id ?? '', 'yes', you.actor)))
    expect((await data(client, 'get_application', { id })).status).toBe('interviewing')
    expect(await data(client, 'list_questions', {})).toMatchObject({
      questions: [{ id: open?.id, answer: 'yes', answeredBy: 'the person' }],
    })
    await client.close()
  })

  it('asks before an offer, and refuses to withdraw', async () => {
    const client = await connect()
    const { id } = await data(client, 'create_application', { company: 'Arc', role: 'Engineer' })
    expect(await data(client, 'set_status', { id, status: 'offer', confidence: 0.99 })).toMatchObject({
      asked: { text: 'Did Arc make you an offer?' },
    })
    expect(await call(client, 'set_status', { id, status: 'withdrawn' })).toEqual({
      isError: true,
      body: 'Only you can withdraw an application.',
    })
    expect((await data(client, 'get_application', { id })).status).toBe('applied')
    await client.close()
  })

  it('never shows the person’s private note lines, and keeps them when it edits notes', async () => {
    const client = await connect()
    const app = await run(
      Effect.flatMap(Store, (s) =>
        s.createApplication(
          userId,
          {
            company: 'Figma',
            role: 'Engineer',
            status: 'applied',
            appliedAt: new Date(),
            notes: 'Great team\n// floor is 150k',
          },
          you,
        ),
      ),
    )
    expect((await data(client, 'get_application', { id: app.id })).notes).toBe('Great team')
    await data(client, 'update_application', { id: app.id, notes: 'Great team, ask about on-call' })
    const stored = await run(Effect.flatMap(Store, (s) => s.getApplication(userId, app.id)))
    expect(stored.notes).toBe('Great team, ask about on-call\n// floor is 150k')
    await client.close()
  })

  it('adds prep notes, contacts and follow-ups, and sees when the person undid its change', async () => {
    const client = await connect()
    const { id } = await data(client, 'create_application', { company: 'Plaid', role: 'Engineer' })
    await data(client, 'add_prep_note', { applicationId: id, title: 'Prep', body: 'Read the API docs' })
    await data(client, 'add_contact', { applicationId: id, name: 'Sam', role: 'Recruiter' })
    await data(client, 'set_follow_up', { applicationId: id, at: '2026-12-19', label: 'Chase if no reply' })
    expect(await data(client, 'get_application', { id })).toMatchObject({
      prepNotes: [{ title: 'Prep', by: 'Claude' }],
      contacts: [{ name: 'Sam' }],
      followUp: { label: 'Chase if no reply' },
    })

    const { entries } = await data(client, 'list_activity', { applicationId: id })
    expect(entries[0]).toMatchObject({ by: 'Claude', change: { kind: 'follow_up' }, undone: false })
    await run(Effect.flatMap(Store, (s) => s.undoActivity(userId, String(entries[0].id), you, new Date())))
    // The reversal is the person's own entry; the agent's is marked undone.
    expect((await data(client, 'list_activity', { applicationId: id, limit: 2 })).entries).toMatchObject([
      { by: 'the person', change: { kind: 'follow_up', at: null } },
      { id: entries[0].id, by: 'Claude', undone: true },
    ])
    await client.close()
  })
})
