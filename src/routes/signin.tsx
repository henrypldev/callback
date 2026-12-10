import { createFileRoute, useNavigate, useRouter } from '@tanstack/react-router'
import { useServerFn } from '@tanstack/react-start'
import { Button } from '@ui-sdk/react/button'
import { useState } from 'react'
import type { FormEvent } from 'react'

import { Brand } from '~/components/Brand'
import { TextField } from '~/components/ui/fields'
import { errorMessage, formText } from '~/lib/form'
import { signIn } from '~/server/account'

// Only shown when APP_PASSWORD is set. One password, one person.

export const Route = createFileRoute('/signin')({
  component: SignIn,
})

function SignIn() {
  const router = useRouter()
  const navigate = useNavigate()
  const send = useServerFn(signIn)
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setPending(true)
    setError(null)
    try {
      const { ok } = await send({ data: { password: formText(new FormData(e.currentTarget), 'password') } })
      if (!ok) {
        setError('That’s not the password set in APP_PASSWORD.')
        setPending(false)
        return
      }
      await router.invalidate()
      await navigate({ to: '/' })
    } catch (error_) {
      setError(errorMessage(error_))
      setPending(false)
    }
  }

  return (
    <div className="mx-auto max-w-md space-y-8">
      <Brand />
      <h1 className="text-greeting">Welcome back.</h1>
      <form onSubmit={(e) => void submit(e)} className="cb-group cb-group__body space-y-4">
        <TextField label="Password" name="password" type="password" autoComplete="current-password" required />
        {error && (
          <p role="alert" className="cb-alert">
            {error}
          </p>
        )}
        <Button type="submit" className="cb-btn cb-btn--primary w-full" disabled={pending}>
          {pending ? 'Signing in…' : 'Sign in'}
        </Button>
      </form>
    </div>
  )
}
