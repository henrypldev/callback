import type { ChangeTopic } from '@job-tracker/contracts/api'
import { fetch as streamingFetch } from 'expo/fetch'
import { createContext, use, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'

import type { Connection } from './api'
import { useConnection } from './connection'
import { createSseParser } from './sse'

// Live updates. The server publishes `{topic}` on GET /api/v1/events whenever
// anything changes data: this app, the web app, an agent or the background
// mail sync. Events carry no data, so a screen that cares about a topic
// refetches (see useResource). expo/fetch streams the response body, which
// React Native's own fetch doesn't.

type Listener = (topic: ChangeTopic) => void
type Topics = ReadonlyArray<ChangeTopic>

const ALL_TOPICS: Topics = ['agent', 'applications', 'activity', 'questions', 'preferences', 'mailbox', 'tokens']

interface ChangesState {
  /** True while the event stream is open. */
  live: boolean
  subscribe: (listener: Listener) => () => void
}

const Context = createContext<ChangesState | null>(null)

const SILENCE_MS = 60_000

const sleep = (ms: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms)
  })

function readOrGiveUp<T>(reader: ReadableStreamDefaultReader<T>, giveUp: () => void) {
  const timer = setTimeout(giveUp, SILENCE_MS)
  return reader.read().finally(() => clearTimeout(timer))
}

async function readEvents(
  { serverUrl, token }: Connection,
  signal: AbortSignal,
  onOpen: () => void,
  onTopic: (topic: ChangeTopic) => void,
): Promise<'rejected' | 'closed'> {
  const silent = new AbortController()
  const response = await streamingFetch(`${serverUrl}/api/v1/events`, {
    headers: { authorization: `Bearer ${token}`, accept: 'text/event-stream' },
    signal: AbortSignal.any([signal, silent.signal]),
  })
  if (response.status === 401) {
    return 'rejected'
  }
  if (!response.ok || !response.body) {
    throw new Error(`events: ${response.status}`)
  }
  onOpen()
  const decoder = new TextDecoder()
  const parser = createSseParser()
  const reader = response.body.getReader()
  for (;;) {
    const { done, value } = await readOrGiveUp(reader, () => silent.abort())
    if (done) {
      return 'closed'
    }
    for (const topic of parser.push(decoder.decode(value, { stream: true }))) {
      onTopic(topic)
    }
  }
}

/** Keeps one event stream open for the connected server, and reconnects with backoff when it drops. */
export function ChangesProvider({ children }: { children: ReactNode }) {
  const { connection, tokenRejected } = useConnection()
  const [live, setLive] = useState(false)
  const listeners = useRef(new Set<Listener>())

  useEffect(() => {
    if (!connection) {
      return
    }
    const abort = new AbortController()
    const notify = (topics: Topics) => {
      for (const listener of listeners.current) {
        for (const topic of topics) {
          listener(topic)
        }
      }
    }
    void (async () => {
      let failures = 0
      while (!abort.signal.aborted) {
        try {
          const ended = await readEvents(
            connection,
            abort.signal,
            () => {
              failures = 0
              setLive(true)
              // Whatever happened while the stream was down.
              notify(ALL_TOPICS)
            },
            (topic) => notify([topic]),
          )
          if (ended === 'rejected') {
            void tokenRejected()
            return
          }
        } catch {
          // Dropped or refused: fall through to the retry below.
        }
        setLive(false)
        failures++
        await sleep(Math.min(30_000, 1000 * 2 ** Math.min(failures, 5)))
      }
    })()
    return () => {
      abort.abort()
      setLive(false)
    }
  }, [connection, tokenRejected])

  const value = useMemo<ChangesState>(
    () => ({
      live,
      subscribe: (listener) => {
        listeners.current.add(listener)
        return () => {
          listeners.current.delete(listener)
        }
      },
    }),
    [live],
  )
  return <Context value={value}>{children}</Context>
}

export function useChanges(): ChangesState {
  const value = use(Context)
  if (!value) {
    throw new Error('useChanges() outside ChangesProvider')
  }
  return value
}

/** Calls `onChange` whenever the server reports a change in one of `topics`. */
export function useOnChange(topics: Topics, onChange: () => void) {
  const { subscribe } = useChanges()
  const latest = useRef({ topics, onChange })
  useEffect(() => {
    latest.current = { topics, onChange }
  }, [topics, onChange])
  useEffect(
    () =>
      subscribe((topic) => {
        if (latest.current.topics.includes(topic)) {
          latest.current.onChange()
        }
      }),
    [subscribe],
  )
}
