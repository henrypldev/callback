import { createFileRoute, useRouteContext } from '@tanstack/react-router'

import { MboxImport } from '~/components/Forwarding'

// Past emails: forwarding only sees what arrives from now on.
export const Route = createFileRoute('/import')({
  component: ImportPage,
})

function ImportPage() {
  const { viewer } = useRouteContext({ from: '__root__' })
  const address = viewer.inbox?.address
  return (
    <div className="mx-auto max-w-xl space-y-8">
      <div>
        <h1 className="text-page-title">Bring in past applications</h1>
        <p className="text-body text-body-2 mt-2">
          Forwarding picks up new emails. For jobs you applied to before, import your mail or forward a few by hand.
        </p>
      </div>
      <MboxImport />
      {address && (
        <section className="cb-group">
          <div className="cb-group__body space-y-2">
            <h2 className="cb-row__title">Just a few? Forward them</h2>
            <p className="text-meta text-secondary">
              Open the confirmation or rejection email, click Forward, and send it to{' '}
              <b className="text-ink font-medium">{address}</b>. We read the original sender and date from inside the
              forward, so it lands on the right application.
            </p>
          </div>
        </section>
      )}
    </div>
  )
}
