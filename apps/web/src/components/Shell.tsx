import type { AgentRun } from '@job-tracker/contracts/models'
import { AGENT_JOB_LABELS, PIPELINE_GROUP_LABELS } from '@job-tracker/contracts/types'
import type { PipelineGroup } from '@job-tracker/contracts/types'
import { groupCounts } from '@job-tracker/domain/applications'
import { Link } from '@tanstack/react-router'
import { Fragment, useState, useSyncExternalStore } from 'react'
import type { ReactNode } from 'react'

import { APP_NAME } from '~/brand'
import { connectedAgents } from '~/lib/root'
import type { RootData } from '~/lib/root'

import { AgentMark } from './Actor'
import { SearchDialog } from './Search'
import { GearIcon, GridIcon, HomeIcon, PlugIcon, PulseIcon, SearchIcon } from './ui/icons'

const noSubscription = () => () => {}

/**
 * The browser's clock, in whole minutes, or null while rendering on the
 * server. The server may run in another time zone (Docker defaults to UTC),
 * so anything that says "today" or "good morning" waits for the browser.
 */
export function useNow() {
  return useSyncExternalStore(
    noSubscription,
    () => Math.floor(Date.now() / 60_000),
    () => null,
  )
}

/** useNow() as a Date. */
export function useNowDate(): Date | null {
  const minute = useNow()
  return minute === null ? null : new Date(minute * 60_000)
}

/** The pipeline swatch colours, by group. */
export const GROUP_DOT: Record<PipelineGroup, string> = {
  offer: 'var(--live)',
  talking: 'var(--accent)',
  applied: 'var(--purple)',
  closed: 'var(--tile-closed-bottom)',
}

/** How many agents are connected: one per app with a token, plus the built-in one when it can run. */
export const agentCount = (root: RootData) => connectedAgents(root.tokens).length + (root.agent.available ? 1 : 0)

export function Sidebar({ root, onSearch }: { root: RootData; onSearch: () => void }) {
  const { apps, tokens, agent } = root
  const counts = groupCounts(apps)
  const agents = connectedAgents(tokens)
  return (
    <aside className="app-sidebar">
      <Link to="/" className="cb-workspace">
        <span className="cb-workspace__avatar" aria-hidden="true">
          {APP_NAME.slice(0, 1)}
        </span>
        <span className="cb-workspace__text">
          <span className="cb-workspace__name">Job search</span>
          <span className="cb-workspace__meta">
            {apps.length} {apps.length === 1 ? 'application' : 'applications'}
          </span>
        </span>
      </Link>

      <button type="button" className="cb-search" onClick={onSearch}>
        <SearchIcon />
        <span className="flex-1 text-left">Search</span>
        <kbd aria-hidden="true">⌘</kbd>
        <kbd aria-hidden="true">K</kbd>
      </button>

      <nav className="cb-nav" aria-label="Main">
        <Link to="/" activeOptions={{ exact: true }} className="cb-nav__item">
          <HomeIcon />
          Home
        </Link>
        <Link to="/applications" activeOptions={{ exact: false, includeSearch: false }} className="cb-nav__item">
          <GridIcon />
          Applications
          <span className="cb-nav__end">{apps.length}</span>
        </Link>
        <Link to="/activity" className="cb-nav__item">
          <PulseIcon />
          Activity
        </Link>
        <Link to="/agents" className="cb-nav__item">
          <PlugIcon />
          Agents
          <span className="cb-nav__end">{agentCount(root)}</span>
        </Link>
      </nav>

      <nav className="cb-nav" aria-label="Pipeline">
        <div className="cb-nav__label">Pipeline</div>
        {PIPELINE_ORDER.map((group) => (
          <Link
            key={group}
            to="/applications"
            search={{ filter: group }}
            activeOptions={{ includeSearch: true }}
            className="cb-nav__item cb-nav__item--sm"
          >
            <span className="cb-nav__swatch" style={{ borderColor: GROUP_DOT[group] }} aria-hidden="true" />
            {PIPELINE_GROUP_LABELS[group]}
            <span className="cb-nav__end">{counts[group]}</span>
          </Link>
        ))}
      </nav>

      <div className="mt-auto flex flex-col gap-4">
        {agent.running && <AgentAtWork run={agent.running} />}
        {(agents.length > 0 || agent.available) && (
          <nav className="cb-nav" aria-label="Connected agents">
            <div className="cb-nav__label">Connected agents</div>
            {agents.map((a) => (
              <Link
                key={a.client}
                to="/agents"
                hash={a.client}
                activeOptions={{ includeHash: true }}
                className="cb-nav__item cb-nav__item--sm"
              >
                <AgentMark client={a.client} />
                {a.name}
                <span className="cb-dot cb-dot--live cb-nav__end" role="img" aria-label="Connected" />
              </Link>
            ))}
            {agent.available && (
              <Link
                to="/agents"
                hash="builtin"
                activeOptions={{ includeHash: true }}
                className="cb-nav__item cb-nav__item--sm"
              >
                <AgentMark client="callback" />
                {APP_NAME}
                <span
                  className={`cb-dot cb-nav__end ${agent.running ? 'cb-dot--live cb-dot--pulse' : 'cb-dot--live'}`}
                  role="img"
                  aria-label={agent.running ? 'Working' : 'Ready'}
                />
              </Link>
            )}
          </nav>
        )}
        <nav className="cb-nav" aria-label="More">
          <Link to="/settings" className="cb-nav__item">
            <GearIcon />
            Settings
          </Link>
        </nav>
      </div>
    </aside>
  )
}

