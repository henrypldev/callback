import { auth, clerkClient } from '@clerk/tanstack-react-start/server'
import { Effect } from 'effect'

import { AuthProviderError } from '../errors'
import { Store } from '../store/Store'

// Clerk as the sign-in provider. Clerk owns the session (its cookie, its
// sign-in UI, social logins, MFA); we only ask "who is this request?" and
// map Clerk's user id to our own user row, keyed "clerk:<id>".
//
// Our own `users` table stays the source of truth for app data. That's the
// seam that keeps self-hosting possible: another provider only has to turn
// a request into a subject + verified email.

const subjectOf = (clerkUserId: string) => `clerk:${clerkUserId}`

/** The signed-in user per Clerk, or null. Creates our user row on first sight. */
export const clerkUser = Effect.gen(function* () {
  // `auth()` reads what clerkMiddleware (src/start.ts) verified for this request: no network call.
  const { userId } = yield* Effect.promise(() => auth())
  if (!userId) {
    return null
  }
  const store = yield* Store
  const known = yield* store.findUserBySubject(subjectOf(userId))
  if (known) {
    return known
  }
  // First request after sign-up: fetch the profile once (a Clerk API call).
  const profile = yield* Effect.tryPromise({
    try: () => clerkClient().users.getUser(userId),
    catch: (cause) => new AuthProviderError({ provider: 'clerk', cause }),
  })
  const email = profile.emailAddresses.find(
    (e) => e.id === profile.primaryEmailAddressId && e.verification?.status === 'verified',
  )?.emailAddress
  if (!email) {
    // Accounts are linked by email, so only a verified one will do. Clerk
    // verifies email on sign-up when "Email address" is required.
    return yield* new AuthProviderError({ provider: 'clerk', cause: 'No verified primary email' })
  }
  return yield* store.upsertUser({
    subject: subjectOf(userId),
    email: email.toLowerCase(),
    name: profile.fullName,
    avatarUrl: profile.imageUrl || null,
  })
})
