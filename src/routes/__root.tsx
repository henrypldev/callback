import { ClerkProvider } from '@clerk/tanstack-react-start'
import { HeadContent, Link, Outlet, Scripts, createRootRoute, redirect, useRouteContext } from '@tanstack/react-router'
import { useEffect } from 'react'
import type { ReactNode } from 'react'

import { APP_NAME } from '~/brand'
import { Brand } from '~/components/Brand'
import { GearIcon, HomeIcon, ListIcon, MailIcon, PlusIcon } from '~/components/ui/icons'
import { connectBrowserAgent } from '~/lib/agent'
import { getViewer } from '~/server/account'
import type { Viewer } from '~/server/account'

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
  const signedIn = !!viewer.user?.onboardedAt
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        <AuthProvider clerk={viewer.signIn === 'clerk'}>
          {signedIn ? (
            <div className="app">
              <Sidebar mailbox={viewer.mailbox} inbox={viewer.inbox} />
              <main className="app-sheet">
                <div className="app-content">{children}</div>
              </main>
              <TabBar />
            </div>
          ) : (
            <main className="app-solo">{children}</main>
          )}
        </AuthProvider>
        <Scripts />
      </body>
    </html>
  )
}

/** Clerk's provider only when Clerk runs sign-in; without Clerk keys it is never mounted. */
function AuthProvider({ clerk, children }: { clerk: boolean; children: ReactNode }) {
  return clerk ? (
    <ClerkProvider afterSignOutUrl="/signin" appearance={CLERK_APPEARANCE}>
      {children}
    </ClerkProvider>
  ) : (
    children
  )
}

/** Matches the Callback design system: Inter and the one accent blue (styles.css --accent). */
const CLERK_APPEARANCE = { variables: { colorPrimary: '#1d6ff2', fontFamily: 'Inter, system-ui, sans-serif' } }

function Sidebar({ mailbox, inbox }: { mailbox: Viewer['mailbox']; inbox: Viewer['inbox'] }) {
  return (
    <aside className="app-sidebar">
      <Brand />
      <nav className="cb-nav" aria-label="Main">
        <Link to="/" activeOptions={{ exact: true, includeSearch: false }} className="cb-nav__item">
          <span className="cb-tile cb-tile--sm cb-tile--applied">
            <ListIcon />
          </span>
          Applications
        </Link>
        <Link to="/applications/new" className="cb-nav__item">
          <span className="cb-tile cb-tile--sm cb-tile--interview">
            <PlusIcon />
          </span>
          Add application
        </Link>
        <div className="cb-nav__label">Connected</div>
        <Link to="/settings" className="cb-nav__item">
          <span className="cb-tile cb-tile--sm cb-tile--closed">
            <MailIcon />
          </span>
          {mailbox ? 'Gmail' : 'Email forwarding'}
          {mailbox?.status === 'needs_reauth' ? (
            <span className="cb-nav__end text-warning">Reconnect</span>
          ) : mailbox || inbox?.received ? (
            <span className="cb-dot cb-dot--live cb-nav__end" aria-label="Connected" />
          ) : null}
        </Link>
      </nav>
    </aside>
  )
}

function TabBar() {
  return (
    <nav className="cb-tabbar app-tabbar" aria-label="Tabs">
      <Link to="/" activeOptions={{ exact: true, includeSearch: false }} className="cb-tabbar__tab">
        <HomeIcon />
        Home
      </Link>
      <Link to="/applications/new" className="cb-tabbar__tab">
        <PlusIcon />
        Add
      </Link>
      <Link to="/settings" className="cb-tabbar__tab">
        <GearIcon />
        Settings
      </Link>
    </nav>
  )
}
