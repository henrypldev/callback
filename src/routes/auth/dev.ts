import { createFileRoute } from '@tanstack/react-router'

import { devSignIn } from '~/server/auth/oauth'

// GET /auth/dev: sign in as a local dev user. 404 outside `vite dev`.
export const Route = createFileRoute('/auth/dev')({
  server: { handlers: { GET: () => devSignIn() } },
})
