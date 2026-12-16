# Callback on Exact

The tracker's phone app written with [Exact](https://exact.expo.dev). It sits
beside the Expo app: both are kept, and both talk only to the HTTP API
(`/api/v1`) with a device token, like any other client. It does what the web
app does, laid out for a phone.

## What it does

Four tabs, laid out after the Callback v0.5 mobile design. Every screen reads
the server's own data; nothing is made up on the phone.

| Screen | What it shows and does |
| --- | --- |
| Home | Greeting and a one-line summary; "N things need you" (open questions, each with Review); onboarding and inbox-progress cards; Coming up (rounds and follow-ups); Today (the day's activity, unread ones dotted). Before connecting, a welcome screen with Connect |
| Review | A sheet for one question: the email it came from, the quote with the deciding words highlighted, how sure the asker is, Open the application, and Yes / No (`POST /questions/:id/answer`) |
| Applications | Search, filter chips with counts (All, Talking, Offer, Applied, Closed), the pipeline in groups, each row with its next step ("no reply in 20 days", "needs you") |
| Application | Status, open questions, next interview, follow-up (set, change, clear), "Ask Callback" jobs and the last run, prep notes by author, people, history with actors, emails, rounds, details (salary), notes, and for a Device token Delete, Merge and the duplicate hint |
| Activity | Who-filter chips (Everyone, Inbox, each agent, You), days as sections; a row opens to why (the quote, the sender) with Undo, Open email and Open application. A refused undo says why. Leaving the tab marks it seen |
| Agents | Built in: Callback's status, its switches and "Tidy up now", recent runs. Connected agent tokens with a live dot and Revoke. What agents can do (switches, and the confidence below which they ask). Where to ask when unsure. The MCP address with Copy, and a link to make a token |
| Settings | Mailbox (enter your email and app password; the server tries them before saving), start date, check now, rescan, import a Takeout `.mbox`, what the inbox tracks, the server and token, and Tokens (agent or device, for Claude, ChatGPT or another client) |

The tab bar shows the open question count on Home and the unread count on
Activity. Live updates: the app follows `GET /api/v1/events`, and every screen
asks again when the server says something changed. If the feed ends (Wi-Fi, a
server restart), a quiet "Reconnecting…" shows, the feed reopens after 1, 2,
4, 8 then every 10 s, and the screens ask again once it is back.

An agent token can read and edit. Delete, merge, the mailbox and tokens need a
Device token (`full`); the app finds out which it has by asking for the token
list, and hides what a 403 would refuse. This device's own token has no Revoke
button, so the phone can't lock itself out. Disconnect forgets it.

Differences from the web app, all on purpose:

- Dates are shown in the phone's time zone, with the zone's offset from Exact
  (the data module has no clock or locale of its own).
- "Last month / 3 / 6 months" in the start-date sheet are 30, 91 and 183 days,
  not calendar months.
- The `.mbox` is read on the phone in 1 MiB ranges, but a pick is first copied
  into the app's storage by Exact. A Takeout export of a whole mailbox (many
  gigabytes) is better imported from the web app; pick an Inbox-only export
  here. The result shows when the import finishes, with no progress bar.
- The look is the platform's: Exact draws grouped lists, controls and the
  accent from the host. `app.forma` sets the accent, the live green, the
  "needs you" amber, the quote highlight and the solid tile colors. Inter and
  the design's gradient tiles aren't expressible in Contract, so they are left
  out. The filters are wrapping chips, not a segmented control, because a
  segmented control spills at the largest text size.
- The design's "Connect Gmail / Outlook" is an email and app password sheet
  under Settings → Mailbox. It is the server's one login, the same the web app
  sets, not one per phone.

## Files

- `app.contract`: the view, in Exact's own UI language. One `routes` tree with
  four tabs: Home (Connect, Review, Settings with Start date and Import),
  Applications (New, the detail and its sheets), Activity, Agents (Tokens).
