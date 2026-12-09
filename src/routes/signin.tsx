import { SignIn as ClerkSignIn } from '@clerk/tanstack-react-start'
import { createFileRoute, useRouteContext } from '@tanstack/react-router'
import { Button } from '@ui-sdk/react/button'
import { Schema } from 'effect'

import { APP_NAME } from '~/brand'
import { Brand } from '~/components/Brand'

const ERRORS = new Map(
  Object.entries({
    denied: 'Sign-in was cancelled on Google’s side. Try again when you’re ready.',
    state: 'That sign-in link expired. Please try again.',
    not_configured: 'Google sign-in isn’t set up on this server yet. See the README.',
    failed: 'Something went wrong signing you in. Please try again.',
  }),
)

export const Route = createFileRoute('/signin')({
  validateSearch: Schema.toStandardSchemaV1(Schema.Struct({ error: Schema.optional(Schema.String) })),
  component: SignIn,
})

function SignIn() {
  const { error } = Route.useSearch()
  const { viewer } = useRouteContext({ from: '__root__' })

  return (
    <div className="mx-auto max-w-md space-y-8">
      <Brand />
      <div>
        <h1 className="text-greeting">Your job search, kept for you.</h1>
        <p className="text-body text-body-2 mt-3">
          {APP_NAME} reads the emails companies send you and keeps every application, interview and rejection in one
          place.
        </p>
      </div>

      {error && (
        <p role="alert" className="cb-alert">
          {ERRORS.get(error) ?? ERRORS.get('failed')}
        </p>
      )}

      {viewer.signIn === 'clerk' ? (
        // Hash routing keeps Clerk's multi-step flow (email code, SSO callback) on /signin.
        <ClerkSignIn routing="hash" forceRedirectUrl="/" signUpForceRedirectUrl="/" />
      ) : (
        <div className="cb-group cb-group__body space-y-3">
          {/* A plain link: the server route answers with a redirect to Google. */}
          <Button render={<a href="/auth/google/start?intent=signin" />} className="cb-btn cb-btn--primary w-full">
            Continue with Google
          </Button>
          {viewer.devSignIn && (
            <Button render={<a href="/auth/dev" />} className="cb-btn cb-btn--secondary w-full">
              Continue as local developer
            </Button>
          )}
          <p className="cb-help text-center">Signing in only shares your name and email.</p>
        </div>
      )}
    </div>
  )
}
