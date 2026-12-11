import type { ApplicationDetail, Question } from '@job-tracker/contracts/models'
import { INTERVIEW_KIND_LABELS, STATUS_LABELS } from '@job-tracker/contracts/types'
import { nextRound } from '@job-tracker/domain/applications'
import { UNKNOWN_ROLE } from '@job-tracker/domain/emailPlan'
import { actorName, clock, daysBetween } from '@job-tracker/domain/format'
import { LinearGradient } from 'expo-linear-gradient'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useEffect, useRef, useState } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { ActionsSheet, StatusSheet } from '~/features/ApplicationActions'
import type { Action } from '~/features/ApplicationActions'
import { ApplicationDetails, ApplicationEmails } from '~/features/ApplicationDetails'
import { ApplicationForm } from '~/features/ApplicationForm'
import { ApplicationHistory } from '~/features/ApplicationHistory'
import { Interviews } from '~/features/Interviews'
import { MergeSheet } from '~/features/MergeSheet'
import { ReviewSheet } from '~/features/ReviewSheet'
import { errorMessage } from '~/lib/api'
import { useApi } from '~/lib/connection'
import { useNow } from '~/lib/format'
import { useResource } from '~/lib/resource'
import { Button, Notice } from '~/ui/controls'
import { BackIcon, MoreIcon, QuestionIcon } from '~/ui/icons'
import { Confirm, Group, Loading, Row, RoundButton, Screen, Section, Sheet } from '~/ui/layout'
import { DropIn, MS, animateNextLayout } from '~/ui/motion'
import { DateTile, StatusPill, Tile } from '~/ui/status'
import { Text } from '~/ui/text'
import { FONT, RADIUS, useTheme } from '~/ui/theme'

type Panel = 'actions' | 'status' | 'emails' | Action

/** Room under the page for the fixed bar, so the last section scrolls clear of it. */
const FOOTER = 64

