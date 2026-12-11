import type { Question } from '@job-tracker/contracts/models'
import type { QuestionAnswer } from '@job-tracker/contracts/types'
import { comingUp } from '@job-tracker/domain/applications'
import { daysBetween, longDate } from '@job-tracker/domain/format'
import { Link, createFileRoute, useRouter } from '@tanstack/react-router'
import { Button } from '@ui-sdk/react/button'

import { ActivityItem, useUnreadDots } from '~/components/ActivityItem'
import { NeedsYou } from '~/components/NeedsYou'
import { Page, useNowDate } from '~/components/Shell'
import { CalendarTile } from '~/components/status'
import { InboxIcon, MailIcon, PlusIcon, SendIcon } from '~/components/ui/icons'
import { api } from '~/lib/api'
import { useRootData } from '~/lib/root'
import { useViewer } from '~/lib/viewer'

export const Route = createFileRoute('/')({
  loader: () => api((c) => c.activity.list({ query: { limit: 60 } })),
  component: Home,
})

function greeting(now: Date | null) {
  if (now === null) {
    return 'Hello'
  }
  const hour = now.getHours()
  return hour < 5 ? 'Good evening' : hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'
}

const NUMBERS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine']

function subtitle(open: number) {
  if (open === 0) {
    return 'You’re all caught up.'
  }
  const n = NUMBERS[open] ?? String(open)
  return `${n} ${open === 1 ? 'thing needs' : 'things need'} you today.`
}

/** The collapse animation's length (styles.css, .cb-question). The list refetches after it. */
const COLLAPSE_MS = 420

function Home() {
  const { apps, questions } = useRootData()
  const { entries } = Route.useLoaderData()
  const viewer = useViewer()
  const router = useRouter()
  const mailbox = viewer.mailbox
  const now = useNowDate()
  const today = now ? entries.filter((e) => daysBetween(e.at, now) === 0 && e.change.kind !== 'asked') : []
  const isUnread = useUnreadDots(today)
  const soon = now ? comingUp(apps, now).slice(0, 6) : []
  const syncing = mailbox?.startDate && !mailbox.caughtUp && mailbox.progress < 1 && mailbox.status === 'active'

  async function answer(q: Question, value: QuestionAnswer) {
    await api((c) => c.questions.answer({ params: { id: q.id }, payload: { answer: value } }))
    await new Promise((resolve) => {
      setTimeout(resolve, COLLAPSE_MS)
    })
    await router.invalidate()
  }

  return (
    <Page crumbs={[{ label: 'Home' }]}>
      <div className="space-y-12">
        <header className="space-y-1">
          <p className="text-meta text-secondary min-h-[1lh]">{now && longDate(now)}</p>
          <h1 className="text-greeting">{greeting(now)}</h1>
          <p className="text-lead text-secondary">
            {apps.length === 0 && questions.length === 0
              ? mailbox?.startDate
                ? 'We’re reading your inbox. Applications appear here as we find them.'
                : 'Add the jobs you’ve applied to, or connect your mailbox in Settings.'
              : subtitle(questions.length)}
          </p>
        </header>

        {syncing && (
          <div className="cb-group">
            <div className="cb-row">
              <span className="cb-tile cb-tile--md cb-tile--closed">
                <InboxIcon />
              </span>
              <div className="cb-row__main">
                <p className="text-body font-medium">Still reading your inbox</p>
                <p className="cb-row__meta">New finds show up here as they come in.</p>
              </div>
              <span className="cb-row__time">{Math.round(mailbox.progress * 100)}%</span>
            </div>
          </div>
        )}

        {questions.length > 0 && <NeedsYou questions={questions} now={now} onAnswer={answer} />}

        {apps.length > 0 && (
          <section aria-labelledby="today-heading">
            <h2 id="today-heading" className="cb-section">
              Today <span className="cb-section__count">{today.length}</span>
            </h2>
            {today.length > 0 ? (
              <ul className="cb-feed">
                {today.slice(0, 8).map((entry, i) => (
                  <ActivityItem
                    key={entry.id}
                    entry={entry}
                    now={now}
                    unread={isUnread(entry)}
                    full={false}
                    index={i}
                  />
                ))}
              </ul>
            ) : (
              <p className="text-meta text-secondary">{now ? 'Nothing has changed today yet.' : ''}</p>
            )}
            {today.length > 8 && (
              <Link to="/activity" className="cb-link mt-3 inline-block">
                See all {today.length} in Activity
              </Link>
            )}
          </section>
        )}

        {soon.length > 0 && (
          <section aria-labelledby="soon-heading">
            <h2 id="soon-heading" className="cb-section">
              Coming up <span className="cb-section__count">{soon.length}</span>
            </h2>
            <ul className="cb-soon">
              {soon.map((item, i) => (
                <li key={item.key} style={{ '--i': i }}>
                  <Link
                    to="/applications/$id"
                    params={{ id: item.applicationId }}
                    className={`cb-soon__card cb-soon__card--${item.tile}`}
                  >
                    <CalendarTile when={item.at} tone={item.tile} />
                    <span className="flex flex-col gap-0.5">
                      <span className="font-medium">{item.title}</span>
                      <span className="text-meta text-body-2">{item.meta}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        {apps.length < 5 && !mailbox?.startDate && (
          <Link to="/import" className="cb-group block">
            <div className="cb-row cb-row--hover">
              <span className="cb-tile cb-tile--md cb-tile--applied">
                <MailIcon />
              </span>
              <div className="cb-row__main">
                <p className="text-body font-medium">Bring in jobs you applied to before</p>
                <p className="cb-row__meta">Import a Google Takeout file, or connect your mailbox in Settings.</p>
              </div>
            </div>
          </Link>
        )}

        {apps.length === 0 && (
          <div className="cb-group">
            <div className="cb-group__body flex flex-col items-center py-12 text-center">
              <span className="cb-tile cb-tile--applied">
                <SendIcon />
              </span>
              <p className="text-card-title mt-4">Nothing here yet</p>
              <p className="text-meta text-secondary mt-1 max-w-sm">
                One application at a time. You’ll always know where each one stands.
              </p>
              <Button render={<Link to="/applications/new" />} className="cb-btn cb-btn--primary mt-5">
                <PlusIcon />
                Add your first application
              </Button>
            </div>
          </div>
        )}
      </div>
    </Page>
  )
}
