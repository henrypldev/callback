import { createFileRoute, useNavigate } from '@tanstack/react-router'

import { ApplicationForm } from '~/components/ApplicationForm'
import { Page } from '~/components/Shell'
import { api } from '~/lib/api'

export const Route = createFileRoute('/applications/new')({
  component: NewApplication,
})

function NewApplication() {
  const navigate = useNavigate()
  return (
    <Page crumbs={[{ label: 'Applications', to: '/' }, { label: 'New' }]}>
      <div className="space-y-8">
        <div>
          <h1 className="text-page-title">New application</h1>
          <p className="text-lead text-secondary mt-2">The basics now. Interviews and emails attach as they happen.</p>
        </div>
        <ApplicationForm
          submitLabel="Add application"
          onCancel={() => void navigate({ to: '/' })}
          onSave={async (values) => {
            const { id } = await api((c) => c.applications.create({ payload: values }))
            await navigate({ to: '/applications/$id', params: { id } })
          }}
        />
      </div>
    </Page>
  )
}
