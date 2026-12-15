import { describe, expect, it } from 'vitest'

import { imapHostFor } from './imapHost'

describe('imapHostFor', () => {
  it('knows the big providers, whatever the case', () => {
    expect(imapHostFor('me@gmail.com')).toBe('imap.gmail.com')
    expect(imapHostFor(' Me@Outlook.com ')).toBe('outlook.office365.com')
    expect(imapHostFor('me@icloud.com')).toBe('imap.mail.me.com')
    expect(imapHostFor('me@fastmail.com')).toBe('imap.fastmail.com')
  })

  it('falls back to Gmail for your own domain or a half-typed address', () => {
    expect(imapHostFor('me@example.dev')).toBe('imap.gmail.com')
    expect(imapHostFor('me')).toBe('imap.gmail.com')
  })
})
