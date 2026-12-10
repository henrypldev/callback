import { createServerFn } from '@tanstack/react-start'
import { Effect, Schema } from 'effect'

import { likelyDuplicates } from '~/domain/duplicates'
import { APPLICATION_STATUSES, INTERVIEW_KINDS, INTERVIEW_OUTCOMES } from '~/domain/types'

import { requireUser } from './auth/session'
import { runServer } from './runtime'
import { Store } from './store'

// Server functions: RPCs that TanStack Start compiles into a fetch call on
// the client and a plain function on the server. Handler bodies (and the
// store, pg driver, Effect runtime) never ship to the browser.
//
// Each handler is a tiny Effect program: check who's signed in
// (`requireUser`), ask for the services it needs with `yield* Store`, do the
// work, and hand it to `runServer`, which provides the real implementations
// (Postgres, Jev/heuristic) and closes resources. Every store call is scoped
// to the signed-in user's id, so ids from someone else's account 404.
//
// Validators are Effect Schemas, exposed to TanStack as Standard Schema.
// They run on the server: never trust input because our own UI sent it.
// Note: each export must call `createServerFn(...)` directly; the compiler
// finds server functions by that call, so don't wrap it in a helper.

const Id = Schema.String.check(Schema.isUUID())
const Status = Schema.Literals(APPLICATION_STATUSES)
const OptionalText = Schema.NullOr(Schema.String)

const ApplicationFields = {
  company: Schema.NonEmptyString,
  role: Schema.NonEmptyString,
  status: Status,
  location: OptionalText,
  jobUrl: OptionalText,
  companyDomain: OptionalText,
  notes: OptionalText,
  appliedAt: Schema.Date,
}
const ApplicationInput = Schema.Struct(ApplicationFields)
export type ApplicationInput = typeof ApplicationInput.Type

const InterviewFields = {
  kind: Schema.Literals(INTERVIEW_KINDS),
  outcome: Schema.Literals(INTERVIEW_OUTCOMES),
  scheduledAt: Schema.NullOr(Schema.Date),
  notes: OptionalText,
}

const ById = Schema.Struct({ id: Id })

export const listApplications = createServerFn({ method: 'GET' }).handler(() =>
  runServer(
    Effect.gen(function* () {
      const store = yield* Store
      const user = yield* requireUser
      return yield* store.listApplications(user.id)
    }),
  ),
)

export const getApplication = createServerFn({ method: 'GET' })
  .validator(Schema.toStandardSchemaV1(ById))
  .handler(({ data }) =>
    runServer(
      Effect.gen(function* () {
        const store = yield* Store
        const user = yield* requireUser
        return yield* store.getApplication(user.id, data.id)
      }),
    ),
  )

export const createApplication = createServerFn({ method: 'POST' })
  .validator(Schema.toStandardSchemaV1(ApplicationInput))
  .handler(({ data }) =>
    runServer(
      Effect.gen(function* () {
        const store = yield* Store
        const user = yield* requireUser
        const app = yield* store.createApplication(user.id, data)
        return { id: app.id }
      }),
    ),
  )

export const updateApplication = createServerFn({ method: 'POST' })
  .validator(Schema.toStandardSchemaV1(Schema.Struct({ id: Id, ...ApplicationFields })))
  .handler(({ data: { id, status, ...patch } }) =>
    runServer(
      Effect.gen(function* () {
        const store = yield* Store
        const user = yield* requireUser
        yield* store.updateApplication(user.id, id, patch)
        yield* store.changeStatus(user.id, { applicationId: id, to: status, source: 'manual' })
        return { id }
      }),
    ),
  )

export const setApplicationStatus = createServerFn({ method: 'POST' })
  .validator(Schema.toStandardSchemaV1(Schema.Struct({ id: Id, status: Status })))
  .handler(({ data }) =>
    runServer(
      Effect.gen(function* () {
        const store = yield* Store
        const user = yield* requireUser
        yield* store.changeStatus(user.id, { applicationId: data.id, to: data.status, source: 'manual' })
        return { id: data.id }
      }),
    ),
  )

export const deleteApplication = createServerFn({ method: 'POST' })
  .validator(Schema.toStandardSchemaV1(ById))
  .handler(({ data }) =>
    runServer(
      Effect.gen(function* () {
        const store = yield* Store
        const user = yield* requireUser
        yield* store.deleteApplication(user.id, data.id)
        return { ok: true }
      }),
    ),
  )

/**
 * Applications this one could be merged into, likely duplicates first. Not
 * exposed to agents: a merge deletes the source application.
 */
export const listMergeTargets = createServerFn({ method: 'GET' })
  .validator(Schema.toStandardSchemaV1(ById))
  .handler(({ data }) =>
    runServer(
      Effect.gen(function* () {
        const store = yield* Store
        const user = yield* requireUser
        const apps = yield* store.listApplications(user.id)
        const self = apps.find((a) => a.id === data.id)
        if (!self) {
          return []
        }
        const likely = new Set(likelyDuplicates(self, apps, yield* store.listCompanyAliases(user.id)).map((a) => a.id))
        return apps
          .filter((a) => a.id !== self.id)
          .map((a) => ({ id: a.id, company: a.company, role: a.role, status: a.status, likely: likely.has(a.id) }))
          .sort((a, b) => Number(b.likely) - Number(a.likely))
      }),
    ),
  )

export const mergeApplication = createServerFn({ method: 'POST' })
  .validator(Schema.toStandardSchemaV1(Schema.Struct({ sourceId: Id, targetId: Id })))
  .handler(({ data }) =>
    runServer(
      Effect.gen(function* () {
        const store = yield* Store
        const user = yield* requireUser
        yield* store.mergeApplications(user.id, data.sourceId, data.targetId)
        return { id: data.targetId }
      }),
    ),
  )

export const addInterview = createServerFn({ method: 'POST' })
  .validator(Schema.toStandardSchemaV1(Schema.Struct({ applicationId: Id, ...InterviewFields })))
  .handler(({ data }) =>
    runServer(
      Effect.gen(function* () {
        const store = yield* Store
        const user = yield* requireUser
        const app = yield* store.getApplication(user.id, data.applicationId)
        const interview = yield* store.addInterview(user.id, data)
        // Adding a round implies you're interviewing. Same rule the email
        // pipeline uses (domain/status.ts), applied to manual entry.
        if (app.status === 'applied') {
          yield* store.changeStatus(user.id, { applicationId: app.id, to: 'interviewing', source: 'manual' })
        }
        return { round: interview.round }
      }),
    ),
  )

export const updateInterview = createServerFn({ method: 'POST' })
  .validator(Schema.toStandardSchemaV1(Schema.Struct({ id: Id, ...InterviewFields })))
  .handler(({ data: { id, ...patch } }) =>
    runServer(
      Effect.gen(function* () {
        const store = yield* Store
        const user = yield* requireUser
        yield* store.updateInterview(user.id, id, patch)
        return { id }
      }),
    ),
  )

export const deleteInterview = createServerFn({ method: 'POST' })
  .validator(Schema.toStandardSchemaV1(ById))
  .handler(({ data }) =>
    runServer(
      Effect.gen(function* () {
        const store = yield* Store
        const user = yield* requireUser
        yield* store.deleteInterview(user.id, data.id)
        return { ok: true }
      }),
    ),
  )
