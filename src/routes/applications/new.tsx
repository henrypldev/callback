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
    <div className="space-y-5">
      <div>
        <h1 className="font-serif text-3xl tracking-tight">New application</h1>
        <p className="text-ink-soft">The basics now. Interviews and emails attach as they happen.</p>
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
