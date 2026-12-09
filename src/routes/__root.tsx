import { HeadContent, Link, Outlet, Scripts, createRootRoute, redirect, useRouteContext } from '@tanstack/react-router'
import { Button } from '@ui-sdk/react/button'
import { useEffect } from 'react'
import type { ReactNode } from 'react'

import { APP_NAME } from '~/brand'
import { connectBrowserAgent } from '~/lib/agent'
import { getViewer } from '~/server/account'

import css from '~/styles.css?url'

/** Pages you can see signed out. Everything else needs a session. */
const PUBLIC_PATHS = new Set(['/signin'])

export const Route = createRootRoute({
  // Runs before every navigation (on the server for the first load). Server
  // functions check the session again on their own; this only decides which
  // page to show.
  // TanStack Router redirects by throwing redirect() objects, by design.
  // oxlint-disable typescript/only-throw-error
  beforeLoad: async ({ location }) => {
    const viewer = await getViewer()
    const path = location.pathname
    if (!viewer.user) {
      if (!PUBLIC_PATHS.has(path)) {
        throw redirect({ to: '/signin' })
      }
    } else if (PUBLIC_PATHS.has(path)) {
      throw redirect({ to: '/' })
    } else if (!viewer.user.onboardedAt && path !== '/onboarding') {
      throw redirect({ to: '/onboarding' })
    }
    return { viewer }
  },
  // oxlint-enable typescript/only-throw-error
  head: () => ({
    meta: [
      { charSet: 'utf8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      { name: 'theme-color', content: '#f4f1e8' },
      { title: APP_NAME },
    ],
    links: [{ rel: 'stylesheet', href: css }],
  }),
  component: () => (
    <RootDocument>
      <Outlet />
    </RootDocument>
  ),
})

function RootDocument({ children }: { children: ReactNode }) {
  useEffect(connectBrowserAgent, [])
  const { viewer } = useRouteContext({ from: '__root__' })
  const signedIn = !!viewer.user?.onboardedAt
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body className="min-h-dvh font-sans">
        <header className="mx-auto flex max-w-3xl items-center justify-between px-5 pt-6">
          <Link to="/" className="flex items-center gap-2">
            <span className="bg-ink text-paper grid size-8 place-items-center rounded-lg font-serif text-lg">C</span>
            <span className="font-serif text-xl tracking-tight">{APP_NAME}</span>
          </Link>
          {signedIn && (
            <nav className="flex items-center gap-1">
              <Button render={<Link to="/settings" />} className="btn-ghost">
                {viewer.mailbox?.status === 'needs_reauth' ? 'Reconnect Gmail' : 'Settings'}
              </Button>
              <Button render={<Link to="/applications/new" />} className="btn-primary">
                + Add application
              </Button>
            </nav>
          )}
        </header>
        <main className="mx-auto max-w-3xl px-5 pt-8 pb-24">{children}</main>
        <Scripts />
      </body>
    </html>
  )
}
