import { Api, CurrentUser } from '@job-tracker/contracts/api'
import { WrongPassword } from '@job-tracker/contracts/errors'
import { Effect, Layer, Stream } from 'effect'
import { HttpServerRequest } from 'effect/http'
import { HttpApiBuilder } from 'effect/http-api'

import { secretsMatch } from '../auth/crypto'
import { ensureOwner, passwordRequired } from '../auth/owner'
import { SESSION_COOKIE, createSession, deleteSession } from '../auth/session'
import { Changes } from '../changes'
import { appPassword, classifierConfig, imapConfig } from '../config'
import { importMessages, loadMailbox, rescanMailbox, startMailboxSync, syncMailboxNow } from '../mailbox'
import { addInterviewRound, createToken, editApplication, listMergeTargets } from '../operations'
import { Store } from '../store'
import { setSessionCookie } from './auth'

// Each handler is a thin adapter: who's calling (CurrentUser, set by
// ./auth.ts), then the same Store calls and operations the web app and MCP
// use. Input arrives decoded and validated against the contract, so
// handlers trust it. Errors the contract declares (not found, wrong
// password) pass through; a DatabaseError becomes a defect (`orDie`), which
// the client sees as a bare 500 and the server log keeps in full.

const userId = Effect.gen(function* () {
  return (yield* CurrentUser).user.id
})

const SessionLive = HttpApiBuilder.group(Api, 'session', (handlers) =>
  handlers
    .handle('signIn', ({ payload }) =>
      Effect.gen(function* () {
        const expected = appPassword()
        if (!expected) {
          return
        }
        if (!(yield* Effect.promise(() => secretsMatch(payload.password, expected)))) {
          // A wrong guess costs a second, so guessing a decent password over the network is hopeless.
          yield* Effect.sleep('1 second')
          return yield* new WrongPassword()
        }
        const owner = yield* ensureOwner
        yield* setSessionCookie(yield* createSession(owner.id))
      }).pipe(Effect.catchTag('DatabaseError', Effect.die)),
    )
    .handle('signOut', () =>
      Effect.gen(function* () {
        const request = yield* HttpServerRequest.HttpServerRequest
        const token = request.cookies[SESSION_COOKIE]
        if (token) {
          yield* deleteSession(token)
        }
        yield* setSessionCookie(null)
      }).pipe(Effect.orDie),
    ),
)

const AccountLive = HttpApiBuilder.group(Api, 'account', (handlers) =>
  handlers
    .handle('viewer', () =>
      Effect.gen(function* () {
        const { user } = yield* CurrentUser
        const classifier = classifierConfig()
        return {
          user,
          mailbox: yield* loadMailbox(user.id),
          imapConfigured: imapConfig() !== null,
          passwordRequired: passwordRequired(),
          classifier:
            classifier.kind === 'jev'
              ? { kind: 'jev' as const, fallbackReason: null }
              : { kind: 'heuristic' as const, fallbackReason: classifier.reason },
        }
      }).pipe(Effect.orDie),
    )
    .handle('finishOnboarding', () =>
      Effect.gen(function* () {
        const store = yield* Store
        yield* store.markOnboarded(yield* userId, new Date())
      }).pipe(Effect.orDie),
    ),
)

