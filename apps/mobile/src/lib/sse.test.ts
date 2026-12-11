import { describe, expect, it } from 'vitest'

import { createSseParser } from './sse'

describe('createSseParser', () => {
  it('reads one topic per event', () => {
    const parser = createSseParser()
    expect(parser.push('data: {"topic":"applications"}\n\ndata: {"topic":"mailbox"}\n\n')).toEqual([
      'applications',
      'mailbox',
    ])
  })

  it('waits for the rest of an event split across chunks', () => {
    const parser = createSseParser()
    expect(parser.push('data: {"top')).toEqual([])
    expect(parser.push('ic":"tokens"}\r\n')).toEqual([])
    expect(parser.push('\r\n')).toEqual(['tokens'])
  })

  it('skips keep-alive comments and unknown topics', () => {
    const parser = createSseParser()
    expect(
      parser.push(': keep-alive\n\ndata: {"topic":"nope"}\n\ndata: not json\n\ndata: {"topic":"mailbox"}\n\n'),
    ).toEqual(['mailbox'])
  })
})
