import { Button } from '@ui-sdk/react/button'
import { useState } from 'react'

import { copyText } from '~/lib/clipboard'

import { CheckIcon, CopyIcon } from './icons'

/** Copies text; the icon turns into a tick. With `visible`, it shows that text beside the icon. */
export function CopyButton({
  text,
  label,
  className = 'cb-btn cb-btn--secondary',
  visible,
}: {
  /** The text, or a function that makes it when pressed. */
  text: string | (() => string)
  label: string
  className?: string
  visible?: string
}) {
  const [copied, setCopied] = useState(false)

  async function copy() {
    await copyText(typeof text === 'string' ? text : text())
    setCopied(true)
    setTimeout(() => setCopied(false), 1800)
  }

  return (
    <Button
      className={`${className} ${visible ? '' : 'cb-btn--icon'}`}
      aria-label={copied ? 'Copied' : label}
      title={copied ? 'Copied' : label}
      onClick={() => void copy()}
    >
      {copied ? <CheckIcon /> : <CopyIcon />}
      {visible && (copied ? 'Copied' : visible)}
    </Button>
  )
}
