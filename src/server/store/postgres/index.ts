import { and, asc, desc, eq, inArray, max } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/node-postgres'
import type { NodePgDatabase } from 'drizzle-orm/node-postgres'
import { Effect, Layer, Schema } from 'effect'
import { Client } from 'pg'

import { ApplicationNotFound, DatabaseError } from '../../errors'
import { Store } from '../Store'
import type { StatusChange, StoreShape } from '../Store'
import { applications, emails, interviews, schema, statusEvents } from './schema'

type Db = NodePgDatabase<typeof schema>
type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]

/** Bridges a Drizzle promise into Effect: any thrown error becomes a typed DatabaseError. */
const query = <A>(run: () => Promise<A>) =>
  Effect.tryPromise({ try: run, catch: (cause) => new DatabaseError({ cause }) })

/**
 * Same, for transactions that may throw ApplicationNotFound on purpose
 * (throwing is how you abort a Drizzle transaction); that one stays typed.
 */
const txQuery = <A>(run: () => Promise<A>) =>
  Effect.tryPromise({
    try: run,
    catch: (cause) => (Schema.is(ApplicationNotFound)(cause) ? cause : new DatabaseError({ cause })),
  })

/** `INSERT … RETURNING` yields one row; make that explicit instead of `rows[0]!`. */
function single<T>(rows: Array<T>): T {
  const [row] = rows
  if (row === undefined) {
    throw new Error('Expected a row to be returned')
  }
  return row
}

async function changeStatusIn(tx: Tx, change: StatusChange) {
  // FOR UPDATE locks the row so two concurrent changes (you click
  // "Rejected" while email sync processes a rejection) can't both read the
  // old status and log duplicate events.
  const [current] = await tx
    .select({ status: applications.status })
    .from(applications)
    .where(eq(applications.id, change.applicationId))
    .for('update')
  if (!current) {
    throw new ApplicationNotFound({ id: change.applicationId })
  }
  if (current.status === change.to) {
    return null
  }
  await tx
    .update(applications)
    .set({ status: change.to, lastActivityAt: new Date() })
    .where(eq(applications.id, change.applicationId))
  await tx.insert(statusEvents).values({
    applicationId: change.applicationId,
    fromStatus: current.status,
    toStatus: change.to,
    source: change.source,
    emailId: change.emailId ?? null,
  })
  return { from: current.status }
}

/** Store implementation over a Drizzle Postgres handle. Exported for tests. */
export function makePostgresStore(db: Db): StoreShape {
  return {
    listApplications: () =>
      query(() =>
        db.query.applications.findMany({
          orderBy: [desc(applications.lastActivityAt)],
          with: { interviews: { columns: { id: true, outcome: true } } },
        }),
      ),

    listOpenApplications: () =>
      query(() =>
        db
          .select()
          .from(applications)
          .where(inArray(applications.status, ['applied', 'interviewing', 'offer'])),
      ),

    getApplication: (id) =>
      query(() =>
        db.query.applications.findFirst({
          where: eq(applications.id, id),
          with: {
            interviews: { orderBy: [asc(interviews.round)] },
            emails: { orderBy: [desc(emails.receivedAt)] },
            statusEvents: { orderBy: [desc(statusEvents.createdAt)] },
          },
        }),
      ).pipe(Effect.flatMap((app) => (app ? Effect.succeed(app) : Effect.fail(new ApplicationNotFound({ id }))))),

    createApplication: (input) =>
      query(() =>
        db.transaction(async (tx) => {
          const app = single(await tx.insert(applications).values(input).returning())
          await tx.insert(statusEvents).values({
            applicationId: app.id,
            fromStatus: null,
            toStatus: app.status,
            source: 'manual',
          })
          return app
        }),
      ),

    updateApplication: (id, patch) =>
      query(() =>
        db
          .update(applications)
          .set({ ...patch, lastActivityAt: new Date() })
          .where(eq(applications.id, id)),
      ).pipe(Effect.asVoid),

    deleteApplication: (id) => query(() => db.delete(applications).where(eq(applications.id, id))).pipe(Effect.asVoid),

    changeStatus: (change) => txQuery(() => db.transaction((tx) => changeStatusIn(tx, change))),

    addInterview: (input) =>
      txQuery(() =>
        db.transaction(async (tx) => {
          // Lock the parent so two "add round" clicks can't both get round N.
          const [parent] = await tx
            .select({ id: applications.id })
            .from(applications)
            .where(eq(applications.id, input.applicationId))
            .for('update')
          if (!parent) {
            throw new ApplicationNotFound({ id: input.applicationId })
          }
          const [row] = await tx
            .select({ maxRound: max(interviews.round) })
            .from(interviews)
            .where(eq(interviews.applicationId, input.applicationId))
          const interview = single(
            await tx
              .insert(interviews)
              .values({ ...input, round: (row?.maxRound ?? 0) + 1 })
              .returning(),
          )
          await tx
            .update(applications)
            .set({ lastActivityAt: new Date() })
            .where(eq(applications.id, input.applicationId))
          return interview
        }),
      ),

    updateInterview: (id, patch) =>
      query(() => db.update(interviews).set(patch).where(eq(interviews.id, id))).pipe(Effect.asVoid),

    deleteInterview: (id) => query(() => db.delete(interviews).where(eq(interviews.id, id))).pipe(Effect.asVoid),

    findEmail: (provider, providerMessageId) =>
      query(() =>
        db.query.emails.findFirst({
          where: and(eq(emails.provider, provider), eq(emails.providerMessageId, providerMessageId)),
        }),
      ).pipe(Effect.map((row) => row ?? null)),

    recordEmail: (email, statusChange) =>
      txQuery(() =>
        db.transaction(async (tx) => {
          const row = single(await tx.insert(emails).values(email).returning())
          if (statusChange) {
            await changeStatusIn(tx, { ...statusChange, emailId: row.id })
          }
          return row
        }),
      ),
  }
}

/**
 * Layer that provides `Store` backed by any Postgres.
 *
 * `acquireRelease` ties the connection to the Layer's scope: it's opened
 * when the layer is built and closed when the program using it finishes,
 * success or failure. We build this layer once per request (see
 * ../../runtime.ts) because Workers can't keep sockets open between
 * requests. On Cloudflare the connection string points at Hyperdrive, which
 * keeps the real pool to PlanetScale warm, so per-request connects are cheap.
 */
export const PostgresStoreLayer = (connectionString: string) =>
  Layer.effect(
    Store,
    Effect.gen(function* () {
      const client = yield* Effect.acquireRelease(
        Effect.tryPromise({
          try: async () => {
            const c = new Client({ connectionString })
            await c.connect()
            return c
          },
          catch: (cause) => new DatabaseError({ cause }),
        }),
        (c) => Effect.promise(() => c.end()).pipe(Effect.ignore),
      )
      return Store.of(makePostgresStore(drizzle(client, { schema })))
    }),
  )
