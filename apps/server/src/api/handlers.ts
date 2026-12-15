import { Api, CurrentUser } from '@job-tracker/contracts/api'
import { QuestionNotFound, WrongPassword } from '@job-tracker/contracts/errors'
import { Effect, Layer, Stream } from 'effect'
import { HttpServerRequest } from 'effect/http'
import { HttpApiBuilder } from 'effect/http-api'

import { agentStatus, startAgentJob } from '../agent'
import { secretsMatch } from '../auth/crypto'
import { ensureOwner, passwordRequired } from '../auth/owner'
import { SESSION_COOKIE, createSession, deleteSession } from '../auth/session'
import { Changes } from '../changes'
import { appPassword, classifierConfig, currentImapConfig } from '../config'
import {
  importMessages,
  loadMailbox,
  rescanMailbox,
  saveImapLogin,
  setMailboxPaused,
  startMailboxSync,
  syncMailboxNow,
} from '../mailbox'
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

/** The caller and who to log their changes as. */
const caller = Effect.gen(function* () {
  const { user, actor } = yield* CurrentUser
  return { userId: user.id, by: { actor } }
})

const imapLogin = (id: string) =>
  currentImapConfig(id).pipe(Effect.map((c) => (c ? { user: c.user, host: c.host } : null)))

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
          imapLogin: yield* imapLogin(user.id),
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
    )
    .handle('deleteEverything', () =>
      Effect.gen(function* () {
        const store = yield* Store
        yield* store.deleteEverything(yield* userId)
      }).pipe(Effect.orDie),
    )
    .handle('preferences', () =>
      Effect.gen(function* () {
        const store = yield* Store
        return yield* store.getPreferences(yield* userId)
      }).pipe(Effect.orDie),
    )
    .handle('setPreferences', ({ payload }) =>
      Effect.gen(function* () {
        const store = yield* Store
        return yield* store.setPreferences(yield* userId, payload)
      }).pipe(Effect.orDie),
    )
    .handle('search', ({ query }) =>
      Effect.gen(function* () {
        const store = yield* Store
        return yield* store.search(yield* userId, query.q)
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
        const { userId, by } = yield* caller
        return yield* store.createApplication(userId, payload, by)
      }).pipe(Effect.orDie),
    )
    .handle('update', ({ params, payload: { status, ...patch } }) =>
      Effect.gen(function* () {
        const { userId, by } = yield* caller
        yield* editApplication(userId, params.id, patch, status, by)
      }).pipe(Effect.catchTag('DatabaseError', Effect.die)),
    )
    .handle('setStatus', ({ params, payload }) =>
      Effect.gen(function* () {
        const store = yield* Store
        const { userId, by } = yield* caller
        yield* store.changeStatus(userId, { applicationId: params.id, to: payload.status }, by)
      }).pipe(Effect.catchTag('DatabaseError', Effect.die)),
    )
    .handle('delete', ({ params }) =>
      Effect.gen(function* () {
        const store = yield* Store
        const { userId, by } = yield* caller
        yield* store.deleteApplication(userId, params.id, by)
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
        const { userId, by } = yield* caller
        yield* store.mergeApplications(userId, params.id, payload.targetId, by)
      }).pipe(Effect.catchTag('DatabaseError', Effect.die)),
    )
    .handle('addInterview', ({ params, payload }) =>
      Effect.gen(function* () {
        const { userId, by } = yield* caller
        return yield* addInterviewRound(userId, { applicationId: params.id, ...payload }, by)
      }).pipe(Effect.catchTag('DatabaseError', Effect.die)),
    )
    .handle('setFollowUp', ({ params, payload }) =>
      Effect.gen(function* () {
        const store = yield* Store
        const { userId, by } = yield* caller
        yield* store.setFollowUp(userId, params.id, payload, by)
      }).pipe(Effect.catchTag('DatabaseError', Effect.die)),
    )
    .handle('addNote', ({ params, payload }) =>
      Effect.gen(function* () {
        const store = yield* Store
        const { userId, by } = yield* caller
        return yield* store.addNote(userId, params.id, payload, by)
      }).pipe(Effect.catchTag('DatabaseError', Effect.die)),
    )
    .handle('addContact', ({ params, payload }) =>
      Effect.gen(function* () {
        const store = yield* Store
        const { userId, by } = yield* caller
        return yield* store.addContact(userId, params.id, payload, by)
      }).pipe(Effect.catchTag('DatabaseError', Effect.die)),
    ),
)

const NotesLive = HttpApiBuilder.group(Api, 'notes', (handlers) =>
  handlers.handle('delete', ({ params }) =>
    Effect.gen(function* () {
      const store = yield* Store
      yield* store.deleteNote(yield* userId, params.id)
    }).pipe(Effect.orDie),
  ),
)

