import type { SearchResults } from '@job-tracker/contracts/api'
import type { ApplicationSummary } from '@job-tracker/contracts/models'
import { PIPELINE_GROUP_LABELS, PIPELINE_GROUP_OF, STATUS_LABELS } from '@job-tracker/contracts/types'
import type { ApplicationStatus } from '@job-tracker/contracts/types'
import { changedAt, nextStep } from '@job-tracker/domain/applications'
import { ago } from '@job-tracker/domain/format'
import { useNavigate, useRouter } from '@tanstack/react-router'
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
import { useEffect, useState } from 'react'

import { api } from '~/lib/api'
import { copyText } from '~/lib/clipboard'

import { useNowDate } from './Shell'
import { StatusTile } from './status'
import {
  ArrowRightIcon,
  CopyIcon,
  GearIcon,
  GridIcon,
  HomeIcon,
  MailIcon,
  NoteIcon,
  PlugIcon,
  PlusIcon,
  PulseIcon,
} from './ui/icons'

const PAGES = [
  { value: 'page:home', to: '/', label: 'Home', Icon: HomeIcon },
  { value: 'page:applications', to: '/applications', label: 'Applications', Icon: GridIcon },
  { value: 'page:activity', to: '/activity', label: 'Activity', Icon: PulseIcon },
  { value: 'page:agents', to: '/agents', label: 'Agents', Icon: PlugIcon },
  { value: 'page:settings', to: '/settings', label: 'Settings', Icon: GearIcon },
  { value: 'page:new', to: '/applications/new', label: 'Add an application', Icon: PlusIcon },
  { value: 'page:import', to: '/import', label: 'Import past emails', Icon: MailIcon },
] as const

/** Where a search result's application goes next: one step along the pipeline. */
const FORWARD: Partial<Record<ApplicationStatus, ApplicationStatus>> = {
  applied: 'interviewing',
  interviewing: 'offer',
}

const contains = (text: string, q: string) => text.toLowerCase().includes(q.toLowerCase())

/** The part of `text` that matched, highlighted. */
function Hit({ text, q }: { text: string; q: string }) {
  const at = q ? text.toLowerCase().indexOf(q.toLowerCase()) : -1
  if (at < 0) {
    return <>{text}</>
  }
  return (
    <>
      {text.slice(0, at)}
      <mark className="cb-hit">{text.slice(at, at + q.length)}</mark>
      {text.slice(at + q.length)}
    </>
  )
}

