import { env } from 'cloudflare:workers'

import { googleConfigured } from './auth/live'

// Feature switches read from Worker vars. Kept in one place so the UI, the
// cron and the server functions agree on what's turned on.

/** The domain forwarded mail goes to, e.g. "inbox.example.com". Null means forwarding isn't set up on this server. */
export const inboundDomain = () => env.INBOUND_EMAIL_DOMAIN?.trim().toLowerCase() || null

/**
 * The Gmail API sync (read your inbox over OAuth) is off by default. It needs
 * Google's restricted `gmail.readonly` scope, which for a public app means a
 * verification review and a paid yearly security assessment. Self-hosters
 * using their own Google project in "testing" mode can turn it on with
 * GMAIL_API_SYNC = "on" (plus the Google OAuth secrets).
 */
export const gmailApiEnabled = () => env.GMAIL_API_SYNC === 'on' && googleConfigured()

/**
 * Which sign-in this server uses:
 * - "clerk" when CLERK_SECRET_KEY and CLERK_PUBLISHABLE_KEY are set (the hosted app);
 * - "google" when only the Google OAuth client is set (self-hosters who'd rather not use Clerk);
 * - "dev" otherwise: only "Continue as local developer" in `vite dev`.
 */
export type SignInProvider = 'clerk' | 'google' | 'dev'

export const signInProvider = (): SignInProvider =>
  env.CLERK_SECRET_KEY && env.CLERK_PUBLISHABLE_KEY ? 'clerk' : googleConfigured() ? 'google' : 'dev'
