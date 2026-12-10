import type { Viewer } from '@job-tracker/contracts/api'
import type { ApplicationSummary } from '@job-tracker/contracts/models'
import { STATUS_LABELS } from '@job-tracker/contracts/types'
import type { ApplicationStatus } from '@job-tracker/contracts/types'
import { Link, useNavigate } from '@tanstack/react-router'
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandGroupLabel,
  CommandInput,
  CommandItem,
  CommandList,
} from '@ui-sdk/react/command'
import { Dialog, DialogBackdrop, DialogContent, DialogTitle } from '@ui-sdk/react/dialog'
import { Fragment, useEffect, useState, useSyncExternalStore } from 'react'
import type { ReactNode } from 'react'

import { APP_NAME } from '~/brand'

import { STATUS_LOOK, StatusTile } from './status'
import { GearIcon, HomeIcon, MailIcon, PlugIcon, PlusIcon, SearchIcon } from './ui/icons'

/** Most advanced first, the order the sidebar lists them in. */
const PIPELINE: ReadonlyArray<ApplicationStatus> = ['offer', 'interviewing', 'applied', 'rejected', 'withdrawn']

const noSubscription = () => () => {}

/**
 * The browser's clock, or null while rendering on the server. The server may
 * run in another time zone (Docker defaults to UTC), so anything that says
 * "today" or "good morning" waits for the browser.
 */
export function useNow() {
  return useSyncExternalStore(
    noSubscription,
    () => Math.floor(Date.now() / 60_000),
    () => null,
  )
}

export function Sidebar({
  apps,
  mailbox,
  onSearch,
}: {
  apps: ReadonlyArray<ApplicationSummary>
  mailbox: Viewer['mailbox']
  onSearch: () => void
}) {
  const count = (s: ApplicationStatus) => apps.filter((a) => a.status === s).length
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
        <Link to="/" activeOptions={{ exact: true, includeSearch: true }} className="cb-nav__item">
          <HomeIcon />
          Home
        </Link>
        <Link to="/applications/new" className="cb-nav__item">
          <PlusIcon />
          Add application
        </Link>
        <Link to="/agents" className="cb-nav__item">
          <PlugIcon />
          Agents
        </Link>
        <Link to="/settings" className="cb-nav__item">
          <GearIcon />
          Settings
        </Link>
      </nav>

      <nav className="cb-nav" aria-label="Pipeline">
        <div className="cb-nav__label">Pipeline</div>
        {PIPELINE.map((s) => (
          <Link
            key={s}
            to="/"
            search={{ status: s }}
            activeOptions={{ exact: true, includeSearch: true }}
            className="cb-nav__item cb-nav__item--sm"
          >
            <span className="cb-nav__swatch" style={{ borderColor: STATUS_LOOK[s].dot }} aria-hidden="true" />
            {STATUS_LABELS[s]}
            <span className="cb-nav__end">{count(s)}</span>
          </Link>
        ))}
      </nav>

      <div className="cb-nav mt-auto">
        <div className="cb-nav__label">Connected</div>
        <Link to="/settings" className="cb-nav__item cb-nav__item--sm">
          <span className="cb-tile cb-tile--sm cb-tile--closed">
            <MailIcon />
          </span>
          Mailbox
          {mailbox?.status === 'login_failed' ? (
            <span className="cb-nav__end text-warning">Login failed</span>
          ) : mailbox?.startDate ? (
            <span className="cb-dot cb-dot--live cb-nav__end" role="img" aria-label="Syncing" />
          ) : (
            <span className="cb-nav__end">Not set up</span>
          )}
        </Link>
      </div>
    </aside>
  )
}

