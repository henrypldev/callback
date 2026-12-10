import { createFileRoute } from '@tanstack/react-router'

import { MboxImport } from '~/components/MboxImport'

export const Route = createFileRoute('/import')({
  component: ImportPage,
})

function ImportPage() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-page-title">Bring in past applications</h1>
        <p className="text-meta text-secondary mt-1">
          The mailbox sync already reads everything since your start date. Use this for mail it can’t see.
        </p>
      </div>
      <MboxImport />
    </div>
  )
}
