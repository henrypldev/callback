import { HeadContent, Link, Outlet, Scripts, createRootRoute } from '@tanstack/react-router'
import { Button } from '@ui-sdk/react/button'
import { useEffect } from 'react'
import type { ReactNode } from 'react'

import { APP_NAME } from '~/brand'
import { connectBrowserAgent } from '~/lib/agent'

import css from '~/styles.css?url'

export const Route = createRootRoute({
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
          <Button render={<Link to="/applications/new" />} className="btn-primary">
            + Add application
          </Button>
        </header>
        <main className="mx-auto max-w-3xl px-5 pt-8 pb-24">{children}</main>
        <Scripts />
      </body>
    </html>
  )
}
