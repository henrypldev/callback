import { clerkMiddleware } from '@clerk/tanstack-react-start/server'
import { createCsrfMiddleware, createMiddleware, createStart } from '@tanstack/react-start'

// Request middleware for every request.
//
// - CSRF: TanStack Start adds this by default, but not once this file
//   exists, so it's added back: server functions only accept same-origin calls.
// - Clerk: verifies the Clerk session cookie and makes `auth()` work in server
//   code. Only when Clerk is configured (see server/config.ts); self-hosters
//   on Google sign-in or local dev skip it, since Clerk throws without keys.

const csrf = createCsrfMiddleware({ filter: (ctx) => ctx.handlerType === 'serverFn' })

const clerk = clerkMiddleware()

const optionalClerk = createMiddleware().server(async (args) => {
  // Imported here so the Worker-only config module never reaches the client bundle.
  const { signInProvider } = await import('./server/config')
  // `.server` is stripped from the client bundle, so it can only be read here.
  const run = clerk.options.server
  if (signInProvider() !== 'clerk') {
    return args.next()
  }
  if (!run) {
    throw new Error('clerkMiddleware() has no server handler')
  }
  return run(args)
})

export const startInstance = createStart(() => ({
  requestMiddleware: [csrf, optionalClerk],
}))
