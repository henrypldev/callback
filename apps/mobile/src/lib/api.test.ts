import { describe, expect, it } from 'vitest'

import { normalizeServerUrl } from './api'

describe('normalizeServerUrl', () => {
  it('keeps the origin and adds https for a named host', () => {
    expect(normalizeServerUrl('your-mac.your-tailnet.ts.net')).toBe('https://your-mac.your-tailnet.ts.net')
    expect(normalizeServerUrl(' https://tracker.example.com/ ')).toBe('https://tracker.example.com')
  })

  it('uses http for local addresses', () => {
    expect(normalizeServerUrl('192.168.1.20:3000')).toBe('http://192.168.1.20:3000')
    expect(normalizeServerUrl('localhost:3000')).toBe('http://localhost:3000')
  })

  it('drops a pasted API path', () => {
    expect(normalizeServerUrl('https://tracker.example.com/api/v1')).toBe('https://tracker.example.com')
  })

  it('rejects what is not an address', () => {
    expect(normalizeServerUrl('')).toBeNull()
    expect(normalizeServerUrl('ftp://tracker.example.com')).toBeNull()
  })
})
