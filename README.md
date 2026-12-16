# Callback

A job-hunt tracker you run on your own computer. It reads your mailbox, finds
the jobs you applied to, moves them to Rejected when the rejection arrives,
and adds interview rounds from invites. You can still log and edit
everything by hand. One person, one server, no accounts.

Stack: [TanStack Start](https://tanstack.com/start) served by
[Bun](https://bun.com), [Effect](https://effect.website) on the server,
SQLite via Drizzle, Tailwind v4. IMAP for mail,
[Jev](https://typesafe.ai) by TypeSafe for classifying it. [Oxlint](https://oxc.rs/docs/guide/usage/linter)
(with [Cloudflare's preset](https://github.com/cloudflare/oxlint-config)) and
[Oxfmt](https://oxc.rs/docs/guide/usage/formatter) for linting and formatting.

## Run it

On a Mac or Linux, one command installs it and starts it:

```sh
curl -fsSL https://raw.githubusercontent.com/henrypldev/callback/main/install.sh | bash
```

It downloads the newest version and builds the server into one executable
(with [Bun](https://bun.com), which it installs if you don't have it; the
server itself doesn't need Bun to run). Then it starts the server and
prints its address. Open
that address, and the app walks you through connecting your mailbox. The
server starts again by itself when you log in, and restarts if it crashes.

It also joins your [Tailscale](https://tailscale.com) tailnet as its own
machine, `callback`. The first time, the installer prints a link to approve
that machine; after that, open `https://callback.<your-tailnet>.ts.net` on
any of your devices (see "Reach it from your phone").

Everything lives in `~/.callback`:

| Path                              | What it is                                   |
| --------------------------------- | -------------------------------------------- |
| `~/.callback/config.env`          | Your settings (`callback config` to edit)    |
| `~/.callback/callback.db`         | Your data, one SQLite file                   |
| `~/.callback/bin/callback-server` | The server, one executable                   |
| `~/.callback/web/`                | The web app's files, which the server serves |
| `~/.local/bin/callback`           | The command below                            |

| Command            | What it does                                                       |
| ------------------ | ------------------------------------------------------------------ |
| `callback start`   | Start it now and at every login, or restart it                     |
| `callback stop`    | Stop it, and don't start it at login (data stays)                  |
| `callback status`  | Is it running, and its addresses                                   |
| `callback logs`    | Watch the server and the mailbox sync                              |
| `callback config`  | Edit the settings, then restart                                    |
| `callback backup`  | Copy the database to a dated file next to it, safely while it runs |
| `callback upgrade` | Install the newest version (the same as the install command)       |
| `callback run`     | Run the server in this terminal (what the service runs)            |

On a Mac it runs as a launchd agent (`~/Library/LaunchAgents/local.callback.plist`,
log in `~/Library/Logs/callback.log`). On Linux it runs as a systemd user
service (`~/.config/systemd/user/callback.service`, log in
`~/.callback/callback.log`); run `loginctl enable-linger` once so it keeps
running after you log out. Without either, run `callback run` under your own
service manager. The app applies database migrations whenever it starts, so
an upgrade is just `callback upgrade`.

**One executable.** `tools/build-server.ts` compiles the server with
`bun build --compile`: the HTTP API, MCP, the mailbox sync, the web app's
server rendering and the migrations, plus the Bun runtime. Two pieces needed
help. The SQLite driver picks its native module by platform at run time,
which a bundler can't follow, so the build names this computer's module and
Bun embeds it. The built-in agent runs Claude Code, whose executable is
300 MB; rather than embed it, the server runs the `claude` you installed and
signed in to (`CLAUDE_CODE_PATH` to choose another). The web app's static
files stay a folder next to the executable, so `callback run` is the whole
server.

From a checkout, `./install.sh` installs that checkout instead. Set
`CALLBACK_HOME` or `CALLBACK_BIN_DIR` to install somewhere else.

**Docker** (a NAS, a server): `cp .env.example .env`, fill it in, then
`docker compose up -d`. The data is `data/job-tracker.db` next to
`compose.yaml`, which must be writable by uid 1000, the user the container
runs as.

### Back up

`callback backup` writes `backup-<date>.db` next to your database. Don't copy
the `.db` file with `cp` while the app runs: recent writes live in the
`-wal` file next to it. To restore, `callback stop`, replace
`~/.callback/callback.db` with the backup (and delete any `-wal` and `-shm`
files), then `callback start`.

### Coming from an older version

The installer moves you over by itself, and copies rather than moves, so
the old files stay where they were:

- **The checkout version** (`bun run serve`): it stops the old
  `local.job-tracker` agent and copies `.env` to `config.env` and
  `data/job-tracker.db` to `callback.db`.
- **The Larimar version** (callback-rs): it uses the same folder, settings
  and database, so the installer only replaces its server. The app is then
  on your tailnet under this computer's name, not `callback`.
- **The Postgres version**: in a checkout, run `bun run import:postgres` once
  (Docker must be running, since the old data is in a Docker volume), then
  `./install.sh`. The import starts the old Postgres from its
  `job-tracker_pgdata` volume, copies every row into a new
  `data/job-tracker.db`, and stops Postgres again. It refuses to run if that
  file already exists, so running it twice is safe. Delete the old volume
  once you're happy with `docker volume rm job-tracker_pgdata`.

### Your mailbox (IMAP)

The server reads one mail folder over IMAP, read-only, and never sends,
moves or deletes anything. For Gmail:

1. Turn on 2-Step Verification for your Google account.
2. Create an app password at https://myaccount.google.com/apppasswords.
3. Open the app and enter your email and the 16 letters Google shows
   (spaces are fine) on the first page, or later under **Settings → Inbox**.

The server logs in with them before it saves them, so a wrong password
shows up right away. It keeps the login in the database and never sends
the password back to the app. `IMAP_USER` and `IMAP_PASSWORD` in `config.env`
still work; a login saved in the app wins over them.

Then pick when your job search started, and watch it read
your mail from that date on. It reads the "all mail" folder (Gmail's
`[Gmail]/All Mail`), so archived mail counts too; what you sent, drafts and
the Promotions and Forums tabs are skipped. After the first pass it checks
for new mail every 5 minutes (`SYNC_INTERVAL_MINUTES`).

To read emails again with newer rules, use **Settings → Mailbox → Rescan
from scratch**. It removes the applications found in email and reads the
mailbox again from the start date. Applications you added by hand stay.

Other providers: set `IMAP_HOST` too (Outlook `outlook.office365.com`,
iCloud `imap.mail.me.com` with an app-specific password, Fastmail
`imap.fastmail.com`). Servers without an "all mail" folder read `INBOX`; set
`IMAP_FOLDER` to read another one. Mail from another account can come in
from a Google Takeout `.mbox` file at **Settings → Past emails**.

### The classifier (Jev)

Jev decides what each job email means. Create an API key at
https://console.typesafe.ai/keys and set `TYPESAFE_API_KEY` with `callback config`. Calls
are billed to your TypeSafe account; only emails that pass the job-word
filter are sent.

Without a key, a free keyword heuristic runs instead. It stores job emails
but isn't confident enough to create or move applications on its own.
Settings shows which one is active.

### Reach it from your phone (Tailscale)

The server only listens on `127.0.0.1:3000`, so nothing on your Wi-Fi or the
internet can reach it. Next to it, `callback-tailnet` joins your tailnet as
its own machine, `callback`, and passes requests from the tailnet to the
server. It's [tsnet](https://tailscale.com/kb/1244/tsnet), Tailscale as a
library, so it needs neither the Tailscale app on this computer nor admin
rights. Your phone needs the Tailscale app, signed in to the same tailnet.

On the first start it prints a link to approve the new machine (the
installer and `callback start` show it). To skip that, create an auth key
in the admin console and set `TS_AUTH_KEY` with `callback config`. Its keys
live in `~/.callback/tailnet`. With HTTPS certificates turned on (the admin
console's DNS page) the address is `https://callback.<your-tailnet>.ts.net`;
without them it's `http://`, still encrypted by WireGuard.

| Setting        | Default    | What it does                         |
| -------------- | ---------- | ------------------------------------ |
| `TAILNET`      | `on`       | `off` keeps it on this computer only |
| `TAILNET_NAME` | `callback` | The machine's name on the tailnet    |
| `TS_AUTH_KEY`  |            | Join without approving               |

**Password (recommended).** Set `APP_PASSWORD` with `callback config` and the app asks
for it once per device (sessions last 30 days and renew while you use it).
Without it, anyone who can reach the URL is you. On your own tailnet that's
only your devices, but the password also covers shared tailnets and other
software on your computer that can open the port.

### The built-in agent

Callback has an agent of its own that runs inside the server, so it can do
work for you without any outside AI app. It uses the
[Claude Agent SDK](https://www.npmjs.com/package/@anthropic-ai/claude-agent-sdk).
It needs no API key: it runs as Claude Code signed in on the computer that
runs the server, with your Claude account. To set it up,
[install Claude Code](https://claude.com/claude-code), run `claude` once
and sign in with /login, as the same user that runs the server (with
the installed app, that's you). The installed server runs that `claude`; if
you install it after starting Callback, run `callback restart`. Until then, `GET /api/v1/agent` and
Settings › Agents say Claude isn't signed in, nothing starts on its own, and
starting a job is refused. The server checks again every minute, so signing
in later needs no restart.

| Variable                 | Default                      | What it does                                                                       |
| ------------------------ | ---------------------------- | ---------------------------------------------------------------------------------- |
| `CALLBACK_AGENT_MODEL`   | `claude-opus-5-5`            | The model it uses.                                                                 |
| `CALLBACK_AGENT_MCP_URL` | `http://127.0.0.1:$PORT/mcp` | Where it reaches the tracker. Change it only if the server listens somewhere else. |

It does four jobs:

- **Prep notes.** Reads the application, looks up the job post and the
  company on the web, and adds one prep note: likely topics, questions to
  ask, and which of your notes to use. It starts on its own when a round
  is scheduled, by you, an agent or the inbox, once for each round.
- **Feedback request.** After a rejection that followed two or more
  completed rounds, it drafts a short email that asks for feedback. The
  draft is a prep note named "Draft: ask for feedback".
- **Follow-up.** For an application with no reply for 10 days, it drafts a
  follow-up email as a note and sets a "Follow up" reminder. A daily check
  starts this job. It is off by default.
- **Tidy up.** Fills in missing roles, locations and domains from matched
  emails, and asks you about likely duplicates. It runs only when you start it.

Turn the automatic jobs on or off with `builtinAgent` in your preferences
(`PUT /api/v1/preferences`). You can always start a job
yourself (`POST /api/v1/agent/runs`). It runs one job at a time. The agent
never sends email and never deletes anything. It can search and read the
web, and it can use the tracker's own tools. It uses them through `/mcp` with
a token the server makes for it, so your agent rules apply, and its changes
show in Activity as "Callback". You can undo them there.

**Cost.** Each job counts toward your Claude account's usage. A job stops at
30 turns or $1 of usage (as Claude Code prices it), whichever comes first. Most prep notes cost much less. Each run
records its cost (`GET /api/v1/agent/runs`).

The agent does not need MCP set up. The `/mcp` endpoint below is optional:
use it to connect Claude Code, Claude Desktop or another app as well.

### Connect AI agents (MCP)

The tracker is also an [MCP](https://modelcontextprotocol.io) server at
`/mcp`, so Claude Code, Claude Desktop or any other MCP client can read and
update it: list and search applications, read one in full (interviews,
status history, matched emails), add applications, edit them, change status,
and add or edit interview rounds. Agents can't delete anything.

Every agent needs a token, even without `APP_PASSWORD`. In the app, go to
**Settings → Agents (MCP)**, name the token (say, "Claude Code on my
laptop") and click **Create token**. It's shown once and filled into the
setup above it: pick Claude, Codex or Cursor and copy the command or config.
Revoke it there when you stop using that agent.

**Claude Code**, on any computer on your tailnet:

```sh
claude mcp add --transport http --scope user job-tracker \
  https://your-mac.your-tailnet.ts.net/mcp \
  --header "Authorization: Bearer cbk_…"
```

`claude mcp list` should then show it as connected.

**Claude Desktop.** Its built-in custom connectors connect from Anthropic's
servers, which can't reach your tailnet. Run the connection from your own
computer instead with [`mcp-remote`](https://github.com/geelen/mcp-remote),
a small bridge that needs Node. In **Settings → Developer → Edit Config**
(`claude_desktop_config.json`), add:

```json
{
  "mcpServers": {
    "job-tracker": {
      "command": "npx",
      "args": [
        "-y",
        "mcp-remote",
        "https://your-mac.your-tailnet.ts.net/mcp",
        "--header",
        "Authorization:${TRACKER_TOKEN}"
      ],
      "env": { "TRACKER_TOKEN": "Bearer cbk_…" }
    }
  }
}
```

Then restart Claude Desktop. (The header is split this way because Claude
Desktop on Windows mangles spaces inside `args`.)

**Anything else:** Streamable HTTP at `https://<your tailnet name>/mcp`,
with the header `Authorization: Bearer <token>`.

### The HTTP API

Everything the web app can do is also a JSON API under `/api/v1`, for a
phone app, a script or anything else. The contract is
`packages/contracts/src/api.ts`, and the server serves it as OpenAPI at
`/api/openapi.json`. Dates are ISO 8601 strings.

Programs send `Authorization: Bearer <token>`. A token has an access level:
`agent` tokens (the ones the Agents page makes) can read and edit but not
delete, merge, touch the mailbox or make tokens; `full` tokens can do
anything the web app can. A browser on the same site uses the session
cookie instead (`POST /api/v1/session` with the password), or nothing when
`APP_PASSWORD` isn't set.

`GET /api/v1/events` is a server-sent event stream: one
`data: {"topic":"applications"}` (or `mailbox`, `tokens`) per write, from
any client or the background sync. Events carry no data; refetch on them.

### The phone app

`apps/mobile` is an [Expo](https://expo.dev) app for iPhone and Android that
connects to this server over the HTTP API. In the web app, make a token under
**Settings → Agents** with access **Device: everything**, then enter the
server address and that token in the phone app. See
[`apps/mobile/README.md`](apps/mobile/README.md) to run it on a simulator
(`bunx expo start`).

## Develop

You need Bun 1.4.5+.

```sh
cp .env.example .env
bun run dev
```

Open http://localhost:5173. That installs dependencies, applies migrations
to a separate development database (`data/dev.db`, so it never touches your
real data) and runs Vite with hot reload. The mailbox sync
runs in dev too if `.env` has IMAP settings; set `BACKGROUND_SYNC=off` to
stop it.

| Script                | What it does                                 |
| --------------------- | -------------------------------------------- |
| `bun run dev`         | Everything above                             |
| `bun run dev:app`     | Just the dev server                          |
| `bun run build`       | Production build into `dist/`                |
| `bun run start`       | Run the production build (`apps/server`)     |
| `bun run db:reset`    | Delete the dev database and start a new one  |
| `bun run db:studio`   | Browse the database (Drizzle Studio)         |
| `bun run db:generate` | Write a migration after changing `schema.ts` |

```sh
bun run test   # Vitest; database tests each get a fresh SQLite file in a temp folder
bun run ci     # format check, lint, typecheck, tests
```

| Task       | Command                                                      | Config             |
| ---------- | ------------------------------------------------------------ | ------------------ |
| Format     | `bun run format` (oxfmt, sorts imports and Tailwind classes) | `.oxfmtrc.json`    |
| Lint       | `bun run lint` (oxlint, type-aware via tsrs)                 | `oxlint.config.ts` |
| Type check | `bun run typecheck` (`bun check`)                            | `tsconfig.json`    |
| Test       | `bun run test` (Vitest)                                      | `vitest.config.ts` |

GitHub Actions runs `bun run ci` and a build on every pull request and on
pushes to `main` (`.github/workflows/ci.yml`). The web app's route tree,
`apps/web/src/routeTree.gen.ts`, is generated by `bun run dev` and
`bun run build` but committed, because the app and the type check import it.
After adding or renaming a route, commit the regenerated file; CI fails if
it's out of date.

## Layout

A Bun workspace. Run every command from the repository root: `.env` and
`data/` live there.

```
apps/
  server/                  @job-tracker/server: owns the data, the mail sync and the rules
    src/main.ts            entry with Bun (checkout, Docker): migrate, then serve.ts
    src/bin.ts             entry of the compiled server: embedded migrations, then serve.ts
    src/serve.ts           serves the web build's files and hands the rest to TanStack
    src/migrate.ts         applies migrations/ (on start, and `bun run db:migrate`)
    src/api/               the /api/v1 HTTP API: auth middleware, handlers, web handler
    src/operations.ts      operations with a rule attached, shared by the API, the UI and MCP
    src/mailbox.ts         start, rescan, sync now and .mbox import
    src/changes.ts         the change feed behind /api/v1/events (a Store decorator)
    src/mcp/               the /mcp endpoint: bearer-token auth and the agent tools
    src/agent/             the built-in agent: job queue worker, triggers, prompts, Agent SDK runner
    src/config.ts          everything read from the environment
    src/runtime.ts         one ManagedRuntime for the process; runServer() bridges to promises
    src/background.ts      the mailbox sync loop
    src/auth/              the owner account, sessions, token hashing
    src/errors.ts          typed errors
    src/store/             Store service, the SQLite adapter (sqlite/), shared contract tests
    src/classifier/        EmailClassifier service: heuristic and Jev (TypeSafe API)
    src/ingest.ts          email → classify → plan → store (one transaction)
    src/mail/              MailProvider seam, IMAP client, sync step
    migrations/            SQL generated by drizzle-kit
    scripts/               import-postgres (one-time move off Postgres)
  web/                     @job-tracker/web: the TanStack Start app
    src/server.ts          TanStack server entry; starts the background sync and the agent, routes /api and /mcp
    src/lib/api.ts         the typed API client every page uses (in-process during server rendering)
    src/routes/            pages (file-based routing)
    src/components/
  mobile/                  @job-tracker/mobile: the Expo app (iPhone, Android), a client of the HTTP API
    src/app/               screens (Expo Router); src/lib the API client and live events; src/ui the kit
packages/
  contracts/               @job-tracker/contracts: the HTTP API, its models (Effect Schemas) and errors
  domain/                  @job-tracker/domain: pure types + rules (status machine, email → plan,
                           job-mail filter, MIME and .mbox parsing), no I/O; shared by server and clients
install.sh                 one-command install and upgrade into ~/.callback
tools/callback             the `callback` command: launchd or systemd service, logs, backups
tailnet/                   callback-tailnet (Go, tsnet): the `callback` machine on your tailnet
tools/build-server.ts      compiles apps/server/src/bin.ts into ~/.callback/bin/callback-server
```

Packages import each other by name (`@job-tracker/server/store/index`);
inside the web app, `~/` is `apps/web/src/`. The web app reads and writes
only through the HTTP API, like any other client.

## Design notes

**Self-hosted, single user.** The whole thing is one process and one
database on your computer. There's one account (the owner), created on
first use; with `APP_PASSWORD` you sign in to it, without one you simply are
it. Data rows still carry `user_id` and every Store method filters on it, so
adding people back later would be an auth change, not a data migration.

**Security comes from the network first.** The port is bound to 127.0.0.1,
so only this computer can connect; the tailnet node extends that to your
tailnet over WireGuard, with HTTPS on top. Nothing is exposed to the
internet, so there's no public login page to attack. `APP_PASSWORD` is the
second layer. The API refuses browser requests marked as cross-site
(`Sec-Fetch-Site`, or a foreign `Origin`), so a web page you visit can't
drive the app from your browser, password or not.

**Agents get their own door.** `/mcp` sits beside the web app in the same
process and reuses the same Store and rules (`apps/server/src/operations.ts`), so an
agent's status change is logged like yours. It doesn't use the session
cookie: MCP clients can't do a browser sign-in, so each agent gets a bearer
token, stored as a SHA-256 hash and revocable on its own. It's required
even without `APP_PASSWORD`, because an agent is a program that may keep
running somewhere you've forgotten. The tool set leaves out deletes on
purpose: agents read third-party email text that can try to steer them, so
the worst a confused agent can do is an edit you can see and undo. The
endpoint is stateless (each request builds a fresh MCP server bound to the
token's owner), so restarts and proxies don't break clients.

**IMAP instead of forwarding or the Gmail API.** Forwarding needs a public
address to receive mail, which a tailnet-only server doesn't have. The
Gmail API needs a Google OAuth app, and reading mail is a restricted scope
(verification, a paid security review, or a 7-day token expiry in testing
mode). IMAP is an outbound connection with an app password: nothing to
verify, nothing that expires, and it works with any provider.

**UID-based sync.** IMAP numbers each message in a folder with a UID that
only grows. The mailbox row keeps the last UID processed; each step asks
for the ones after it, oldest first, in batches of 25, and saves progress
after each batch. The first run asks for everything since the start date
instead. Oldest-first matters: the confirmation creates the application
before the rejection closes it. If the server renumbers the folder
(`UIDVALIDITY` changes), it rescans from the start date. Every email is
keyed by its Message-ID, so a rescan, a crash mid-batch, or the same email
arriving from an `.mbox` import never double-counts.

**Cheap classification.** Gmail pre-filters on the server (skips
Promotions, Social, Forums), and anything without a job word or an
applicant-tracking-system sender is dropped before it reaches the
classifier (`looksJobRelated`).

**A loop, not a cron.** With one mailbox and one server, a timer in the
server process is the whole scheduler (`apps/server/src/background.ts`). A lease on
the mailbox row still means only one sync step runs at a time, so "Check
for new email" and the loop can't process the same mail.

**SQLite, not Postgres.** This is personal software: one person, one
process. SQLite runs inside that process and keeps everything in one file,
so there's no database server to run, upgrade or connect to, a backup is
one command, and the tests need no Docker. WAL mode lets a backup or the
`sqlite3` shell read while the app writes. The cost is that SQLite has one
writer at a time and the driver is synchronous: a statement waiting for the
lock would block the JavaScript thread, so the transaction holding it could
never commit. The store therefore queues its operations behind one
in-process lock (an Effect `Semaphore`). Each takes about a millisecond.

**One runtime per process.** The server is long-running, so the Effect
layers (and the open database) are built once in a `ManagedRuntime` and
shared by every request and the sync loop.

**One API, every client a client.** The web app, a phone app and scripts
all use the same HTTP API, described once in `packages/contracts` with
Effect `HttpApi`. The web app calls it through the typed client that
contract generates (`apps/web/src/lib/api.ts`): a `fetch` in the browser,
and a direct call into the handler during server rendering, so the first
page load makes no network hop. The browser bundle never imports server
code.

**Effect on the server, plain React on the client.** Server code is written
as Effect programs that ask for _services_ (`yield* Store`,
`yield* EmailClassifier`, `yield* MailProvider`) instead of importing
implementations. Which implementation you get is decided by _layers_
(`apps/server/src/runtime.ts`). Two payoffs: errors are part of the type
(`DatabaseError | ApplicationNotFound`), and tests swap in fakes with
`Effect.provide(fakeLayer)` and no mocking library.

**Bring your own database.** Nothing outside `apps/server/src/store/sqlite` knows about
SQLite. To add Postgres, MySQL or anything else: implement the `Store`
interface as a Layer, choose it in `store/index.ts`, and run
`storeContract()` from `store/contract.ts` against it.

**Text columns, not enums.** Statuses are `text` typed by Drizzle and
validated by Schema, so adding or renaming a value never needs a migration.

**Status history.** `status_events` is append-only. It powers the timeline,
makes automatic (email-driven) changes auditable and undoable, and is what
the "ask for feedback after a late-stage rejection" feature will key off
(`shouldRequestFeedback` in `packages/domain/src/status.ts`).

**Classification with Jev.** Jev (TypeSafe) is a classifier, not a chatbot:
it takes a `state` and named questions with fixed answer types and returns
probabilities. We ask two `choice` questions in one call: what the email
means (confirmation, invite, rejection, offer, other) and which open
application it's about, over TypeSafe's API (`/v1/systemone`). A failed
call fails the sync step, which retries later, rather than falling back to the heuristic mid-run: a heuristic guess
would be stored and never re-classified. Only classifications above
`AUTO_APPLY_CONFIDENCE` change a status automatically.
