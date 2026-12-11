# Callback for iPhone and Android

The phone app for the tracker. It is an [Expo](https://expo.dev) app
(Expo Router, React Native) that talks to your own server over the HTTP API
(`/api/v1`), the same one the web app uses. It has no database and no
accounts: connect it to the server and it shows what the server has.

It calls the API with Effect's typed `HttpApiClient` and the contract in
`packages/contracts`, so every request, response and error type is the one
the server implements. Changes made anywhere else (the web app, an agent,
the mail sync) show up live through `GET /api/v1/events`.

## Run it

You need [Bun](https://bun.com) and, for a simulator, Xcode (iOS) or Android
Studio.

```sh
bun install                 # at the repository root
cd apps/mobile
bunx expo start             # then press i (iOS simulator), a (Android), or scan the QR code in Expo Go
```

`bunx expo start --web` opens the same app in a browser, which is handy for a
quick look. A browser has no Keychain, so the web build keeps the token in
`localStorage` instead. Use it for development only.

### Connect it to your server

1. Start the tracker (`bun run serve` at the root) and, to reach it from the
   phone, publish it with Tailscale (see the root README).
2. In the web app go to **Settings → Agents**, name a token ("iPhone") and
   choose **Device: everything**. Copy it; it is shown once.
3. Open the phone app, enter the server address (`https://your-mac.your-tailnet.ts.net`,
   or `http://<computer-ip>:3000` on the same Wi-Fi) and paste the token.

The app checks the token against the server before keeping it. The address
and token live in the system's secure storage (`expo-secure-store`). To
disconnect, use **Settings → Disconnect this phone**. Revoke the token under
**Settings → Agents** on the web to cut access for good; a phone with a
revoked token goes back to the connect screen by itself.

A simulator on the same computer reaches the server at `http://localhost:3000`
(iOS) or `http://10.0.2.2:3000` (Android emulator).

## What's in it

- **Connect** with a server address and a device token.
- **Home**: greeting, what's coming up, and the pipeline by status.
- **Applications**: search, filter by status, and live updates.
- **Application**: change status, edit, delete, merge into a duplicate,
  add, edit and remove interview rounds, and read its emails and history.
- **New application** from Home or the list.
- **Settings**: mailbox status, check for new email, change the start date,
  rescan from scratch, the classifier in use, import a Google Takeout
  `.mbox`, and agent and device tokens (list, create, copy, revoke).
- First run: Home offers the same choice as the web's onboarding, to pick a
  start date for the mailbox or skip and add jobs by hand.

### Importing a Takeout file

**Settings → Import** opens the system file picker. The phone reads the
`.mbox` from disk a megabyte at a time with the same parser the web app uses
(`packages/domain/src/mbox.ts`), keeps the job-looking emails from your start
date, and posts them to the server in batches of 15 (`IMPORT_BATCH`). A file
of several gigabytes never has to fit in memory.

Dates are typed as `YYYY-MM-DD` (and `YYYY-MM-DD HH:mm` for a round's time)
rather than picked with a calendar, which keeps the screens identical on iOS,
Android and the web preview.

## How it is built

| Folder         | What it holds                                                         |
| -------------- | --------------------------------------------------------------------- |
| `src/app`      | Screens, one file per route (Expo Router)                             |
| `src/features` | Pieces of screens that more than one screen uses                      |
| `src/lib`      | The API client, connection storage, the live event stream, data hooks |
| `src/ui`       | Design tokens and the small component kit (Callback look)             |

Metro resolves `@job-tracker/contracts` and `@job-tracker/domain` from the
workspace (hoisted `node_modules`, see `metro.config.js`), so the app imports
the shared code as source.

```sh
bunx expo export --platform ios   # a production bundle, to check it compiles
bun run ci                        # at the root: format, lint, typecheck, tests (includes this app)
```
