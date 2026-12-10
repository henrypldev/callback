import { createFileRoute } from '@tanstack/react-router'

import { MboxImport } from '~/components/MboxImport'
import { Page } from '~/components/Shell'

export const Route = createFileRoute('/import')({
  component: ImportPage,
})

function ImportPage() {
  return (
    <Page crumbs={[{ label: 'Settings', to: '/settings' }, { label: 'Import' }]}>
      <div className="space-y-8">
        <div>
          <h1 className="text-page-title">Bring in past applications</h1>
          <p className="text-lead text-secondary mt-2">
            The mailbox sync already reads everything since your start date. Use this for mail it can’t see.
          </p>
        </div>
        <MboxImport />
      </div>
    </Page>
  )
}
