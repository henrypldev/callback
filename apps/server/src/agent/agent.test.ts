import type { Actor, BuiltinAgentRules } from '@job-tracker/contracts/models'
import { DEFAULT_PREFERENCES } from '@job-tracker/domain/policy'
import { Effect, Fiber, Layer, ManagedRuntime } from 'effect'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import { agentWorker, startAgentJob } from '.'
import { withChanges } from '../changes'
import type { Changes } from '../changes'
import { addInterviewRound } from '../operations'
import { Store } from '../store'
import type { By } from '../store'
import { testDatabase } from '../store/sqlite/testing'
import { dueJobs, staleApplications, summaryOf } from './jobs'
import { AgentRunner } from './runner'
import type { AgentTask } from './runner'
import { NOT_SIGNED_IN, asksToSignIn, isSignedIn } from './signin'
import { setSignInForTests } from './signin.testing'
import { withAgentTriggers } from './triggers'

// The built-in agent without the network: the real queue, triggers and
// worker on a real database, with the SDK swapped for a runner that makes
// the tool calls a real agent would (through the same Store) and records
// what it was asked.

const CALLBACK: Actor = { kind: 'agent', name: 'Callback', client: 'callback', tokenId: null }
const you: By = { actor: { kind: 'you', via: null } }
const RULES: BuiltinAgentRules = DEFAULT_PREFERENCES.builtinAgent
const NOW = new Date('2026-12-10T12:00:00Z')
const DAY = 24 * 60 * 60 * 1000

const tasks: Array<AgentTask> = []

const FakeRunner = Layer.effect(
  AgentRunner,
  Effect.gen(function* () {
    const store = yield* Store
    return {
      run: (task) =>
        Effect.gen(function* () {
          tasks.push(task)
          const { request } = task
          if (request.job === 'tidy') {
            return { ok: true, summary: 'Nothing to tidy.', costUsd: 0.01 } as const
          }
          const title = request.job === 'prep_notes' ? 'Prep notes' : 'Draft'
          yield* store
            .addNote(task.userId, request.applicationId, { title, body: '- Ask about the team' }, { actor: CALLBACK })
            .pipe(Effect.orDie)
          return { ok: true, summary: `Added ${title.toLowerCase()}.`, costUsd: 0.12 } as const
        }),
    }
  }),
)

