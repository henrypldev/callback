import { ScrollViewStyleReset } from 'expo-router/html'
import type { ReactNode } from 'react'

// The web preview's HTML shell. ScrollViewStyleReset gives the app a
// full-height root, so the tab bar sits at the bottom edge.
export default function Root({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta httpEquiv="X-UA-Compatible" content="IE=edge" />
        <meta name="viewport" content="width=device-width, initial-scale=1, shrink-to-fit=no, viewport-fit=cover" />
        <ScrollViewStyleReset />
      </head>
      <body>{children}</body>
    </html>
  )
}