/**
 * ⌘K: applications and emails (the server searches emails), plus actions on
 * the best match: move it along, open its prep notes, copy the MCP link.
 */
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
  const router = useRouter()
  const [query, setQuery] = useState('')
  const [emails, setEmails] = useState<(typeof SearchResults.Type)['emails']>([])
  const [notice, setNotice] = useState<string | null>(null)
  const q = query.trim()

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

  useEffect(() => {
    if (q.length < 2) {
      return
    }
    let current = true
    const timer = setTimeout(() => {
      void api((c) => c.account.search({ query: { q } }))
        .then((results) => current && setEmails(results.emails.slice(0, 5)))
        .catch(() => current && setEmails([]))
    }, 150)
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [q])

  const now = useNowDate()
  const matches = (
    q
      ? apps.filter((a) => contains(a.company, q) || contains(a.role, q))
      : apps.toSorted((a, b) => +changedAt(b) - +changedAt(a))
  ).slice(0, q ? 6 : 5)
  const top = q ? matches[0] : undefined
  const forward = top ? FORWARD[top.status] : undefined
  // Emails from the last search, only while the query is long enough to have searched.
  const found = q.length >= 2 ? emails : []
  const pages = PAGES.filter((p) => !q || contains(p.label, q))

  // What each item does, by its value. Built with the items, so a value never needs parsing.
  const actions = new Map<string, () => Promise<void>>()
  const go = (to: () => Promise<void>) => async () => {
    onOpenChange(false)
    await to()
  }
  for (const a of matches) {
    actions.set(
      `app:${a.id}`,
      go(() => navigate({ to: '/applications/$id', params: { id: a.id } })),
    )
  }
  for (const e of found) {
    const appId = e.applicationId
    if (appId) {
      actions.set(
        `email:${e.id}`,
        go(() => navigate({ to: '/applications/$id', params: { id: appId }, search: { tab: 'emails' } })),
      )
    }
  }
  if (top && forward) {
    actions.set(`move:${top.id}`, async () => {
      await api((c) => c.applications.setStatus({ params: { id: top.id }, payload: { status: forward } }))
      onOpenChange(false)
      await router.invalidate()
    })
  }
  if (top) {
    actions.set(
      `prep:${top.id}`,
      go(() => navigate({ to: '/applications/$id', params: { id: top.id }, hash: 'prep-notes' })),
    )
  }
  actions.set('copy-mcp', async () => {
    await copyText(`${window.location.origin}/mcp`)
    setNotice('Copied the MCP link')
  })
  for (const p of pages) {
    actions.set(
      p.value,
      go(() => navigate({ to: p.to })),
    )
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next)
        if (!next) {
          setQuery('')
          setNotice(null)
        }
      }}
    >
      <DialogBackdrop className="cb-backdrop" />
      <DialogContent className="cb-dialog cb-palette">
        <DialogTitle className="sr-only">Search</DialogTitle>
        <Command
          onAction={(value) => actions.get(value)?.()}
          filter={false}
          query={query}
          onQueryChange={setQuery}
          className="cb-command"
        >
          <div className="cb-command__field">
            <CommandInput aria-label="Search applications, emails and actions" placeholder="Search…" />
            <kbd className="cb-command__esc" aria-hidden="true">
              esc
            </kbd>
          </div>
          <CommandEmpty className="cb-command__empty">Nothing matches “{q}”.</CommandEmpty>
          <CommandList className="cb-command__list">
            {matches.length > 0 && (
              <CommandGroup>
                <CommandGroupLabel className="cb-command__label">{q ? 'Applications' : 'Recent'}</CommandGroupLabel>
                {matches.map((a) => (
                  <CommandItem key={a.id} value={`app:${a.id}`} className="cb-command__item">
                    <StatusTile status={a.status} size="sm" />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate">
                        <Hit text={a.company} q={q} /> — <Hit text={a.role} q={q} />
                      </span>
                      <span className="cb-command__meta truncate">
                        {PIPELINE_GROUP_LABELS[PIPELINE_GROUP_OF[a.status]]}
                        {now && ` · ${nextStep(a, now).text}`}
                      </span>
                    </span>
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
            {found.length > 0 && (
              <CommandGroup>
                <CommandGroupLabel className="cb-command__label">Emails</CommandGroupLabel>
                {found.map((e) => (
                  <CommandItem
                    key={e.id}
                    value={`email:${e.id}`}
                    disabled={!e.applicationId}
                    className="cb-command__item"
                  >
                    <span className="cb-command__glyph">
                      <MailIcon />
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate">
                        <Hit text={e.fromName ?? e.fromAddress} q={q} /> · <Hit text={e.subject} q={q} />
                      </span>
                      {e.snippet && <span className="cb-command__meta truncate">{e.snippet}</span>}
                    </span>
                    <span className="cb-command__meta">{now && ago(e.receivedAt, now)}</span>
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
            <CommandGroup>
              <CommandGroupLabel className="cb-command__label">Actions</CommandGroupLabel>
              {top && forward && (
                <CommandItem value={`move:${top.id}`} className="cb-command__item">
                  <span className="cb-command__glyph">
                    <ArrowRightIcon />
                  </span>
                  Move {top.company} to {STATUS_LABELS[forward]}
                </CommandItem>
              )}
              {top && (
                <CommandItem value={`prep:${top.id}`} className="cb-command__item">
                  <span className="cb-command__glyph">
                    <NoteIcon />
                  </span>
                  Open {top.company} prep notes
                </CommandItem>
              )}
              <CommandItem value="copy-mcp" className="cb-command__item">
                <span className="cb-command__glyph">
                  <CopyIcon />
                </span>
                <span className="flex-1">{notice ?? 'Copy the MCP link for agents'}</span>
              </CommandItem>
            </CommandGroup>
            {pages.length > 0 && (
              <CommandGroup>
                <CommandGroupLabel className="cb-command__label">Go to</CommandGroupLabel>
                {pages.map((p) => (
                  <CommandItem key={p.value} value={p.value} className="cb-command__item">
                    <span className="cb-command__glyph">
                      <p.Icon />
                    </span>
                    {p.label}
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
          </CommandList>
          <div className="cb-command__foot" aria-hidden="true">
            <span>
              <kbd>↑</kbd>
              <kbd>↓</kbd> Move
            </span>
            <span>
              <kbd>↵</kbd> Open
            </span>
            <span>
              <kbd>esc</kbd> Close
            </span>
          </div>
        </Command>
      </DialogContent>
    </Dialog>
  )
}
