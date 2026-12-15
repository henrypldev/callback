// The IMAP server for an email address, so the login form can fill it in.
// Unknown domains get Gmail's: an address on your own domain is most often
// Google Workspace, and the field stays editable for everything else.

const HOSTS: ReadonlyArray<readonly [host: string, domains: ReadonlyArray<string>]> = [
  ['imap.gmail.com', ['gmail.com', 'googlemail.com']],
  ['outlook.office365.com', ['outlook.com', 'hotmail.com', 'live.com', 'msn.com']],
  ['imap.mail.me.com', ['icloud.com', 'me.com', 'mac.com']],
  ['imap.fastmail.com', ['fastmail.com', 'fastmail.fm']],
  ['imap.mail.yahoo.com', ['yahoo.com', 'ymail.com']],
]

export const DEFAULT_IMAP_HOST = 'imap.gmail.com'

export function imapHostFor(email: string): string {
  const domain = email.trim().toLowerCase().split('@')[1] ?? ''
  return HOSTS.find(([, domains]) => domains.includes(domain))?.[0] ?? DEFAULT_IMAP_HOST
}
