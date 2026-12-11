import { Effect } from 'effect'
import { vi } from 'vitest'

import { setSignInForTests, signInForTests } from '../agent/signin.testing'

// Asking Claude Code whether it is signed in starts a process and depends on
// the computer running the tests, so every test gets signInForTests instead.
vi.mock('../agent/signin', async (importOriginal) => {
  const real = await importOriginal<{ NOT_SIGNED_IN: string }>()
  setSignInForTests({ signedIn: false, reason: real.NOT_SIGNED_IN })
  return { ...real, claudeSignIn: Effect.sync(signInForTests), forgetSignIn: () => {} }
})
