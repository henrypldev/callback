import type { MergeTarget } from '@job-tracker/contracts/api'
import type { ApplicationDetail as ApplicationDetailModel, Note } from '@job-tracker/contracts/models'
import { INTERVIEW_KIND_LABELS, STATUS_LABELS } from '@job-tracker/contracts/types'
import type { EmailIntent } from '@job-tracker/contracts/types'
import { applicationAsText, nextRound } from '@job-tracker/domain/applications'
import { UNKNOWN_ROLE } from '@job-tracker/domain/emailPlan'
import { actorName, ago, clock, shortDate, weekdayDate } from '@job-tracker/domain/format'
import { createFileRoute, useNavigate, useRouter } from '@tanstack/react-router'
import { Button } from '@ui-sdk/react/button'
import { Tabs, TabsList, TabsPanel, TabsTab } from '@ui-sdk/react/tabs'
import { Schema } from 'effect'
import { useState } from 'react'

import { ActivityItem } from '~/components/ActivityItem'
import { AgentMark } from '~/components/Actor'
import { AgentJobs } from '~/components/AgentJobs'
import { ApplicationAside } from '~/components/ApplicationAside'
import { ApplicationForm } from '~/components/ApplicationForm'
import { Interviews } from '~/components/Interviews'
import { MergeDialog } from '~/components/MergeDialog'
import { Page, useNowDate } from '~/components/Shell'
import { CalendarTile } from '~/components/status'
import { CopyButton } from '~/components/ui/CopyButton'
import { CalendarIcon, CheckIcon, CrossIcon, MailIcon, SendIcon, VideoIcon } from '~/components/ui/icons'
import { api } from '~/lib/api'
import { download } from '~/lib/download'
import { interviewIcs } from '~/lib/ics'
import { useRootData } from '~/lib/root'

const TABS = ['overview', 'emails', 'activity'] as const

export const Route = createFileRoute('/applications/$id')({
  validateSearch: Schema.toStandardSchemaV1(Schema.Struct({ tab: Schema.optional(Schema.Literals(TABS)) })),
  loader: async ({ params }) => {
    const [app, mergeTargets, runs] = await Promise.all([
      api((c) => c.applications.get({ params })),
      api((c) => c.applications.mergeTargets({ params })),
      api((c) => c.agent.runs({ query: { applicationId: params.id } })),
    ])
    return { app, mergeTargets, runs }
  },
  component: ApplicationDetail,
})

type App = ApplicationDetailModel
type MergeTargets = ReadonlyArray<typeof MergeTarget.Type>

