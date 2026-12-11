import { ActivityChange, Actor, Evidence, Preferences, QuestionProposal } from '@job-tracker/contracts/models'
import { DEFAULT_PREFERENCES } from '@job-tracker/domain/policy'
import { Schema } from 'effect'

// JSON columns, checked against their contract Schema both ways. Writing a
// shape the contract doesn't allow throws inside the transaction (so it rolls
// back); reading a row that doesn't decode throws instead of handing a
// client something it can't render. Dates travel as ISO strings.

interface JsonColumn<T> {
  write: (value: T) => string
  read: (json: string) => T
}

function column<S extends Schema.Top & { readonly DecodingServices: never; readonly EncodingServices: never }>(
  schema: S,
): JsonColumn<S['Type']> {
  const codec = Schema.fromJsonString(Schema.toCodecJson(schema))
  const encode = Schema.encodeSync(codec)
  return {
    write: (value) => {
      const json = encode(value)
      if (typeof json !== 'string') {
        throw new TypeError('A JSON column encoded to something other than a string')
      }
      return json
    },
    read: Schema.decodeUnknownSync(codec),
  }
}

export const actorColumn = column(Actor)
export const changeColumn = column(ActivityChange)
export const evidenceColumn = column(Evidence)
export const proposalColumn = column(QuestionProposal)
export const preferencesColumn = column(Preferences)

/**
 * Preferences saved before a section existed (the built-in agent's, say)
 * read with that section's defaults, so adding one needs no data migration.
 */
export function readPreferences(json: string): Preferences {
  const saved: unknown = JSON.parse(json)
  return preferencesColumn.read(
    JSON.stringify(typeof saved === 'object' && saved !== null ? { ...DEFAULT_PREFERENCES, ...saved } : saved),
  )
}