describe('built-in agent', () => {
  let database: Awaited<ReturnType<typeof testDatabase>>
  let runtime: ManagedRuntime.ManagedRuntime<Store | Changes | AgentRunner, unknown>
  let me: string
  const run = <A, E>(program: Effect.Effect<A, E, Store | Changes | AgentRunner>) => runtime.runPromise(program)
  const runs = () => run(Effect.flatMap(Store, (s) => s.listAgentRuns(me, { limit: 20 })))
  const newApp = () =>
    run(
      Effect.flatMap(Store, (s) =>
        s.createApplication(me, { company: 'Acme', role: 'Engineer', status: 'applied', appliedAt: NOW }, you),
      ),
    )
  const scheduleRound = (applicationId: string, by: By = you) =>
    run(
      addInterviewRound(
        me,
        {
          applicationId,
          kind: 'technical',
          outcome: 'scheduled',
          scheduledAt: new Date(Date.now() + 2 * DAY),
          notes: null,
        },
        by,
      ),
    )

  beforeAll(async () => {
    database = await testDatabase()
    const store = withChanges(database.layer, withAgentTriggers)
    runtime = ManagedRuntime.make(Layer.provideMerge(FakeRunner, store))
  })
  beforeEach(async () => {
    setSignInForTests({ signedIn: true })
    tasks.length = 0
    await database.reset()
    me = (await run(Effect.flatMap(Store, (s) => s.upsertUser({ email: 'owner@localhost', name: null })))).id
  })
  afterEach(() => {
    setSignInForTests({ signedIn: false, reason: NOT_SIGNED_IN })
  })
  afterAll(async () => {
    await runtime.dispose()
    database.close()
  })

  it('queues prep notes once when a round is scheduled, and the worker writes them as Callback', async () => {
    const app = await newApp()
    const round = await scheduleRound(app.id)
    // Another write to the same application doesn't queue it again.
    await run(Effect.flatMap(Store, (s) => s.changeStatus(me, { applicationId: app.id, to: 'applied' }, you)))
    await run(Effect.flatMap(Store, (s) => s.changeStatus(me, { applicationId: app.id, to: 'interviewing' }, you)))
    expect(await runs()).toMatchObject([
      { job: 'prep_notes', applicationId: app.id, company: 'Acme', status: 'queued', trigger: 'auto' },
    ])

    const worker = runtime.runFork(agentWorker)
    await expect.poll(async () => (await runs())[0]?.status).toBe('done')
    await run(Fiber.interrupt(worker))

    expect(await runs()).toMatchObject([{ summary: 'Added prep notes.', costUsd: 0.12, error: null }])
    const detail = await run(Effect.flatMap(Store, (s) => s.getApplication(me, app.id)))
    expect(detail.prepNotes).toMatchObject([{ title: 'Prep notes', author: { name: 'Callback' } }])
    expect(tasks).toHaveLength(1)
    expect(tasks[0]?.prompt).toContain(app.id)
    expect(tasks[0]?.systemPrompt).toContain('never send email')

    // A second round is a new subject; the agent's own round is not.
    await scheduleRound(app.id, { actor: CALLBACK })
    expect(await runs()).toHaveLength(1)
    expect(round.id).toBeTruthy()
  })

  it('queues prep notes when the inbox adds a round', async () => {
    const app = await newApp()
    await run(
      Effect.flatMap(Store, (s) =>
        s.applyEmail(
          me,
          {
            provider: 'inbound',
            providerMessageId: 'm1',
            threadId: 't1',
            fromAddress: 'talent@acme.com',
            fromName: null,
            subject: 'Let’s schedule your first call',
            snippet: null,
            receivedAt: NOW,
            intent: 'interview_invite',
            intentConfidence: 0.95,
            classifiedBy: 'test',
            classifiedAt: NOW,
          },
          {
            kind: 'record',
            target: { kind: 'existing', applicationId: app.id, role: null },
            statusIntent: 'interview_invite',
            interviewKind: 'recruiter_screen',
            question: null,
            evidence: null,
          },
        ),
      ),
    )
    expect(await runs()).toMatchObject([{ job: 'prep_notes', trigger: 'auto' }])
  })

  it('drafts a feedback request after a rejection that followed two rounds, if that’s on', async () => {
    const app = await newApp()
    for (const _ of [1, 2]) {
      const round = await scheduleRound(app.id)
      await run(Effect.flatMap(Store, (s) => s.updateInterview(me, round.id, { outcome: 'completed' }, you)))
    }
    await run(Effect.flatMap(Store, (s) => s.setPreferences(me, { ...DEFAULT_PREFERENCES })))
    await run(Effect.flatMap(Store, (s) => s.changeStatus(me, { applicationId: app.id, to: 'rejected' }, you)))
    expect((await runs()).map((r) => r.job)).toEqual(['feedback_request', 'prep_notes', 'prep_notes'])

    // Off in Settings: nothing more is queued.
    const other = await newApp()
    await run(
      Effect.flatMap(Store, (s) =>
        s.setPreferences(me, { ...DEFAULT_PREFERENCES, builtinAgent: { ...RULES, enabled: false } }),
      ),
    )
    await scheduleRound(other.id)
    expect(await runs()).toHaveLength(3)
  })

  it('returns the job already waiting instead of queueing a second', async () => {
    const app = await newApp()
    const first = await run(startAgentJob(me, { job: 'prep_notes', applicationId: app.id }))
    const second = await run(startAgentJob(me, { job: 'prep_notes', applicationId: app.id }))
    expect(second).toEqual(first)
    expect(first).toMatchObject({ trigger: 'manual', status: 'queued' })
    expect(await runs()).toHaveLength(1)
  })

  it("refuses to start, and starts nothing on its own, while Claude isn't signed in", async () => {
    setSignInForTests({ signedIn: false, reason: NOT_SIGNED_IN })
    const app = await newApp()
    await expect(run(startAgentJob(me, { job: 'tidy', applicationId: null }))).rejects.toThrow(NOT_SIGNED_IN)
    await scheduleRound(app.id)
    expect(await runs()).toEqual([])
  })

  it('fails a run a stopped server left running, and one whose application is gone', async () => {
    const app = await newApp()
    await run(startAgentJob(me, { job: 'prep_notes', applicationId: app.id }))
    await run(Effect.flatMap(Store, (s) => s.claimAgentRun(NOW)))
    const gone = await newApp()
    await run(startAgentJob(me, { job: 'follow_up', applicationId: gone.id }))
    await run(Effect.flatMap(Store, (s) => s.deleteApplication(me, gone.id, you)))

    const worker = runtime.runFork(agentWorker)
    await expect.poll(async () => (await runs()).map((r) => r.status)).toEqual(['failed', 'failed'])
    await run(Fiber.interrupt(worker))
    expect((await runs()).map((r) => r.error)).toEqual([
      'The application was deleted.',
      'The server stopped while this ran.',
    ])
    expect(tasks).toEqual([])
  })
})