const ApplicationsLive = HttpApiBuilder.group(Api, 'applications', (handlers) =>
  handlers
    .handle('list', () =>
      Effect.gen(function* () {
        const store = yield* Store
        return yield* store.listApplications(yield* userId)
      }).pipe(Effect.orDie),
    )
    .handle('get', ({ params }) =>
      Effect.gen(function* () {
        const store = yield* Store
        return yield* store.getApplication(yield* userId, params.id)
      }).pipe(Effect.catchTag('DatabaseError', Effect.die)),
    )
    .handle('create', ({ payload }) =>
      Effect.gen(function* () {
        const store = yield* Store
        return yield* store.createApplication(yield* userId, payload)
      }).pipe(Effect.orDie),
    )
    .handle('update', ({ params, payload: { status, ...patch } }) =>
      Effect.gen(function* () {
        yield* editApplication(yield* userId, params.id, patch, status)
      }).pipe(Effect.catchTag('DatabaseError', Effect.die)),
    )
    .handle('setStatus', ({ params, payload }) =>
      Effect.gen(function* () {
        const store = yield* Store
        yield* store.changeStatus(yield* userId, { applicationId: params.id, to: payload.status, source: 'manual' })
      }).pipe(Effect.catchTag('DatabaseError', Effect.die)),
    )
    .handle('delete', ({ params }) =>
      Effect.gen(function* () {
        const store = yield* Store
        yield* store.deleteApplication(yield* userId, params.id)
      }).pipe(Effect.orDie),
    )
    .handle('mergeTargets', ({ params }) =>
      Effect.gen(function* () {
        return yield* listMergeTargets(yield* userId, params.id)
      }).pipe(Effect.orDie),
    )
    .handle('merge', ({ params, payload }) =>
      Effect.gen(function* () {
        const store = yield* Store
        yield* store.mergeApplications(yield* userId, params.id, payload.targetId)
      }).pipe(Effect.catchTag('DatabaseError', Effect.die)),
    )
    .handle('addInterview', ({ params, payload }) =>
      Effect.gen(function* () {
        return yield* addInterviewRound(yield* userId, { applicationId: params.id, ...payload })
      }).pipe(Effect.catchTag('DatabaseError', Effect.die)),
    ),
)

const InterviewsLive = HttpApiBuilder.group(Api, 'interviews', (handlers) =>
  handlers
    .handle('update', ({ params, payload }) =>
      Effect.gen(function* () {
        const store = yield* Store
        yield* store.updateInterview(yield* userId, params.id, payload)
      }).pipe(Effect.catchTag('DatabaseError', Effect.die)),
    )
    .handle('delete', ({ params }) =>
      Effect.gen(function* () {
        const store = yield* Store
        yield* store.deleteInterview(yield* userId, params.id)
      }).pipe(Effect.orDie),
    ),
)

const MailboxLive = HttpApiBuilder.group(Api, 'mailbox', (handlers) =>
  handlers
    .handle('start', ({ payload }) =>
      Effect.flatMap(userId, (id) => startMailboxSync(id, payload.startDate)).pipe(Effect.orDie),
    )
    .handle('rescan', () => Effect.flatMap(userId, rescanMailbox).pipe(Effect.orDie))
    .handle('sync', () => Effect.flatMap(userId, syncMailboxNow).pipe(Effect.orDie))
    .handle('import', ({ payload }) =>
      Effect.flatMap(userId, (id) => importMessages(id, payload.messages)).pipe(Effect.orDie),
    ),
)

const TokensLive = HttpApiBuilder.group(Api, 'tokens', (handlers) =>
  handlers
    .handle('list', () =>
      Effect.gen(function* () {
        const store = yield* Store
        return yield* store.listAgentTokens(yield* userId)
      }).pipe(Effect.orDie),
    )
    .handle('create', ({ payload }) => Effect.flatMap(userId, (id) => createToken(id, payload)).pipe(Effect.orDie))
    .handle('revoke', ({ params }) =>
      Effect.gen(function* () {
        const store = yield* Store
        yield* store.deleteAgentToken(yield* userId, params.id)
      }).pipe(Effect.orDie),
    ),
)

const EventsLive = HttpApiBuilder.group(Api, 'events', (handlers) =>
  handlers.handle('changes', () =>
    Effect.gen(function* () {
      const changes = yield* Changes
      return Stream.fromPubSub(changes).pipe(Stream.map((topic) => ({ topic })))
    }),
  ),
)

export const HandlersLive = Layer.mergeAll(
  SessionLive,
  AccountLive,
  ApplicationsLive,
  InterviewsLive,
  MailboxLive,
  TokensLive,
  EventsLive,
)
