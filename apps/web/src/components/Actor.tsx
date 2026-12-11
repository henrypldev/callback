import type { Actor } from '@job-tracker/contracts/models'
import type { AgentClient } from '@job-tracker/contracts/types'
import { actorName } from '@job-tracker/domain/format'

import { MailIcon, TerminalIcon } from './ui/icons'

const CLIENT_TILE: Record<AgentClient, { tile: string; initial: string | null }> = {
  claude: { tile: 'agent', initial: 'C' },
  chatgpt: { tile: 'ink', initial: 'G' },
  callback: { tile: 'workspace', initial: 'C' },
  other: { tile: 'outline', initial: null },
}

/** The small tile that stands for an agent app: Claude orange, ChatGPT ink, Callback blue. */
export function AgentMark({ client, size = 'sm' }: { client: AgentClient; size?: 'sm' | 'md' | 'lg' }) {
  const { tile, initial } = CLIENT_TILE[client]
  return (
    <span className={`cb-tile ${size === 'lg' ? '' : `cb-tile--${size}`} cb-tile--${tile} cb-mark`} aria-hidden="true">
      {initial ?? <TerminalIcon />}
    </span>
  )
}

/** Who made a change, as the "By" column shows it: a mark and a name. */
export function ActorChip({ actor }: { actor: Actor }) {
  return (
    <span className="cb-actor">
      {actor.kind === 'agent' ? (
        <AgentMark client={actor.client} />
      ) : actor.kind === 'inbox' ? (
        <span className="cb-actor__glyph" aria-hidden="true">
          <MailIcon />
        </span>
      ) : (
        <span className="cb-tile cb-tile--sm cb-tile--interview cb-mark cb-mark--round" aria-hidden="true">
          Y
        </span>
      )}
      {actorName(actor)}
    </span>
  )
}
