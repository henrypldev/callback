// Server configuration, read from the environment (.env, passed in by
// compose.yaml). One place, so the UI, the background sync and the server
// functions agree on what's turned on. Values are read on each call, which
// is cheap and keeps tests free to set process.env.

const read = (name: string) => process.env[name]?.trim() || undefined

export const databaseUrl = () => read('DATABASE_URL')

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
  /** Folder to read. Gmail's INBOX misses mail your filters skip the inbox for; "[Gmail]/All Mail" doesn't. */
  folder: string
}

/** Null when IMAP_USER or IMAP_PASSWORD is missing: the tracker then works by hand and .mbox import only. */
export function imapConfig(): ImapConfig | null {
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
    folder: read('IMAP_FOLDER') ?? 'INBOX',
  }
}

/** How the mailbox is identified in the database. Changing any part of it restarts the sync. */
export const imapAddress = (c: ImapConfig) => `${c.host}/${c.user.toLowerCase()}/${c.folder}`

export type ClassifierConfig =
  | { kind: 'jev'; accountId: string; apiToken: string }
  | { kind: 'heuristic'; reason: 'chosen' | 'no_cloudflare_credentials' }

/**
 * CLASSIFIER = "auto" (default): Jev when Cloudflare credentials are set,
 * the keyword heuristic otherwise. "jev" or "heuristic" force one; "jev"
 * without credentials falls back to the heuristic and says so in Settings.
 */
export function classifierConfig(): ClassifierConfig {
  const choice = read('CLASSIFIER') ?? 'auto'
  if (choice === 'heuristic') {
    return { kind: 'heuristic', reason: 'chosen' }
  }
  const accountId = read('CLOUDFLARE_ACCOUNT_ID')
  const apiToken = read('CLOUDFLARE_API_TOKEN')
  return accountId && apiToken
    ? { kind: 'jev', accountId, apiToken }
    : { kind: 'heuristic', reason: 'no_cloudflare_credentials' }
}

/** Minutes between mailbox checks once the backfill is done. */
export const syncIntervalMinutes = () => Math.max(1, Number(read('SYNC_INTERVAL_MINUTES') ?? 5) || 5)
