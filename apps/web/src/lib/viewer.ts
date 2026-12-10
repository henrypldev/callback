import type { Viewer } from '@job-tracker/contracts/api'
import { useRouteContext } from '@tanstack/react-router'

/** The signed-in viewer. Every page but /signin is signed in: the root route redirects otherwise. */
export function useViewer(): Viewer {
  const { viewer } = useRouteContext({ from: '__root__' })
  if (!viewer) {
    throw new Error('useViewer() on a signed-out page')
  }
  return viewer
}