/** The sidebar lists the pipeline most advanced first. */
const PIPELINE_ORDER: ReadonlyArray<PipelineGroup> = ['offer', 'talking', 'applied', 'closed']

/** "Callback is updating Figma…": shown only while the built-in agent runs, with a light passing over it. */
export function AgentAtWork({ run }: { run: AgentRun }) {
  const job = AGENT_JOB_LABELS[run.job].title.toLowerCase()
  return (
    <p className="cb-presence" role="status">
      <AgentMark client="callback" />
      <span className="min-w-0 truncate">
        {APP_NAME} is {run.status === 'queued' ? 'about to' : 'working:'} {job}
        {run.company ? ` for ${run.company}` : ''}…
      </span>
    </p>
  )
}

/** Mobile: a floating pill. The current tab shows its name; the rest are icons. */
export function TabBar() {
  const tabs = [
    { to: '/', label: 'Home', Icon: HomeIcon },
    { to: '/applications', label: 'Applications', Icon: GridIcon },
    { to: '/activity', label: 'Activity', Icon: PulseIcon },
    { to: '/agents', label: 'Agents', Icon: PlugIcon },
    { to: '/settings', label: 'Settings', Icon: GearIcon },
  ] as const
  return (
    <nav className="cb-tabbar app-tabbar" aria-label="Tabs">
      {tabs.map(({ to, label, Icon }) => (
        <Link
          key={to}
          to={to}
          activeOptions={{ exact: to === '/', includeSearch: false }}
          className="cb-tabbar__tab"
          aria-label={label}
        >
          <Icon />
          <span className="cb-tabbar__label">{label}</span>
        </Link>
      ))}
    </nav>
  )
}

export type Crumb = { label: string; to?: '/' | '/settings' | '/agents' | '/applications' }

/**
 * Top of the sheet: where you are, and the page's own actions. Each page
 * renders one, so its actions can use the page's state.
 */
export function SheetBar({ crumbs, actions }: { crumbs: ReadonlyArray<Crumb>; actions?: ReactNode }) {
  return (
    <header className="cb-sheetbar">
      <nav aria-label="Breadcrumb" className="cb-crumbs">
        {crumbs[0]?.to ? null : (
          <>
            <Link to="/" className="cb-crumbs__root">
              {APP_NAME}
            </Link>
            <span aria-hidden="true">/</span>
          </>
        )}
        {crumbs.map((c, i) => (
          <Fragment key={c.label}>
            {i > 0 && <span aria-hidden="true">/</span>}
            {c.to && i < crumbs.length - 1 ? (
              <Link to={c.to}>{c.label}</Link>
            ) : (
              <span aria-current={i === crumbs.length - 1 ? 'page' : undefined} className="cb-crumbs__here">
                {c.label}
              </span>
            )}
          </Fragment>
        ))}
      </nav>
      {actions && <div className="cb-sheetbar__actions">{actions}</div>}
    </header>
  )
}

/** One page inside the sheet: its bar, then content at reading width. */
export function Page({
  crumbs,
  actions,
  width = 'reading',
  children,
}: {
  crumbs: ReadonlyArray<Crumb>
  actions?: ReactNode
  /** `table` for the Applications page; `full` for the detail page, which lays out its own columns. */
  width?: 'reading' | 'table' | 'full'
  children: ReactNode
}) {
  return (
    <>
      <SheetBar crumbs={crumbs} actions={actions} />
      <div className={`app-content app-content--${width}`}>{children}</div>
    </>
  )
}

/** Sidebar + sheet + mobile tab bar, with the search palette they share. */
export function AppFrame({ root, children }: { root: RootData; children: ReactNode }) {
  const [searching, setSearching] = useState(false)
  return (
    <div className="app">
      <Sidebar root={root} onSearch={() => setSearching(true)} />
      <main className="app-sheet">
        {root.agent.running && (
          <div className="app-presence">
            <AgentAtWork run={root.agent.running} />
          </div>
        )}
        {children}
      </main>
      <TabBar />
      <SearchDialog apps={root.apps} open={searching} onOpenChange={setSearching} />
    </div>
  )
}
