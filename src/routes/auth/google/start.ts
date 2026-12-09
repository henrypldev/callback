import { createFileRoute } from '@tanstack/react-router'

import { startGoogleOAuth } from '~/server/auth/oauth'

// GET /auth/google/start?intent=signin|gmail → redirect to Google's consent screen.
export const Route = createFileRoute('/auth/google/start')({
  server: { handlers: { GET: ({ request }) => startGoogleOAuth(request) } },
})