export default function ApplicationScreen() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const api = useApi()
  const router = useRouter()
  const now = useNow()
  const detail = useResource(
    async () => {
      const [app, mergeTargets] = await Promise.all([
        api((c) => c.applications.get({ params: { id } })),
        api((c) => c.applications.mergeTargets({ params: { id } })),
      ])
      return { app, mergeTargets }
    },
    ['applications', 'questions', 'activity'],
    id,
  )
  const [panel, setPanel] = useState<Panel | null>(null)
  const [reviewing, setReviewing] = useState<Question | null>(null)
  const [answered, setAnswered] = useState<ReadonlySet<string>>(new Set())
  const [deletePending, setDeletePending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const handoff = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(
    () => () => {
      if (handoff.current) {
        clearTimeout(handoff.current)
      }
    },
    [],
  )

  if (!detail.data) {
    return detail.error ? (
      <Screen top>
        <TopBar />
        <Notice testID="detail-error">{detail.error}</Notice>
        <Button testID="detail-back" label="Back to applications" onPress={() => router.dismissTo('/applications')} />
      </Screen>
    ) : (
      <Loading />
    )
  }

  const { app, mergeTargets } = detail.data
  const likely = mergeTargets.filter((target) => target.likely)
  const questions = app.questions.filter((q) => !answered.has(q.id))
  const close = () => setPanel(null)

  /** One sheet at a time: the actions sheet leaves before the next one rises. */
  function openFromActions(action: Action) {
    setPanel(null)
    handoff.current = setTimeout(() => setPanel(action), MS.exit + 60)
  }

  /** Runs a write, shows its error, and reloads so the screen matches the server. */
  async function write<A>(action: () => Promise<A>): Promise<void> {
    setError(null)
    try {
      await action()
    } catch (error_) {
      setError(errorMessage(error_))
      throw error_
    }
    animateNextLayout()
    await detail.reload()
  }

  async function mergeInto(targetId: string) {
    await api((c) => c.applications.merge({ params: { id: app.id }, payload: { targetId } }))
    router.replace({ pathname: '/applications/[id]', params: { id: targetId } })
  }

  async function remove() {
    setDeletePending(true)
    setDeleteError(null)
    try {
      await api((c) => c.applications.delete({ params: { id: app.id } }))
      setPanel(null)
      router.dismissTo('/applications')
    } catch (error_) {
      setDeleteError(errorMessage(error_))
    } finally {
      setDeletePending(false)
    }
  }

  return (
    <View style={{ flex: 1 }}>
      <Screen
        top
        testID="detail-screen"
        footer={FOOTER}
        refreshing={detail.refreshing}
        onRefresh={() => void detail.reload()}
      >
        <TopBar onMore={() => setPanel('actions')} />
        <Hero app={app} />
        {error ? <Notice testID="detail-write-error">{error}</Notice> : null}
        {likely.length > 0 ? (
          <Group testID="duplicate-hint">
            <Row
              title="Looks like a duplicate"
              meta={
                likely.length === 1 && likely[0]
                  ? `${likely[0].company} · ${likely[0].role} is also in your list, as ${STATUS_LABELS[likely[0].status]}.`
                  : `${likely.length} other applications look like ${app.company}.`
              }
              trailing={
                <Button
                  testID="merge-duplicate"
                  label="Merge"
                  variant="review"
                  compact
                  onPress={() => setPanel('merge')}
                />
              }
            />
          </Group>
        ) : null}
        <NextRound app={app} now={now} />
        {questions.length > 0 ? (
          <Section title="Needs you" count={questions.length} testID="needs-you">
            <Group>
              {questions.map((q) => (
                <Row
                  key={q.id}
                  testID={`question-${q.id}`}
                  titleLines={3}
                  leading={
                    <Tile kind="needs">
                      <QuestionIcon color="#fff" size={18} />
                    </Tile>
                  }
                  title={q.text}
                  meta={`Asked by ${actorName(q.askedBy)}`}
                  trailing={
                    <Button testID={`review-${q.id}`} label="Review" variant="review" onPress={() => setReviewing(q)} />
                  }
                />
              ))}
            </Group>
          </Section>
        ) : null}
        {app.prepNotes.map((note) => (
          <Section
            key={note.id}
            testID={`prep-note-${note.id}`}
            title={note.title ?? 'Prep notes'}
            end={
              <Text variant="rowMeta" tone="secondary">
                by {note.author.kind === 'you' ? 'you' : actorName(note.author)}
              </Text>
            }
          >
            <Note body={note.body} />
          </Section>
        ))}
        <ApplicationHistory activity={app.activity} now={now} />
        <Interviews
          interviews={app.interviews}
          onAdd={(round) =>
            write(() => api((c) => c.applications.addInterview({ params: { id: app.id }, payload: round })))
          }
          onUpdate={(interview, round) =>
            write(() => api((c) => c.interviews.update({ params: { id: interview.id }, payload: round })))
          }
          onRemove={(interview) => write(() => api((c) => c.interviews.delete({ params: { id: interview.id } })))}
        />
        <ApplicationDetails app={app} />
      </Screen>

      <Footer onEmails={() => setPanel('emails')} onStatus={() => setPanel('status')} />

      <ActionsSheet
        visible={panel === 'actions'}
        company={app.company}
        mergeHint={
          mergeTargets.length === 0
            ? null
            : likely[0]
              ? `Looks like ${likely[0].company} · ${likely[0].role}`
              : 'Fold it into another application'
        }
        onClose={close}
        onPick={openFromActions}
      />
      <StatusSheet
        visible={panel === 'status'}
        status={app.status}
        onClose={close}
        onPick={(status) => {
          setPanel(null)
          if (status !== app.status) {
            void write(() =>
              api((c) => c.applications.setStatus({ params: { id: app.id }, payload: { status } })),
            ).catch(() => {})
          }
        }}
      />
      <Sheet visible={panel === 'emails'} onClose={close} title="Emails" testID="emails-sheet">
        <ApplicationEmails app={app} now={now} />
      </Sheet>
      <Sheet visible={panel === 'edit'} onClose={close} title="Edit application" testID="edit-sheet">
        <ApplicationForm
          key={app.updatedAt.getTime()}
          submitLabel="Save changes"
          initial={app}
          onCancel={close}
          onSave={async (values) => {
            await api((c) => c.applications.update({ params: { id: app.id }, payload: values }))
            setPanel(null)
            animateNextLayout()
            await detail.reload()
          }}
        />
      </Sheet>
      <MergeSheet
        key={app.id}
        company={app.company}
        targets={mergeTargets}
        visible={panel === 'merge'}
        onClose={close}
        onMerge={mergeInto}
      />
      <Confirm
        testID="delete-confirm"
        visible={panel === 'delete'}
        title={`Delete ${app.company}?`}
        body="This removes the application, its interview rounds and its history. It can’t be undone."
        confirmLabel="Delete forever"
        cancelLabel="Keep it"
        pending={deletePending}
        error={deleteError ? <Notice testID="delete-error">{deleteError}</Notice> : null}
        onClose={close}
        onConfirm={() => void remove()}
      />
      <ReviewSheet
        question={reviewing}
        onClose={() => setReviewing(null)}
        onAnswered={(q) => {
          animateNextLayout()
          setAnswered((ids) => new Set(ids).add(q.id))
        }}
      />
    </View>
  )
}