const ContactsLive = HttpApiBuilder.group(Api, 'contacts', (handlers) =>
  handlers.handle('delete', ({ params }) =>
    Effect.gen(function* () {
      const store = yield* Store
      yield* store.deleteContact(yield* userId, params.id)
    }).pipe(Effect.orDie),
  ),
)

const ActivityLive = HttpApiBuilder.group(Api, 'activity', (handlers) =>
  handlers
    .handle('list', ({ query }) =>
      Effect.gen(function* () {
        const store = yield* Store
        return yield* store.listActivity(
          yield* userId,
          { before: query.before, limit: query.limit ?? 50, applicationId: query.applicationId },
          new Date(),
        )
      }).pipe(Effect.orDie),
    )
    .handle('markSeen', () =>
      Effect.gen(function* () {
        const store = yield* Store
        yield* store.markActivitySeen(yield* userId, new Date())
      }).pipe(Effect.orDie),
    )
    .handle('undo', ({ params }) =>
      Effect.gen(function* () {
        const store = yield* Store
        const { userId, by } = yield* caller
        yield* store.undoActivity(userId, params.id, by, new Date())
      }).pipe(Effect.catchTag('DatabaseError', Effect.die)),
    ),
)

const QuestionsLive = HttpApiBuilder.group(Api, 'questions', (handlers) =>
  handlers
    .handle('list', () =>
      Effect.gen(function* () {
        const store = yield* Store
        return yield* store.listQuestions(yield* userId)
      }).pipe(Effect.orDie),
    )
    .handle('answer', ({ params, payload }) =>
      Effect.gen(function* () {
        const store = yield* Store
        const { userId, by } = yield* caller
        return yield* store.answerQuestion(userId, params.id, payload.answer, by.actor)
      }).pipe(
        // The application it was about is gone, so the question went with it.
        Effect.catchTag('ApplicationNotFound', () => Effect.fail(new QuestionNotFound({ id: params.id }))),
        Effect.catchTag('DatabaseError', Effect.die),
      ),
    ),
)

const InterviewsLive = HttpApiBuilder.group(Api, 'interviews', (handlers) =>
  handlers
    .handle('update', ({ params, payload }) =>
      Effect.gen(function* () {
        const store = yield* Store
        const { userId, by } = yield* caller
        yield* store.updateInterview(userId, params.id, payload, by)
      }).pipe(Effect.catchTag('DatabaseError', Effect.die)),
    )
    .handle('delete', ({ params }) =>
      Effect.gen(function* () {
        const store = yield* Store
        yield* store.deleteInterview(yield* userId, params.id)
      }).pipe(Effect.orDie),
    ),
)

const AgentLive = HttpApiBuilder.group(Api, 'agent', (handlers) =>
  handlers
    .handle('status', () => Effect.flatMap(userId, agentStatus).pipe(Effect.orDie))
    .handle('runs', ({ query }) =>
      Effect.gen(function* () {
        const store = yield* Store
        return yield* store.listAgentRuns(yield* userId, { applicationId: query.applicationId, limit: 50 })
      }).pipe(Effect.orDie),
    )
    .handle('run', ({ payload }) =>
      Effect.flatMap(userId, (id) => startAgentJob(id, payload)).pipe(Effect.catchTag('DatabaseError', Effect.die)),
    ),
)

const MailboxLive = HttpApiBuilder.group(Api, 'mailbox', (handlers) =>
  handlers
    .handle('saveLogin', ({ payload }) =>
      Effect.flatMap(userId, (id) => saveImapLogin(id, payload)).pipe(Effect.catchTag('DatabaseError', Effect.die)),
    )
    .handle('start', ({ payload }) =>
      Effect.flatMap(userId, (id) => startMailboxSync(id, payload.startDate)).pipe(Effect.orDie),
    )
    .handle('rescan', () => Effect.flatMap(userId, rescanMailbox).pipe(Effect.orDie))
    .handle('sync', () => Effect.flatMap(userId, syncMailboxNow).pipe(Effect.orDie))
    .handle('import', ({ payload }) =>
      Effect.flatMap(userId, (id) => importMessages(id, payload.messages)).pipe(Effect.orDie),
    )
    .handle('setPaused', ({ payload }) =>
      Effect.flatMap(userId, (id) => setMailboxPaused(id, payload.paused)).pipe(Effect.orDie),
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
  NotesLive,
  ContactsLive,
  ActivityLive,
  QuestionsLive,
  AgentLive,
  MailboxLive,
  TokensLive,
  EventsLive,
)