function ApplicationDetail() {
  const { app, mergeTargets, runs } = Route.useLoaderData()
  const { agent } = useRootData()
  const { tab = 'overview' } = Route.useSearch()
  const router = useRouter()
  const navigate = useNavigate({ from: '/applications/$id' })
  const [editing, setEditing] = useState(false)
  const now = useNowDate()
  const next = now ? nextRound(app.interviews, now) : undefined

  const refresh = () => router.invalidate()
  const mergeInto = async (targetId: string) => {
    await api((c) => c.applications.merge({ params: { id: app.id }, payload: { targetId } }))
    await navigate({ to: '/applications/$id', params: { id: targetId } })
  }
  const knownRole = app.role !== UNKNOWN_ROLE

  return (
    <Page
      width="full"
      crumbs={[{ label: 'Applications', to: '/applications' }, { label: app.company }]}
      actions={
        !editing && (
          <>
            <CopyButton text={() => applicationAsText(app)} label="Copy for an agent" visible="Copy for an agent" />
            <Button className="cb-btn cb-btn--secondary" onClick={() => setEditing(true)}>
              Edit
            </Button>
          </>
        )
      }
    >
      <div className="cb-detail">
        <div className="cb-detail__main space-y-8">
          <DuplicateHint company={app.company} targets={mergeTargets} onMerge={mergeInto} />

          <header className="flex items-center gap-4">
            <span className="cb-tile cb-tile--xl cb-tile--ink cb-mark" aria-hidden="true">
              {app.company.slice(0, 1).toUpperCase()}
            </span>
            <div className="min-w-0 flex-1">
              <h1 className="text-detail-title">{knownRole ? app.role : app.company}</h1>
              <p className="text-body text-secondary mt-1">
                {knownRole && `${app.company} · `}
                {app.location && `${app.location} · `}
                applied {now ? shortDate(app.appliedAt, now) : ''}
              </p>
            </div>
          </header>

          {editing ? (
            <ApplicationForm
              submitLabel="Save changes"
              initial={app}
              onCancel={() => setEditing(false)}
              onSave={async (values) => {
                await api((c) => c.applications.update({ params: { id: app.id }, payload: values }))
                setEditing(false)
                await refresh()
              }}
            />
          ) : (
            <Tabs
              value={tab}
              onValueChange={(value) => {
                const next = TABS.find((t) => t === value)
                void navigate({ search: next && next !== 'overview' ? { tab: next } : {}, replace: true })
              }}
            >
              <TabsList aria-label="Sections" className="cb-tabs">
                <TabsTab value="overview" className="cb-tabs__tab">
                  Overview
                </TabsTab>
                <TabsTab value="emails" className="cb-tabs__tab">
                  Emails <span className="cb-tabs__count">{app.emails.length}</span>
                </TabsTab>
                <TabsTab value="activity" className="cb-tabs__tab">
                  Activity <span className="cb-tabs__count">{app.activity.length}</span>
                </TabsTab>
              </TabsList>
              <TabsPanel value="overview" className="cb-tabs__panel space-y-10">
                {next && now && (
                  <section aria-labelledby="next-round" className="cb-next">
                    <CalendarTile when={next.at} size="lg" />
                    <div className="min-w-0 flex-1">
                      <h2 id="next-round" className="text-card-title">
                        {INTERVIEW_KIND_LABELS[next.kind]} interview
                      </h2>
                      <p className="text-body text-body-2">
                        {weekdayDate(next.at)}, {clock(next.at)} · round {next.round}
                        {next.notes && ` · ${next.notes}`}
                      </p>
                    </div>
                    <Button
                      className="cb-btn cb-btn--primary"
                      onClick={() =>
                        download(
                          `${app.company}-round-${next.round}.ics`,
                          interviewIcs({
                            uid: next.id,
                            title: `${app.company}: ${INTERVIEW_KIND_LABELS[next.kind]} interview`,
                            start: next.at,
                            description: [app.role, next.notes].filter(Boolean).join('\n'),
                            url: app.jobUrl,
                            now: new Date(),
                          }),
                          'text/calendar',
                        )
                      }
                    >
                      <CalendarIcon />
                      Add to calendar
                    </Button>
                  </section>
                )}

                <PrepNotes notes={app.prepNotes} now={now} />

                {agent.available && <AgentJobs app={app} runs={runs} running={agent.running} />}

                <Interviews
                  interviews={app.interviews}
                  onAdd={async (round) => {
                    await api((c) =>
                      c.applications.addInterview({
                        params: { id: app.id },
                        payload: { outcome: 'scheduled', ...round },
                      }),
                    )
                    await refresh()
                  }}
                  onOutcome={async (i, outcome) => {
                    await api((c) =>
                      c.interviews.update({
                        params: { id: i.id },
                        payload: { kind: i.kind, notes: i.notes, scheduledAt: i.scheduledAt, outcome },
                      }),
                    )
                    await refresh()
                  }}
                  onRemove={async (i) => {
                    await api((c) => c.interviews.delete({ params: { id: i.id } }))
                    await refresh()
                  }}
                />
              </TabsPanel>
              <TabsPanel value="emails" className="cb-tabs__panel">
                <Emails app={app} now={now} />
              </TabsPanel>
              <TabsPanel value="activity" className="cb-tabs__panel">
                {app.activity.length === 0 ? (
                  <p className="text-meta text-secondary">Nothing has changed yet.</p>
                ) : (
                  <ul className="cb-feed cb-feed--full" aria-label="Activity">
                    {app.activity.map((entry, i) => (
                      <ActivityItem
                        key={entry.id}
                        entry={entry}
                        now={now}
                        unread={false}
                        full
                        index={i}
                        linkToApplication={false}
                      />
                    ))}
                  </ul>
                )}
              </TabsPanel>
            </Tabs>
          )}
        </div>

        {!editing && <ApplicationAside app={app} mergeTargets={mergeTargets} onMerge={mergeInto} now={now} />}
      </div>
    </Page>
  )
}

/** Notes an agent (or you, over the API) wrote for the next round, with who wrote them. */
function PrepNotes({ notes, now }: { notes: ReadonlyArray<Note>; now: Date | null }) {
  return (
    <section aria-labelledby="prep-notes-heading" id="prep-notes" className="scroll-mt-6">
      <h2 id="prep-notes-heading" className="cb-section">
        Prep notes
      </h2>
      {notes.length === 0 ? (
        <p className="text-meta text-secondary">
          None yet. An agent can write them before your next round, from the job post and the company.
        </p>
      ) : (
        <div className="space-y-3">
          {notes.map((note) => (
            <article key={note.id} className="cb-prep">
              {note.title && <h3 className="cb-prep__title">{note.title}</h3>}
              <NoteBody body={note.body} />
              <p className="cb-prep__by">
                {note.author.kind === 'agent' && <AgentMark client={note.author.client} />}
                Written by {note.author.kind === 'you' ? 'you' : actorName(note.author)}
                {now && ` · ${ago(note.createdAt, now)}`}
              </p>
            </article>
          ))}
        </div>
      )}
    </section>
  )
}

