import { createFileRoute, useRouteContext } from '@tanstack/react-router'
import { Button } from '@ui-sdk/react/button'
import { Schema } from 'effect'

import { APP_NAME } from '~/brand'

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
    <div className="mx-auto max-w-md space-y-6 pt-6 text-center">
      <div>
        <h1 className="font-serif text-4xl leading-tight tracking-tight">Your job search, kept for you.</h1>
        <p className="text-ink-soft mt-2">
          {APP_NAME} reads the emails companies send you and keeps every application, interview and rejection in one
          place.
        </p>
      </div>

      {error && (
        <p role="alert" className="text-peach-ink text-sm">
          {ERRORS.get(error) ?? ERRORS.get('failed')}
        </p>
      )}

      <div className="card space-y-3 p-5">
        {/* A plain link: the server route answers with a redirect to Google. */}
        <Button render={<a href="/auth/google/start?intent=signin" />} className="btn-primary w-full">
          Continue with Google
        </Button>
        {viewer.devSignIn && (
          <Button render={<a href="/auth/dev" />} className="btn-ghost w-full">
            Continue as local developer
          </Button>
        )}
        <p className="text-muted text-xs">
          Signing in only shares your name and email. You’ll choose whether to connect Gmail next.
        </p>
      </div>
    </div>
  )
}
