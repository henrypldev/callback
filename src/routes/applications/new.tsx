import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { useServerFn } from '@tanstack/react-start'

import { ApplicationForm } from '~/components/ApplicationForm'
import { createApplication } from '~/server/applications'

export const Route = createFileRoute('/applications/new')({
  component: NewApplication,
})

function NewApplication() {
  const navigate = useNavigate()
  const create = useServerFn(createApplication)
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-page-title">New application</h1>
        <p className="text-meta text-secondary mt-1">The basics now. Interviews and emails attach as they happen.</p>
      </div>
      <ApplicationForm
        submitLabel="Add application"
        onCancel={() => void navigate({ to: '/' })}
        onSave={async (values) => {
          const { id } = await create({ data: values })
          await navigate({ to: '/applications/$id', params: { id } })
        }}
      />
    </div>
  )
}
