/* oxlint-disable no-console -- its lines are the service's log, which `callback start` reads. */

// Puts the compiled server on your tailnet as its own machine, `callback`,
// through bin/callback-tailnet next to it (tailnet/main.go). That program
// prints the address, or the link to approve the machine, into this log, and
// exits when its stdin closes, so it ends with this process.
// TAILNET=off turns it off; TAILNET_NAME renames the machine; TS_AUTH_KEY
// joins without approving. Its keys live in TAILNET_DIR.

import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'

const RESTART_MS = 10_000

export function startTailnet(port: number) {
  if (process.env.TAILNET?.trim() === 'off') {
    return
  }
  const bin = join(dirname(process.execPath), 'callback-tailnet')
  if (!existsSync(bin)) {
    console.log(`No ${bin}, so Callback is only on this computer.`)
    return
  }
  const run = () => {
    const child = Bun.spawn([bin], {
      env: {
        ...process.env,
        CALLBACK_TARGET: `http://127.0.0.1:${port}`,
        TAILNET_DIR: process.env.TAILNET_DIR ?? join(dirname(process.execPath), '../tailnet'),
      },
      stdin: 'pipe',
      stdout: 'inherit',
      stderr: 'inherit',
    })
    void child.exited.then((code) => {
      console.log(`The tailnet node stopped (exit ${code}); starting it again in ${RESTART_MS / 1000} seconds.`)
      setTimeout(run, RESTART_MS)
    })
  }
  run()
}
