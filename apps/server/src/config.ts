import { Effect } from 'effect'

import { Store } from './store/Store'

// Server configuration, read from the environment (.env, passed in by
// compose.yaml), plus the IMAP login saved from the app. One place, so the UI, the background sync and the server
// functions agree on what's turned on. Values are read on each call, which
// is cheap and keeps tests free to set process.env.

const read = (name: string) => process.env[name]?.trim() || undefined

/**
 * The SQLite file. Docker sets /data/job-tracker.db (./data on your
 * computer); anything else, like `bun run dev`, gets a separate dev file.
 */
export const databasePath = () => read('DATABASE_PATH') ?? 'data/dev.db'

/**
 * Optional sign-in password. The tailnet is the real boundary (only your
 * devices can reach the app); this guards against anything else on the
 * tailnet, or on the computer itself, that can open the port.
 */
export const appPassword = () => read('APP_PASSWORD') ?? null

export interface ImapConfig {
  host: string
  port: number
  /** TLS from the first byte (port 993). False means STARTTLS on 143. */
  secure: boolean
  user: string
  password: string
  /**
   * Folder to read. Null (the default) means the server's "all mail" folder
   * (Gmail's "[Gmail]/All Mail", found by its \All flag), so archived mail
   * counts too, falling back to INBOX where a server has no such folder.
   */
  folder: string | null
}

/** A login saved from the app (Store.saveImapLogin). Always port 993 with TLS. */
export interface SavedImapLogin {
  host: string
  username: string
  password: string
}

export const savedImapConfig = (login: SavedImapLogin): ImapConfig => ({
  host: login.host,
  port: 993,
  secure: true,
  user: login.username,
  password: login.password,
  folder: read('IMAP_FOLDER') ?? null,
})

/**
 * The login saved in the app wins; otherwise IMAP_USER and IMAP_PASSWORD.
 * Null when neither is there: the tracker then works by hand and .mbox import only.
 */
export function imapConfig(saved: SavedImapLogin | null): ImapConfig | null {
  if (saved) {
    return savedImapConfig(saved)
  }
  const user = read('IMAP_USER')
  const password = read('IMAP_PASSWORD')
  if (!user || !password) {
    return null
  }
  const port = Number(read('IMAP_PORT') ?? 993)
  return {
    host: read('IMAP_HOST') ?? 'imap.gmail.com',
    port,
    secure: (read('IMAP_SECURE') ?? (port === 993 ? 'true' : 'false')) === 'true',
    user,
    // Gmail shows app passwords in groups of four ("abcd efgh ijkl mnop"); spaces aren't part of it.
    password: password.replaceAll(' ', ''),
    folder: read('IMAP_FOLDER') ?? null,
  }
}

/** The login the sync uses right now: read on every call, so saving one in the app needs no restart. */
export const currentImapConfig = (userId: string) =>
  Effect.gen(function* () {
    const store = yield* Store
    return imapConfig(yield* store.getImapLogin(userId))
  })

/** How the mailbox is identified in the database. Changing any part of it restarts the sync. */
export const imapAddress = (c: ImapConfig) => `${c.host}/${c.user.toLowerCase()}/${c.folder ?? '*all*'}`

export type ClassifierConfig =
  | { kind: 'jev'; apiKey: string; baseUrl: string | undefined }
  | { kind: 'heuristic'; reason: 'chosen' | 'no_api_key' }

/**
 * CLASSIFIER = "auto" (default): Jev when TYPESAFE_API_KEY is set, the
 * keyword heuristic otherwise. "heuristic" forces the heuristic.
 */
export function classifierConfig(): ClassifierConfig {
  const choice = read('CLASSIFIER') ?? 'auto'
  if (choice === 'heuristic') {
    return { kind: 'heuristic', reason: 'chosen' }
  }
  const apiKey = read('TYPESAFE_API_KEY')
  const baseUrl = read('TYPESAFE_API_URL')
  return apiKey ? { kind: 'jev', apiKey, baseUrl } : { kind: 'heuristic', reason: 'no_api_key' }
}

/** Minutes between mailbox checks once the backfill is done. */
export const syncIntervalMinutes = () => Math.max(1, Number(read('SYNC_INTERVAL_MINUTES') ?? 5) || 5)

/**
 * The Claude Code executable the built-in agent runs. Unset, the Agent SDK uses the copy it
 * ships with; the compiled server can't reach that one, so it sets this to yours (bin.ts).
 */
export const claudeExecutable = () => read('CLAUDE_CODE_PATH')

/** The built-in agent's model. */
export const agentModel = () => read('CALLBACK_AGENT_MODEL') ?? 'claude-opus-5-5'

/**
 * Where the built-in agent reaches this server's own MCP endpoint. It goes
 * through /mcp like any outside agent, so the same rules and Activity apply.
 */
export const agentMcpUrl = () => read('CALLBACK_AGENT_MCP_URL') ?? `http://127.0.0.1:${read('PORT') ?? 3000}/mcp`
