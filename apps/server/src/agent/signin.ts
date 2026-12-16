import { query } from '@anthropic-ai/claude-agent-sdk'
import type { AccountInfo, SDKUserMessage } from '@anthropic-ai/claude-agent-sdk'
import { Effect } from 'effect'

import { claudeExecutable } from '../config'

// The built-in agent runs as Claude Code signed in on this computer: the
// account you used for `claude` and /login, as the user the server runs as.
// It never needs an API key. This file asks Claude Code whether it is signed
// in, so the app can say so before anything is queued, instead of a job
// failing later.

const NOT_INSTALLED =
  "Claude Code isn't installed on this computer. Install it (https://claude.com/claude-code), run `claude` and /login, then restart Callback (`callback restart`)."

export const NOT_SIGNED_IN =
  "Claude isn't signed in on this computer. Run `claude` and /login as the user the server runs as, then try again."

/**
 * Claude Code's own error when it has no sign-in ("Not logged in · Please run
 * /login"), which a run throws when the sign-in went away after the last check.
 */
export const asksToSignIn = (error: string) => /not logged in|run \/login/i.test(error)

export type SignIn = { signedIn: true } | { signedIn: false; reason: string }

/**
 * What the Claude Code process may see of ours: enough to run, reach the
 * network and find your sign-in (HOME and USER: on a Mac it lives in your
 * login Keychain). Not the mailbox password, APP_PASSWORD or the rest, and
 * not ANTHROPIC_API_KEY: the agent uses your Claude account, not a key.
 */
const PASSED_ENV = [
  'PATH',
  'HOME',
  'USER',
  'LOGNAME',
  'SHELL',
  'TMPDIR',
  'LANG',
  'CLAUDE_CONFIG_DIR',
  'HTTPS_PROXY',
  'https_proxy',
  'HTTP_PROXY',
  'http_proxy',
  'NO_PROXY',
  'no_proxy',
  'NODE_EXTRA_CA_CERTS',
  'SSL_CERT_FILE',
]

export function claudeEnv() {
  const env: NodeJS.ProcessEnv = { CLAUDE_AGENT_SDK_CLIENT_APP: 'callback-job-tracker/1.0' }
  for (const name of PASSED_ENV) {
    const value = process.env[name]
    if (value) {
      env[name] = value
    }
  }
  return env
}

/** Signed in through /login, a token, or a cloud provider Claude Code is set up for. */
export const isSignedIn = (account: AccountInfo) =>
  (account.tokenSource !== undefined && account.tokenSource !== 'none') ||
  (account.apiKeySource !== undefined && account.apiKeySource !== 'none') ||
  (account.apiProvider !== undefined && account.apiProvider !== 'firstParty')

const PROBE_TIMEOUT_MS = 20_000

/** Starts Claude Code without a prompt, reads its account, and stops it. Costs no tokens. */
async function probe(): Promise<SignIn> {
  const noPrompt: AsyncIterable<SDKUserMessage> = {
    [Symbol.asyncIterator]: () => ({ next: () => new Promise(() => {}) }),
  }
  let session: ReturnType<typeof query>
  try {
    session = query({
      prompt: noPrompt,
      options: {
        tools: [],
        settingSources: [],
        persistSession: false,
        env: claudeEnv(),
        pathToClaudeCodeExecutable: claudeExecutable(),
      },
    })
  } catch {
    // The SDK throws right away when it finds no Claude Code to run: the
    // compiled server uses the one you installed (bin.ts), and there may be none.
    return { signedIn: false, reason: NOT_INSTALLED }
  }
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const account = await Promise.race([
      session.accountInfo(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('Claude Code took too long to start.')), PROBE_TIMEOUT_MS)
      }),
    ])
    return isSignedIn(account) ? { signedIn: true } : { signedIn: false, reason: NOT_SIGNED_IN }
  } catch (error) {
    const why = error instanceof Error ? error.message : String(error)
    return { signedIn: false, reason: `Claude Code couldn't start on this computer: ${why}` }
  } finally {
    clearTimeout(timer)
    session.close()
  }
}

/** Ask again after this long, so signing in (or out) shows up without a restart. */
const FRESH_MS = 60_000
let last: { at: number; result: Promise<SignIn> } | null = null

/** Whether Claude Code is signed in here; checked at most once a minute. */
export const claudeSignIn = Effect.promise(() => {
  if (last === null || Date.now() - last.at > FRESH_MS) {
    last = { at: Date.now(), result: probe() }
  }
  return last.result
})

/** A run just failed to sign in: check again next time instead of trusting the last answer. */
export function forgetSignIn() {
  last = null
}