/** "‹ Applications" on the left, the actions on the right. */
function TopBar({ onMore }: { onMore?: () => void }) {
  const t = useTheme()
  const router = useRouter()
  return (
    <View style={styles.topBar}>
      <Pressable
        testID="back-button"
        accessibilityRole="link"
        accessibilityLabel="Applications"
        hitSlop={8}
        onPress={() => (router.canGoBack() ? router.back() : router.dismissTo('/applications'))}
        style={({ pressed }) => [styles.back, pressed && { opacity: 0.6 }]}
      >
        <BackIcon color={t.accentText} size={22} />
        <Text variant="bodyMedium" tone="accent" style={{ fontSize: 16 }}>
          Applications
        </Text>
      </Pressable>
      {onMore ? (
        <RoundButton testID="more-button" label="More actions" onPress={onMore}>
          <MoreIcon color={t.ink} size={20} />
        </RoundButton>
      ) : null}
    </View>
  )
}

function Hero({ app }: { app: ApplicationDetail }) {
  const t = useTheme()
  const subtitle = [app.role === UNKNOWN_ROLE ? null : app.role, app.location].filter(Boolean).join(' · ')
  return (
    <View style={styles.hero}>
      <View aria-hidden style={[styles.initial, { backgroundColor: t.ink }]}>
        <Text style={[styles.initialText, { color: t.sheet }]}>{app.company.trim().charAt(0).toUpperCase()}</Text>
      </View>
      <Text variant="appTitle" testID="detail-title" accessibilityRole="header">
        {app.company}
      </Text>
      <View style={styles.heroMeta}>
        {subtitle ? (
          <Text variant="body" tone="body2" testID="detail-subtitle">
            {subtitle}
          </Text>
        ) : null}
        <StatusPill status={app.status} />
      </View>
    </View>
  )
}

/** "Priya and Sam", "Priya, Sam and Lee". */
function names(people: ReadonlyArray<{ name: string }>): string {
  const first = people.map((p) => p.name.split(' ')[0] ?? p.name)
  return first.length > 1 ? `${first.slice(0, -1).join(', ')} and ${first.at(-1)}` : (first[0] ?? '')
}

function until(at: Date, now: Date): string {
  const days = daysBetween(now, at)
  return days <= 0 ? 'Today' : days === 1 ? 'Tomorrow' : `In ${days} days`
}

/** The soonest round ahead. Its date tile drops in when a round is booked. */
function NextRound({ app, now }: { app: ApplicationDetail; now: Date }) {
  const t = useTheme()
  const round = nextRound(app.interviews, now)
  if (!round) {
    return null
  }
  const people = names(app.contacts)
  return (
    <View testID="next-round" style={[styles.nextRound, { backgroundColor: t.accentTint }]}>
      <DropIn key={round.id} radius={11}>
        <DateTile when={round.at} />
      </DropIn>
      <View style={{ flex: 1, gap: 2 }}>
        <Text variant="bodyMedium">{`${INTERVIEW_KIND_LABELS[round.kind]} round`}</Text>
        <Text variant="rowMeta" tone="body2">
          {people ? `${clock(round.at)} · with ${people}` : clock(round.at)}
        </Text>
        <Text variant="rowMeta" tone="accent" style={{ fontFamily: FONT.medium }}>
          {until(round.at, now)}
        </Text>
      </View>
    </View>
  )
}

function Note({ body }: { body: string }) {
  const t = useTheme()
  return (
    <View style={[styles.note, { backgroundColor: t.sheet }]}>
      <Text variant="quote" tone="body2">
        {body}
      </Text>
    </View>
  )
}

/** "Open emails" and "Change status", fixed over a fade into the page. */
function Footer({ onEmails, onStatus }: { onEmails: () => void; onStatus: () => void }) {
  const t = useTheme()
  const insets = useSafeAreaInsets()
  return (
    <LinearGradient
      colors={[`${t.frame}00`, t.frame]}
      locations={[0, 0.36]}
      style={[styles.footer, { paddingBottom: insets.bottom + 8 }]}
    >
      <Button testID="open-emails" label="Open emails" size="large" style={{ flex: 1 }} onPress={onEmails} />
      <Button
        testID="change-status"
        label="Change status"
        variant="primary"
        size="large"
        style={{ flex: 1 }}
        onPress={onStatus}
      />
    </LinearGradient>
  )
}

const styles = StyleSheet.create({
  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: -6 },
  back: { flexDirection: 'row', alignItems: 'center', gap: 2, minHeight: 44, marginLeft: -6 },
  hero: { gap: 10, paddingHorizontal: 4 },
  initial: { width: 56, height: 56, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  initialText: { fontFamily: FONT.semibold, fontSize: 24, lineHeight: 28 },
  heroMeta: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  nextRound: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16, borderRadius: RADIUS.card },
  note: { borderRadius: RADIUS.card, paddingVertical: 14, paddingHorizontal: 16 },
  footer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    gap: 8,
    paddingTop: 28,
    paddingHorizontal: 16,
  },
})
