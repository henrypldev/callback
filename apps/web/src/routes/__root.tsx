import {
  HeadContent,
  Outlet,
  Scripts,
  createRootRoute,
  redirect,
  useLoaderData,
  useRouteContext,
  useRouterState,
} from '@tanstack/react-router'
import { useEffect } from 'react'
import type { ReactNode } from 'react'

import { APP_NAME } from '~/brand'
import { AppFrame } from '~/components/Shell'
import { connectBrowserAgent } from '~/lib/agent'
import { api, isSignedOut } from '~/lib/api'
import { useLiveUpdates } from '~/lib/live'
import { loadRoot } from '~/lib/root'
import { THEME_SCRIPT } from '~/lib/theme'

import css from '~/styles.css?url'

/** Pages you can see signed out (only when APP_PASSWORD is set). Everything else needs a session. */
const PUBLIC_PATHS = new Set(['/signin'])

export const Route = createRootRoute({
  // Runs before every navigation (on the server for the first load). The
  // API checks the session again on every call; this only decides which
  // page to show. Signed out, the viewer call answers 401 and viewer is null.
  // TanStack Router redirects by throwing redirect() objects, by design.
  // oxlint-disable typescript/only-throw-error
  beforeLoad: async ({ location }) => {
    const viewer = await api((c) => c.account.viewer()).catch((error: unknown) => {
      if (isSignedOut(error)) {
        return null
      }
      throw error
    })
    const path = location.pathname
    if (!viewer) {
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
  // Every signed-in page shows the pipeline counts, connected agents and
  // search, so their data loads here once; pages read it from this route.
  loader: ({ context }) => (context.viewer?.user.onboardedAt ? loadRoot() : null),
  head: () => ({
    meta: [
      { charSet: 'utf8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      { name: 'theme-color', content: '#f2f2f1', media: '(prefers-color-scheme: light)' },
      { name: 'theme-color', content: '#0e0e10', media: '(prefers-color-scheme: dark)' },
      { title: APP_NAME },
    ],
    links: [{ rel: 'stylesheet', href: css }],
    // Before first paint, so a dark theme never flashes light (lib/theme.ts).
    scripts: [{ children: THEME_SCRIPT }],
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
  const root = useLoaderData({ from: '__root__' })
  const solo = useRouterState({ select: (s) => s.location.pathname === '/onboarding' })
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <HeadContent />
      </head>
      <body>
        {viewer && <Live />}
        {root && viewer && !solo ? (
          <AppFrame root={root}>{children}</AppFrame>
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

/** Refetches whatever the server says changed, while signed in. */
function Live() {
  useLiveUpdates()
  return null
}
