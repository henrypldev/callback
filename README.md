# Callback (placeholder name)

A job-hunt tracker. Forward your job emails to your own tracker address and
it finds the jobs you applied to, moves them to Rejected when the rejection
arrives, and adds interview rounds from invites. Past emails come in from a
Google Takeout export. You can still log and edit everything by hand.

Stack: [TanStack Start](https://tanstack.com/start) on Cloudflare Workers,
[Effect](https://effect.website) on the server, Postgres via Drizzle,
Tailwind v4. [Bun](https://bun.com) for packages and type checking,
[Oxlint](https://oxc.rs/docs/guide/usage/linter) (with
[Cloudflare's preset](https://github.com/cloudflare/oxlint-config)) and
[Oxfmt](https://oxc.rs/docs/guide/usage/formatter) for linting and formatting.

## Run it locally

You need Bun 1.4.5+, Node 22.18+ and Docker (Docker Desktop, OrbStack or
Colima) running.

```sh
bun run dev
```

Open http://localhost:5173 and pick **Continue as local developer** (only
offered by `vite dev`), or set up Clerk or Google below to try a real
sign-in. That one script installs dependencies, starts
Postgres in Docker (`compose.yaml`), waits until it's healthy, applies
migrations, then runs the dev server on your machine with hot reload. Data
persists between runs.

| Script               | What it does                                              |
| -------------------- | --------------------------------------------------------- |
| `bun run dev`        | Everything above                                          |
| `bun run dev:app`    | Just the dev server, for when Postgres is already running |
| `bun run dev:docker` | Run the app in a container too (only Docker needed)       |
| `bun run db:down`    | Stop Postgres                                             |
| `bun run db:reset`   | Stop Postgres and delete its data                         |
| `bun run db:studio`  | Browse the database (Drizzle Studio)                      |

Postgres listens on `localhost:5432` (user/password `postgres`/`postgres`,
database `job_tracker`). Already running your own Postgres on 5432? Stop it,
or skip Docker: point `CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE`
and `DATABASE_URL` at yours and use `bun run db:migrate && bun run dev:app`.

```sh
bun run test                                  # unit tests (Vitest)
TEST_DATABASE_URL=postgres://… bun run test   # + store contract & ingest tests on real Postgres
bun run ci                                    # format check, lint, typecheck, tests
```

| Task       | Command                                                      | Config             |
| ---------- | ------------------------------------------------------------ | ------------------ |
| Format     | `bun run format` (oxfmt, sorts imports and Tailwind classes) | `.oxfmtrc.json`    |
| Lint       | `bun run lint` (oxlint, type-aware via tsrs)                 | `oxlint.config.ts` |
| Type check | `bun run typecheck` (`bun check`)                            | `tsconfig.json`    |
| Test       | `bun run test` (Vitest)                                      | `vitest.config.ts` |

```sh
bun run build
```

## Email forwarding

Everyone gets an address like `k7m2p9xq4rtw@inbox.example.com`. Gmail (or any
mail provider) forwards job emails there, and a Cloudflare Email Worker reads
them. No inbox access, no Google review: the person decides what leaves their
inbox with a filter.

Set it up on a domain whose DNS is on Cloudflare (a subdomain is fine):

1. Cloudflare dashboard → your domain → **Email → Email Routing** → enable it
   for the subdomain you'll use (e.g. `inbox.example.com`). Cloudflare adds
   the MX and SPF records.
2. **Routing rules → Catch-all address → Send to a Worker →** `job-tracker`.
3. Set `INBOUND_EMAIL_DOMAIN` in `wrangler.jsonc` to that subdomain and deploy.

Locally, put `INBOUND_EMAIL_DOMAIN=inbox.test` in `.dev.vars` and post raw
emails to the Worker's `email()` handler while `bun run dev` runs:

```sh
curl -X POST "http://localhost:5173/cdn-cgi/handler/email?from=you@gmail.com&to=<token>@inbox.test" \
  --data-binary @message.eml
```

### How it works

- **Address**: a random 12-character token per person (`inboxes` table).
  Anyone who knows it can email your tracker, so it's long enough to be
  unguessable, and Settings → **Get a new address** retires a leaked one
  (mail to the old one bounces).
- **Onboarding** is one page with two Gmail tasks that tick themselves off:
  add the address as a forwarding address, then import a ready-made filter
  file (`gmailFilterXml`: the job keywords plus "forward to your address").
- **Email Worker** (`src/server.ts` → `server/inbound/receive.ts`): parse with
  postal-mime, look the token up, then:
  - Gmail's _forwarding confirmation_ (from `forwarding-noreply@google.com`):
    the Worker opens its link itself, which confirms the address, so nobody
    copies a code. If Google doesn't accept that, onboarding shows the code.
  - A manual forward (`Fwd:` with a quoted header block) is unwrapped, so the
    original sender and date count, not yours.
  - Everything else goes through the same pipeline as the Gmail API sync:
    classify, plan, store (see below).
- **Retries are safe**: if processing fails, the Worker throws, Cloudflare
  answers the sending server with a temporary error, and it retries later.
  The email's `Message-ID` is its key in the database, so a retry (or the same
  email arriving by forward and again by import) is stored once.
- **Past emails** are optional: `/import` (linked from the home page and
  Settings) imports a Google Takeout
  `.mbox`. The browser streams the file (it can be gigabytes), skips Spam,
  Sent and Promotions using Takeout's `X-Gmail-Labels` header, keeps
  job-looking emails from the chosen date on, sorts them oldest first and
  sends them in small batches (`src/lib/mbox.ts`).
- **What gets forwarded** is the person's choice: a Gmail filter built from
  the same keyword list the importer uses (`domain/inbound.ts`), or all mail.
  Either way, only job emails are stored, and only sender, subject and preview.

## Sign-in

The server picks one sign-in provider from the secrets it has
(`signInProvider()` in `src/server/config.ts`):

| Secrets set                                  | Sign-in                                        |
| -------------------------------------------- | ---------------------------------------------- |
| `CLERK_SECRET_KEY` + `CLERK_PUBLISHABLE_KEY` | Clerk (the hosted app uses this)               |
| `GOOGLE_CLIENT_ID` + `GOOGLE_CLIENT_SECRET`  | Google OAuth, sessions in Postgres (self-host) |
| neither                                      | Local developer button, `vite dev` only        |

Whichever runs it, the app only needs a stable id and a verified email.
People are keyed by `users.auth_subject` (`clerk:user_…` or
`google:<sub>`); someone new with the email of an existing account is linked
to it, so switching providers keeps everyone's data.

**Clerk.** Create an application at [dashboard.clerk.com](https://dashboard.clerk.com)
(turn on Google and email sign-in), then put its keys in `.dev.vars` for dev
and as secrets in production:

```sh
npx wrangler secret put CLERK_SECRET_KEY
npx wrangler secret put CLERK_PUBLISHABLE_KEY
```

Clerk owns the session cookie, so sign-out goes through Clerk and the
`sessions` table goes unused. `src/start.ts` adds Clerk's middleware only when
these keys exist.

## Google sign-in and the optional Gmail API sync

Without Clerk, sign-in uses a Google OAuth client that you create. The same client can also
read Gmail directly (the original intake path), which is **off by default**:
set `GMAIL_API_SYNC` to `"on"` in `wrangler.jsonc` to offer it. It makes
sense for self-hosters on a Workspace _Internal_ app, or for yourself in
_Testing_ mode. For everyone else, use forwarding (above).

1. In [Google Cloud Console](https://console.cloud.google.com/), create a
   project (and, for the Gmail API sync only, **APIs & Services → Library →
   Gmail API → Enable**).
2. **Google Auth Platform → Branding**: app name, support email. **Audience**:
   External (or Internal if everyone is in your Google Workspace). While the
   app is in _Testing_, add yourself under **Test users**. **Data access**:
   add the scopes `openid`, `.../auth/userinfo.email`, `.../auth/userinfo.profile`
   and `.../auth/gmail.readonly`.
3. **Clients → Create client → Web application**. Authorized redirect URIs:
   `http://localhost:5173/auth/google/callback` for dev and
   `https://<your domain>/auth/google/callback` for production.
4. Put the client id and secret, and a fresh encryption key, in `.dev.vars`
   (see `.dev.vars.example`) for dev, and as secrets in production:

   ```sh
   npx wrangler secret put GOOGLE_CLIENT_ID
   npx wrangler secret put GOOGLE_CLIENT_SECRET
   openssl rand -base64 32 | npx wrangler secret put TOKEN_ENCRYPTION_KEY
   ```

   Keep `TOKEN_ENCRYPTION_KEY` safe: lose it and every connected inbox has to
   reconnect (the app asks people to, it doesn't break).

**Know before you rely on it.** `gmail.readonly` is a Google _restricted_
scope. In _Testing_, Google expires refresh tokens after 7 days, so sync
stops weekly until you reconnect (Settings shows a Reconnect button).
Publishing the app to _In production_ lifts that, but for restricted scopes
Google then requires app verification plus a yearly third-party security
assessment (CASA) before strangers can connect, and caps unverified apps at
100 users. A Workspace _Internal_ app avoids both for people in your own
organization.

### How the Gmail API sync works

- **Sign in** asks only for `openid email profile`. **Connect Gmail** is a
  second consent in onboarding that adds `gmail.readonly` with offline
  access, so Google returns a refresh token for background sync.
- **Onboarding** (when `GMAIL_API_SYNC` is on, via "Connect Gmail with Google
  sign-in instead"): connect Gmail → pick the date your search started → the
  page runs sync steps back to back and shows progress. You can leave; the
  cron finishes the backfill.
- **Sync** (`src/server/mail/sync.ts`) walks forward in time from that date
  in adaptive windows (Gmail search with `after:`/`before:`), oldest email
  first, so a confirmation creates the application before the rejection
  closes it. The cursor is saved after each window. Once it reaches "now",
  the same walk keeps you up to date: a Cron Trigger runs every minute,
  stepping mailboxes that are behind and checking caught-up ones every 10
  minutes.
- **Each email** is classified (heuristic or Jev), then
  `domain/emailPlan.ts` decides: attach it to an application (same thread,
  classifier match, or same company), create an application it reveals, or
  drop it. Only job emails are stored, and only sender, subject and preview.

## Deploy (Cloudflare + PlanetScale Postgres)

```sh
npx wrangler hyperdrive create job-tracker --connection-string="<PlanetScale Postgres URL>"
# paste the returned id into wrangler.jsonc → hyperdrive[0].id
DATABASE_URL="<PlanetScale URL>" bun run db:migrate
# Email Routing and sign-in secrets: see "Email forwarding" and "Sign-in" above
bun run deploy
```

The Cron Trigger in `wrangler.jsonc` deploys with the Worker and only does
work when `GMAIL_API_SYNC` is on. On the Workers
free plan keep `SYNC_STEPS_PER_RUN` at 1 (each step makes up to ~30 requests
to Google; free Workers get 50 per run). On a paid plan raise it to sync more
mailboxes per minute. Trigger the cron locally while `bun run dev` runs:

```sh
curl -X POST "http://localhost:5173/cdn-cgi/local/explorer/api/local/scheduled?worker=job-tracker" \
  -H 'content-type: application/json' -d '{"cron":"* * * * *"}'
```

Not on Cloudflare's Hyperdrive? Remove the `hyperdrive` block and set a
`DATABASE_URL` secret (`wrangler secret put DATABASE_URL`) instead.

## Layout

```
src/
  domain/            pure types + rules (status machine, email → plan), no I/O
  server/
    applications.ts  TanStack server functions (the RPC layer the UI calls)
    account.ts       server functions for viewer, onboarding, Gmail connection
    runtime.ts       runServer(): provides Effect layers per request
    auth/            Google OAuth (PKCE), sessions, token encryption
    errors.ts        typed errors
    store/           Store service + adapters (postgres/), shared contract tests
    classifier/      EmailClassifier service: heuristic (default) and Jev
    ingest.ts        email → classify → plan → store (one transaction)
    mail/            MailProvider seam, Gmail client, sync walk
  server.ts          Worker entry: TanStack fetch + cron `scheduled` handler
  routes/            pages (file-based routing)
  components/
migrations/postgres  SQL generated by drizzle-kit
```

## Design notes

**Server functions instead of an API.** `createServerFn` lets the UI call
server code like a normal async function. The TanStack compiler swaps the
body for a `fetch` in the browser bundle, so the database driver never ships
to the client. Each one validates its input with an Effect Schema on the
server.

**Effect on the server, plain React on the client.** Server code is written
as Effect programs that ask for _services_ (`yield* Store`,
`yield* EmailClassifier`) instead of importing implementations. Which
implementation you get is decided by _layers_ provided at the edge
(`runServer` in `src/server/runtime.ts`). Two payoffs: errors are part of
the type (`DatabaseError | ApplicationNotFound`), and tests swap in fakes
with `Effect.provide(fakeLayer)` and no mocking library.

**Per-request layers.** A Worker can't keep a socket open between requests,
so `runServer` builds the layers, runs the program, and tears them down
(closing the DB connection) every time. On a Node server you'd build one
`ManagedRuntime` at startup and share a pool instead.

**Bring your own database.** Nothing outside `store/postgres` knows about
Postgres. To add SQLite, MySQL or anything else: implement the `Store`
interface as a Layer, add a branch in `store/index.ts`, and run
`storeContract()` from `store/contract.ts` against it. The default adapter
works with any Postgres (PlanetScale, Neon, Supabase, RDS, local).

**Hyperdrive.** Opening a Postgres connection costs several round trips
(TCP, TLS, auth). Hyperdrive is a Cloudflare-run pool that sits near the
Worker and keeps warm connections to the real database, so "connect per
request" is a short hop. It's exposed as a _binding_: a typed object
(`env.HYPERDRIVE`) injected by the runtime, declared in `wrangler.jsonc`,
with no credentials in code.

**Text columns, not Postgres enums.** Statuses are `text` typed by Drizzle
and validated by Schema. Postgres `ENUM` types can't easily drop or rename
values, which would make every vocabulary change a painful migration.

**Status history.** `status_events` is append-only. It powers the timeline,
makes automatic (email-driven) changes auditable and undoable, and is what
the "ask for feedback after a late-stage rejection" feature will key off
(`shouldRequestFeedback` in `domain/status.ts`).

**Accounts and isolation.** Every row a person owns carries `user_id` (or
hangs off an application that does), and every Store method takes the user
id and filters on it. Someone else's id behaves exactly like a missing one,
so a guessed UUID in a URL leaks nothing. Sessions are random tokens in an
HttpOnly, SameSite=Lax cookie; the database stores only their SHA-256.

**Encrypted Gmail tokens.** A refresh token is a long-lived key to an inbox,
so it's sealed with AES-256-GCM before it reaches Postgres
(`auth/crypto.ts`), bound to its owner's id. A leaked database or backup is
useless without `TOKEN_ENCRYPTION_KEY`, which lives only in Worker secrets.

**Idempotent, crash-safe sync.** A lease on the mailbox row lets one sync
step run at a time (the onboarding page and the cron can't double-process).
Progress is saved per window, a crash replays at most one window, and
replays are harmless: stored message ids are skipped, and the email insert
is `ON CONFLICT DO NOTHING` inside the same transaction that changes the
status.

**Classification with Jev.** [Jev](https://developers.cloudflare.com/ai/models/typesafe/jev/)
(TypeSafe) is a classifier, not a chatbot: it takes a `state` and named
questions with fixed answer types and returns probabilities. We ask two
`choice` questions in one call: what the email means (confirmation, invite,
rejection, offer, other) and which open application it's about. It runs
through the Workers AI binding (`env.AI`), so there's no API key. Set the
`CLASSIFIER` var to `jev` to turn it on; the free keyword heuristic is the
default so local dev and self-hosting need no Cloudflare account. Only
classifications above `AUTO_APPLY_CONFIDENCE` change a status automatically;
the rest are stored for review.
