import { createFileRoute } from '@tanstack/react-router'

import { finishGoogleOAuth } from '~/server/auth/oauth'

// GET /auth/google/callback: Google sends the person back here. Register this
// exact URL as an "Authorized redirect URI" on your OAuth client.
export const Route = createFileRoute('/auth/google/callback')({
  server: { handlers: { GET: ({ request }) => finishGoogleOAuth(request) } },
})