/** Mobile: a floating pill. The current tab shows its name; the rest are icons. */
export function TabBar() {
  const tabs = [
    { to: '/', label: 'Home', Icon: HomeIcon },
    { to: '/applications/new', label: 'Add', Icon: PlusIcon },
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

export type Crumb = { label: string; to?: '/' | '/settings' | '/agents' }

/**
 * Top of the sheet: where you are, and the page's own actions. Each page
 * renders one, so its actions can use the page's state.
 */
export function SheetBar({ crumbs, actions }: { crumbs: ReadonlyArray<Crumb>; actions?: ReactNode }) {
  return (
    <header className="cb-sheetbar">
      <nav aria-label="Breadcrumb" className="cb-crumbs">
        <Link to="/" className="cb-crumbs__root">
          {APP_NAME}
        </Link>
        {crumbs.map((c, i) => (
          <Fragment key={c.label}>
            <span aria-hidden="true">/</span>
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
  wide = false,
  children,
}: {
  crumbs: ReadonlyArray<Crumb>
  actions?: ReactNode
  /** The detail page lays out its own columns. */
  wide?: boolean
  children: ReactNode
}) {
  return (
    <>
      <SheetBar crumbs={crumbs} actions={actions} />
      <div className={wide ? 'app-content app-content--wide' : 'app-content'}>{children}</div>
    </>
  )
}

const PAGES = [
  { value: 'page:home', label: 'Home', to: '/', Icon: HomeIcon },
  { value: 'page:new', label: 'Add application', to: '/applications/new', Icon: PlusIcon },
  { value: 'page:agents', label: 'Agents', to: '/agents', Icon: PlugIcon },
  { value: 'page:settings', label: 'Settings', to: '/settings', Icon: GearIcon },
  { value: 'page:import', label: 'Import past emails', to: '/import', Icon: MailIcon },
] as const

/** ⌘K: jump to an application or a page. */
export function SearchDialog({
  apps,
  open,
  onOpenChange,
}: {
  apps: ReadonlyArray<ApplicationSummary>
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const navigate = useNavigate()

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === 'k' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault()
        onOpenChange(!open)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onOpenChange])

  function run(value: string) {
    onOpenChange(false)
    const page = PAGES.find((p) => p.value === value)
    if (page) {
      void navigate({ to: page.to })
    } else {
      void navigate({ to: '/applications/$id', params: { id: value } })
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogBackdrop className="cb-backdrop" />
      <DialogContent className="cb-dialog cb-palette">
        <DialogTitle className="sr-only">Search</DialogTitle>
        <Command onAction={run} filter="contains" className="cb-command">
          <div className="cb-command__field">
            <SearchIcon aria-hidden="true" />
            <CommandInput aria-label="Search applications and pages" placeholder="Search applications…" />
          </div>
          <CommandEmpty className="cb-command__empty">Nothing matches.</CommandEmpty>
          <CommandList className="cb-command__list">
            {apps.length > 0 && (
              <CommandGroup>
                <CommandGroupLabel className="cb-command__label">Applications</CommandGroupLabel>
                {apps.map((a) => (
                  <CommandItem
                    key={a.id}
                    value={a.id}
                    keywords={[a.company, a.role, STATUS_LABELS[a.status]]}
                    className="cb-command__item"
                  >
                    <StatusTile status={a.status} size="sm" />
                    <span className="min-w-0 flex-1 truncate">
                      {a.company} <span className="text-secondary">· {a.role}</span>
                    </span>
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
            <CommandGroup>
              <CommandGroupLabel className="cb-command__label">Go to</CommandGroupLabel>
              {PAGES.map((p) => (
                <CommandItem key={p.value} value={p.value} keywords={[p.label]} className="cb-command__item">
                  <span className="cb-command__glyph">
                    <p.Icon />
                  </span>
                  {p.label}
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </DialogContent>
    </Dialog>
  )
}

/** Sidebar + sheet + mobile tab bar, with the search palette they share. */
export function AppFrame({
  apps,
  mailbox,
  children,
}: {
  apps: ReadonlyArray<ApplicationSummary>
  mailbox: Viewer['mailbox']
  children: ReactNode
}) {
  const [searching, setSearching] = useState(false)
  return (
    <div className="app">
      <Sidebar apps={apps} mailbox={mailbox} onSearch={() => setSearching(true)} />
      <main className="app-sheet">{children}</main>
      <TabBar />
      <SearchDialog apps={apps} open={searching} onOpenChange={setSearching} />
    </div>
  )
}
