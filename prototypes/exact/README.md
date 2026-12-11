# Callback on Exact

The tracker's phone app written with [Exact](https://exact.expo.dev). It sits
beside the Expo app: both are kept, and both talk only to the HTTP API
(`/api/v1`) with a device token, like any other client. It does what the web
app does, laid out for a phone.

## What it does

| Web | Exact app |
| --- | --- |
| Home: greeting, summary, coming up, list, status filter | Home: the same, plus a search field |
| New application, edit | A sheet with the same fields (company, role, status, day, location, URL, email domain, notes) |
| Status change | Five rows on the detail, the current one checked |
| Interview rounds: add, outcome, remove | A sheet for add and edit (kind, outcome, when, notes); Remove asks first |
| Next round, emails, history | Sections on the detail |
| Delete, Merge into…, duplicate hint | On the detail, for a Device token; Delete asks first |
| Settings: mailbox, start date, check now, rescan from scratch | Settings, for a Device token; Rescan asks first |
| Onboarding (start date, skip), inbox progress | Cards on Home until the first start date is chosen |
| Agents: tokens (agent or device), create, revoke | Agents screen; a new token is shown once |
| Import a Google Takeout `.mbox` | Settings, Import: pick the file, only job mail is sent |
| Sign in with a password | Connect: the server address and a device token |
| Live updates | The app follows `GET /api/v1/events`; every screen asks again when the server says something changed. If the feed ends (Wi-Fi, a server restart), a quiet “Reconnecting…” shows, the feed reopens after 1, 2, 4, 8 then every 10 s, and the screens ask again once it is back |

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
  accent from the host. Statuses use one blue for interviewing, purple for
  applied, green for an offer and a quiet gray for rejected and withdrawn; no
  red. Inter, the neutral frame and the tile gradients of the web styles aren't
  expressible in Contract, so they are left out.

## Files

- `app.contract`: the view, in Exact's own UI language. One `routes` tree:
  Home, application detail with its sheets (edit, merge, rounds), New,
  Settings with Agents, Start date and Import, and Connect.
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
3. On the tracker's Agents page, make a token with **Device** access. In the
   app, tap the gear, then Server, and enter the server address (your tailnet
   name, such as `https://your-mac.tailnet.ts.net`) and that token.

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

Make a Device token (`POST /api/v1/tokens` with `{"name":"driver","access":"full"}`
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