- `app.forma`: the brand tokens.
- `app.ts`: the data module. Plain `fetch` to the API; the token lives in
  Exact's secret store (the Keychain on iOS, Keystore-wrapped on Android,
  `localStorage` on the web build). It can't use `Date.now`, timers or
  `@job-tracker/contracts`, so it parses the JSON by hand.
- `mbox.ts`: the Takeout reader (splitting, header peek, `postal-mime`).
- `app.json`: the manifest.
- `tools/drive.cjs`, `tools/layers.cjs`: a Playwright script that drives the web
  build at 390x844 against a real server and checks the server's state after
  each action. `tools/fixtures/takeout.mbox` is its import file.
- `tools/reconnect.cjs`: the same, for the feed: kills and restarts the server under the
  open app and checks the app catches up. `app.test.contract` with `tools/feed-test.mjs`
  (`CHROME=… bun tools/feed-test.mjs`) tests the reopen against `tools/feed-peer.mjs`.
- `screens.test.contract`: Exact tests for Home and Review, an agent's
  question, Applications, Activity, Agents and the welcome screen, with every
  source answered in the file.
- `tools/design.cjs`: drives the v0.5 screens against a server seeded by
  `tools/seed-demo.ts` (answer a question, undo a change, filter Activity,
  flip a rule, open an application) and saves a screenshot of each screen.

It is outside the Bun workspace on purpose: Exact apps carry their own
toolchain and aren't an npm package.

## Run it

1. Clone Exact beside this repository (`git clone https://github.com/expo/exact.git`
   next to `job-tracker/`), or set `EXACT=<path to the checkout>`. It needs
   Bun 1.4.2 or later.
2. From this folder:
   ```sh
   bun install                                          # postal-mime
   bun exact.mjs --help                                 # links .exact/checkout
   bun .exact/checkout/scripts/exact.mjs setup --platform web
   bun exact.mjs web                                    # a URL for the browser
   bun exact.mjs ios --run                              # on a Mac: the iOS simulator
   ```
3. On the tracker's Agents page, open it at your tailnet address and make a
   token with **Device** access: the page shows a QR code. In the app, tap
   Connect, then **Scan QR Code** (iOS and Android; it needs the camera). Or
   type the server address (your tailnet name, such as
   `https://your-mac.tailnet.ts.net`) and the token. The code is
   `callback://connect?server=…&token=…`.

`bun exact.mjs feedback never` stops Exact sending feedback notes about the
project to Expo.

## Check it

```sh
bun exact.mjs contract build app.contract --json --errors-only   # prints []
```

To drive it against a server, start the tracker with an empty database and an
IMAP account nothing answers (so the mailbox exists but can't log in):

```sh
DATABASE_PATH=/tmp/exact.db PORT=3921 IMAP_USER=me@example.com IMAP_PASSWORD=x \
  IMAP_HOST=127.0.0.1 IMAP_PORT=1 IMAP_SECURE=false bun apps/server/src/main.ts
```

Make a Device token (`POST /api/v1/tokens` with `{"name":"driver","access":"full","client":"other"}`
from the same site, or the Agents page), start `bun exact.mjs web --port 8765`, and:

```sh
SERVER=http://localhost:3921 TOKEN=cbk_… CHROME=/path/to/chrome \
  PLAYWRIGHT=/path/to/node_modules/playwright DB=/tmp/exact.db \
  node tools/drive.cjs            # or: node tools/drive.cjs home detail
```

The layers are `home`, `detail`, `add`, `settings` and `import`. `DB` is read
only to link a mail to an application, which needs the Jev classifier, and to
count what an import stored. Native builds (`ios`, `android`) are not covered
by this script.

For the v0.5 screens, seed a demo database and run `tools/design.cjs`; its
header has the commands. It changes the server's state, so seed again before
each run.

`bun exact.mjs verify` runs both test files and the screen checks; set `CHROME`
if the pinned headless shell is missing.
