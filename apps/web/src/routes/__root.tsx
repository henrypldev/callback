import {
  HeadContent,
  Outlet,
  Scripts,
  createRootRoute,
  redirect,
  useLoaderData,
  useRouteContext,
} from '@tanstack/react-router'
import { useEffect } from 'react'
import type { ReactNode } from 'react'

import { APP_NAME } from '~/brand'
import { AppFrame } from '~/components/Shell'
import { connectBrowserAgent } from '~/lib/agent'
import { getViewer } from '~/server/account'
import { listApplications } from '~/server/applications'

import css from '~/styles.css?url'

/** Pages you can see signed out (only when APP_PASSWORD is set). Everything else needs a session. */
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
  // Every signed-in page shows the pipeline counts and search, so the
  // application list loads here once; Home reads it from this route too.
  loader: ({ context }) => (context.viewer.user?.onboardedAt ? listApplications() : null),
  head: () => ({
    meta: [
      { charSet: 'utf8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      { name: 'theme-color', content: '#f2f2f1', media: '(prefers-color-scheme: light)' },
      { name: 'theme-color', content: '#0e0e10', media: '(prefers-color-scheme: dark)' },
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
  const apps = useLoaderData({ from: '__root__' })
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        {apps ? (
          <AppFrame apps={apps} mailbox={viewer.mailbox}>
            {children}
          </AppFrame>
        ) : (
          <main className="app-solo">
            <div className="app-solo__sheet">{children}</div>
          </main>
        )}
        <Scripts />
      </body>
    </html>
  )
}
