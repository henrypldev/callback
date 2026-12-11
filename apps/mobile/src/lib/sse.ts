import { ChangeTopic } from '@job-tracker/contracts/api'
import { Schema } from 'effect'

// GET /api/v1/events is a server-sent event stream: `data: {"topic":"applications"}`
// followed by a blank line, plus `:` comment lines as keep-alives. This reads
// that framing (chunks can split anywhere) and yields the topics.

const isTopic = Schema.is(ChangeTopic)
const decodeEvent = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Struct({ topic: ChangeTopic })))

export interface SseParser {
  /** Feeds the next chunk of the stream; returns the topics of every event it completed. */
  push(chunk: string): Array<ChangeTopic>
}

export function createSseParser(): SseParser {
  let buffer = ''
  return {
    push(chunk) {
      buffer += chunk
      const topics: Array<ChangeTopic> = []
      for (;;) {
        const end = /\r?\n\r?\n/.exec(buffer)
        if (!end) {
          return topics
        }
        const block = buffer.slice(0, end.index)
        buffer = buffer.slice(end.index + end[0].length)
        const data = block
          .split(/\r?\n/)
          .filter((line) => line.startsWith('data:'))
          .map((line) => line.slice(5).trimStart())
          .join('\n')
        const event = decodeEvent(data)
        if (event._tag === 'Some' && isTopic(event.value.topic)) {
          topics.push(event.value.topic)
        }
      }
    },
  }
}