type Block = { kind: 'p' | 'ul' | 'ol'; lines: Array<string> }

/** Agents write prep notes in light Markdown: "- " and "1. " lists, **bold**, bare links. Nothing else is interpreted. */
function NoteBody({ body }: { body: string }) {
  const blocks: Array<Block> = []
  for (const raw of body.split('\n')) {
    const line = raw.trim().replace(/^#+\s*/, '')
    if (line === '') {
      continue
    }
    const kind = /^[-•*]\s+/.test(line) ? 'ul' : /^\d+[.)]\s+/.test(line) ? 'ol' : 'p'
    const text = line.replace(/^([-•*]|\d+[.)])\s+/, '')
    const last = blocks.at(-1)
    if (last && kind !== 'p' && last.kind === kind) {
      last.lines.push(text)
    } else {
      blocks.push({ kind, lines: [text] })
    }
  }
  return (
    <div className="cb-prep__body">
      {blocks.map((block, i) => {
        if (block.kind === 'p') {
          return (
            <p key={i}>
              <Inline text={block.lines[0] ?? ''} />
            </p>
          )
        }
        const List = block.kind
        return (
          <List key={i}>
            {block.lines.map((line, j) => (
              <li key={j}>
                <Inline text={line} />
              </li>
            ))}
          </List>
        )
      })}
    </div>
  )
}

/** **bold** and http(s) links inside one line. */
function Inline({ text }: { text: string }) {
  return (
    <>
      {text.split(/(\*\*[^*]+\*\*|https?:\/\/\S+)/).map((part, i) =>
        part.startsWith('**') && part.endsWith('**') && part.length > 4 ? (
          <strong key={i}>{part.slice(2, -2)}</strong>
        ) : /^https?:\/\//.test(part) ? (
          <a key={i} href={part} target="_blank" rel="noreferrer" className="cb-link">
            {part.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')}
          </a>
        ) : (
          part
        ),
      )}
    </>
  )
}

/** Points out an application that looks like the same job, with a one-step merge. */
function DuplicateHint({
  company,
  targets,
  onMerge,
}: {
  company: string
  targets: MergeTargets
  onMerge: (targetId: string) => Promise<void>
}) {
  const likely = targets.filter((t) => t.likely)
  const [first] = likely
  if (!first) {
    return null
  }
  return (
    <div className="cb-group">
      <div className="cb-row">
        <div className="cb-row__main">
          <p className="text-body font-medium">Looks like a duplicate</p>
          <p className="cb-row__meta">
            {likely.length === 1
              ? `${first.company} · ${first.role} is also in your list, as ${STATUS_LABELS[first.status]}.`
              : `${likely.length} other applications look like ${company}.`}
          </p>
        </div>
        <MergeDialog
          company={company}
          targets={likely}
          trigger={{ label: 'Merge duplicate', className: 'cb-btn cb-btn--review' }}
          onMerge={onMerge}
        />
      </div>
    </div>
  )
}

const INTENT_LOOK: Record<EmailIntent, { tile: string; label: string; Icon: typeof MailIcon }> = {
  application_confirmation: { tile: 'applied', label: 'Confirmation', Icon: SendIcon },
  interview_invite: { tile: 'interview', label: 'Interview invite', Icon: VideoIcon },
  rejection: { tile: 'closed', label: 'Rejection', Icon: CrossIcon },
  offer: { tile: 'offer', label: 'Offer', Icon: CheckIcon },
  other: { tile: 'closed', label: 'Other', Icon: MailIcon },
}

function Emails({ app, now }: { app: App; now: Date | null }) {
  if (app.emails.length === 0) {
    return (
      <p className="text-meta text-secondary">
        No emails matched yet. Emails from {app.companyDomain ?? 'this company'} show up here once your mailbox is
        connected.
      </p>
    )
  }
  return (
    <ul className="cb-group" aria-label="Emails">
      {app.emails.map((e) => {
        const look = INTENT_LOOK[e.intent ?? 'other']
        return (
          <li key={e.id} className="cb-row">
            <span className={`cb-tile cb-tile--md cb-tile--${look.tile}`}>
              <look.Icon />
            </span>
            <div className="cb-row__main">
              <p className="text-body truncate font-medium">{e.subject}</p>
              <p className="cb-row__meta truncate">
                {e.fromName ?? e.fromAddress}
                {e.intent && e.intent !== 'other' && ` · ${look.label}`}
                {e.snippet && ` · ${e.snippet}`}
              </p>
            </div>
            <span className="cb-row__time">{now ? shortDate(e.receivedAt, now) : ''}</span>
          </li>
        )
      })}
    </ul>
  )
}
