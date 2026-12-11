# Callback on Exact (prototype)

A phone client for the tracker, written with [Exact](https://exact.expo.dev), to
compare with Expo before choosing one. It talks only to the HTTP API
(`/api/v1`) with a device token, like any other client.

- **Screens:** connect (server address and a token), the application list with
  search, and one application: its status (tap to change), interview rounds and
  notes.
- **Live:** the app subscribes to `GET /api/v1/events` (server-sent events). Each
  event bumps a counter that the list and detail depend on, so they ask again.
  A status change made in the web app shows up here within a second.
- **Files:** `app.contract` is the view (Exact's own UI language), `app.ts` is the
  data module (plain `fetch`, the token in Exact's secret store: the Keychain on
  iOS). `app.json` is the manifest.

It is outside the Bun workspace on purpose: Exact apps carry their own
toolchain and aren't an npm package.

## Run it

1. Clone Exact beside this repository (`git clone https://github.com/expo/exact.git`
   next to `job-tracker/`), or set `EXACT=<path to the checkout>`. It needs
   Bun 1.4.2 or later.
2. From this folder:
   ```sh
   bun exact.mjs --help                                 # links .exact/checkout
   bun .exact/checkout/scripts/exact.mjs setup --platform web
   bun exact.mjs web                                    # a URL for the browser
   bun exact.mjs ios --run                              # on a Mac: the iOS simulator
   ```
3. On the tracker's Agents page, make a token with **Device** access. In the
   app, tap the gear and enter the server address (your tailnet name, such as
   `https://your-mac.tailnet.ts.net`) and that token.

`bun exact.mjs feedback never` stops Exact sending feedback notes about the
project to Expo.