type Round = Parameters<typeof dueJobs>[0]['interviews'][number]
const round = (id: string, outcome: 'scheduled' | 'completed', scheduledAt: Date | null): Round => ({
  id,
  applicationId: 'a1',
  round: 1,
  kind: 'technical',
  outcome,
  scheduledAt,
  notes: null,
  sourceEmailId: null,
  createdAt: NOW,
  updatedAt: NOW,
})
const app = (status: 'applied' | 'rejected', interviews: Array<Round>) => ({ id: 'a1', status, interviews })

describe('when jobs are due', () => {
  it('preps for the next upcoming round only', () => {
    const past = round('r0', 'scheduled', new Date(NOW.getTime() - DAY))
    const later = round('r2', 'scheduled', new Date(NOW.getTime() + 5 * DAY))
    const sooner = round('r1', 'scheduled', new Date(NOW.getTime() + DAY))
    expect(dueJobs(app('applied', [past, later, sooner]), RULES, { rejectedNow: false }, NOW)).toEqual([
      { job: 'prep_notes', subjectKey: 'prep_notes:r1' },
    ])
    expect(dueJobs(app('applied', [past]), RULES, { rejectedNow: false }, NOW)).toEqual([])
    expect(dueJobs(app('applied', [later]), { ...RULES, prepNotes: false }, { rejectedNow: false }, NOW)).toEqual([])
  })

  it('asks for feedback only when this change rejected it after two completed rounds', () => {
    const done = [round('r1', 'completed', null), round('r2', 'completed', null)]
    expect(dueJobs(app('rejected', done), RULES, { rejectedNow: true }, NOW)).toEqual([
      { job: 'feedback_request', subjectKey: 'feedback_request:a1' },
    ])
    expect(dueJobs(app('rejected', done), RULES, { rejectedNow: false }, NOW)).toEqual([])
    expect(dueJobs(app('rejected', done.slice(1)), RULES, { rejectedNow: true }, NOW)).toEqual([])
  })

  it('drafts a follow-up for applications quiet for 10 days with nothing planned, once per quiet spell', () => {
    const quiet = new Date(NOW.getTime() - 11 * DAY)
    const apps = [
      { id: 'quiet', status: 'applied' as const, followUpAt: null, lastActivityAt: quiet },
      { id: 'recent', status: 'applied' as const, followUpAt: null, lastActivityAt: new Date(NOW.getTime() - DAY) },
      { id: 'planned', status: 'applied' as const, followUpAt: NOW, lastActivityAt: quiet },
      { id: 'moving', status: 'interviewing' as const, followUpAt: null, lastActivityAt: quiet },
    ]
    const on = { ...RULES, followUps: true }
    expect(staleApplications(apps, on, NOW)).toEqual([
      { job: 'follow_up', applicationId: 'quiet', subjectKey: `follow_up:quiet:${quiet.toISOString().slice(0, 10)}` },
    ])
    // Off by default.
    expect(staleApplications(apps, RULES, NOW)).toEqual([])
  })

  it('keeps the summary to one short line', () => {
    expect(summaryOf('  Added prep notes\n with 4 questions.  ')).toBe('Added prep notes with 4 questions.')
    expect(summaryOf('x'.repeat(400))).toHaveLength(300)
    expect(summaryOf('   ')).toBeNull()
  })
})

describe('Claude sign-in', () => {
  it('counts a /login account, a token or a cloud provider, and nothing else', () => {
    expect(isSignedIn({ tokenSource: 'claude.ai', apiProvider: 'firstParty' })).toBe(true)
    expect(isSignedIn({ tokenSource: 'CLAUDE_CODE_OAUTH_TOKEN', apiProvider: 'firstParty' })).toBe(true)
    expect(isSignedIn({ tokenSource: 'none', apiProvider: 'bedrock' })).toBe(true)
    expect(isSignedIn({ tokenSource: 'none', apiProvider: 'firstParty' })).toBe(false)
    expect(isSignedIn({ tokenSource: 'none', apiKeySource: 'none', apiProvider: 'firstParty' })).toBe(false)
  })

  it("recognizes Claude Code's own not-signed-in error", () => {
    expect(asksToSignIn('Claude Code returned an error result: Not logged in · Please run /login')).toBe(true)
    expect(asksToSignIn('Stopped after 30 turns.')).toBe(false)
  })
})
