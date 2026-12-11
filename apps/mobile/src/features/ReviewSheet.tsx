import type { Evidence, Question } from '@job-tracker/contracts/models'
import { actorName, ago, sure } from '@job-tracker/domain/format'
import { useEffect, useState } from 'react'
import { Animated, StyleSheet, View } from 'react-native'

import { errorMessage } from '~/lib/api'
import { useApi } from '~/lib/connection'
import { useNow } from '~/lib/format'
import { Button, Notice } from '~/ui/controls'
import { QuestionIcon, TickIcon } from '~/ui/icons'
import { Sheet } from '~/ui/layout'
import { CURVE, MS, useReducedMotion, useToast } from '~/ui/motion'
import { Tile } from '~/ui/status'
import { Text } from '~/ui/text'
import { useTheme } from '~/ui/theme'

/** The quote an answer rests on, with the deciding words highlighted. */
export function Quote({ evidence, at, now }: { evidence: Evidence; at?: Date; now: Date }) {
  const t = useTheme()
  return (
    <View testID="review-quote" style={[styles.quote, { backgroundColor: t.subtle }]}>
      {evidence.from || at ? (
        <View style={styles.quoteHead}>
          <Text variant="rowMeta" style={{ fontFamily: 'Inter_500Medium' }} numberOfLines={1}>
            {evidence.from ?? ''}
          </Text>
          {at ? (
            <Text variant="rowMeta" tone="secondary">
              {ago(at, now)}
            </Text>
          ) : null}
        </View>
      ) : null}
      <Text variant="quote" tone="body2">
        {evidence.before}
        <Text variant="quote" style={{ backgroundColor: t.hit, color: t.ink }}>
          {evidence.hit}
        </Text>
        {evidence.after}
      </Text>
    </View>
  )
}

/**
 * One question from "Needs you", answered with one tap. The button you
 * press turns into the answer (360ms spring), the other leaves, and the sheet
 * closes. `onAnswered` runs before it closes, so the list behind can collapse the row.
 */
export function ReviewSheet({
  question,
  onClose,
  onAnswered,
}: {
  question: Question | null
  onClose: () => void
  onAnswered?: (question: Question) => void
}) {
  const [shown, setShown] = useState(question)
  if (question && question.id !== shown?.id) {
    setShown(question)
  }
  return (
    <Sheet visible={question !== null} onClose={onClose} testID="review-sheet">
      {shown ? <Review key={shown.id} question={shown} onClose={onClose} onAnswered={onAnswered} /> : null}
    </Sheet>
  )
}

function Review({
  question: q,
  onClose,
  onAnswered,
}: {
  question: Question
  onClose: () => void
  onAnswered?: (question: Question) => void
}) {
  const api = useApi()
  const t = useTheme()
  const now = useNow()
  const toast = useToast()
  const reduced = useReducedMotion()
  const [pending, setPending] = useState<'yes' | 'no' | null>(null)
  const [answered, setAnswered] = useState<'yes' | 'no' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [morph] = useState(() => new Animated.Value(0))
  const asker = actorName(q.askedBy)

  useEffect(() => {
    if (!answered) {
      return
    }
    const animation = Animated.timing(morph, {
      toValue: 1,
      duration: reduced ? MS.reduced : 360,
      easing: CURVE.enter,
      useNativeDriver: true,
    })
    animation.start()
    const timer = setTimeout(() => {
      onAnswered?.(q)
      onClose()
      if (q.alsoInChat && q.askedBy.kind === 'agent') {
        toast.show(`Also cleared in your ${asker} chat`)
      }
    }, 700)
    return () => {
      animation.stop()
      clearTimeout(timer)
    }
  }, [answered, morph, reduced, onAnswered, onClose, q, toast, asker])

  async function answer(choice: 'yes' | 'no') {
    setPending(choice)
    setError(null)
    try {
      await api((c) => c.questions.answer({ params: { id: q.id }, payload: { answer: choice } }))
      setAnswered(choice)
    } catch (error_) {
      setError(errorMessage(error_))
    } finally {
      setPending(null)
    }
  }

  const subject = [q.company, q.role].filter(Boolean).join(' · ')
  const why = [
    q.confidence === null ? `${asker} asked.` : `${asker} is ${sure(q.confidence)}.`,
    q.alsoInChat && q.askedBy.kind === 'agent'
      ? `It asked in your ${asker} chat too; answering here clears it there.`
      : '',
  ]
    .filter(Boolean)
    .join(' ')

  const choice = (value: 'yes' | 'no', label: string) => {
    if (answered && answered !== value) {
      return (
        <Animated.View
          style={{ opacity: morph.interpolate({ inputRange: [0, 0.4], outputRange: [1, 0], extrapolate: 'clamp' }) }}
        >
          <Button label={label} size="large" disabled />
        </Animated.View>
      )
    }
    if (answered === value) {
      return (
        <Animated.View
          testID="review-answered"
          accessibilityLiveRegion="polite"
          style={[
            styles.answered,
            {
              backgroundColor: value === 'yes' ? t.accent : t.ink,
              transform: [{ scale: morph.interpolate({ inputRange: [0, 1], outputRange: [0.94, 1] }) }],
            },
          ]}
        >
          <TickIcon color={value === 'yes' ? t.onAccent : t.sheet} size={18} />
          <Text variant="bodyMedium" style={{ color: value === 'yes' ? t.onAccent : t.sheet, fontSize: 16 }}>
            {label}
          </Text>
        </Animated.View>
      )
    }
    return (
      <Button
        testID={`review-${value}`}
        label={label}
        size="large"
        variant={value === 'yes' ? 'primary' : 'secondary'}
        loading={pending === value}
        disabled={pending !== null}
        onPress={() => void answer(value)}
      />
    )
  }

  return (
    <View style={{ gap: 18 }}>
      <View style={styles.head}>
        <Tile kind="needs" size="xl">
          <QuestionIcon color="#fff" size={20} />
        </Tile>
        <View style={{ flex: 1, gap: 2 }}>
          {subject ? (
            <Text variant="rowMeta" tone="secondary" numberOfLines={1}>
              {subject}
            </Text>
          ) : null}
          <Text variant="question" accessibilityRole="header" testID="review-question">
            {q.text}
          </Text>
        </View>
      </View>
      {q.evidence ? <Quote evidence={q.evidence} at={q.createdAt} now={now} /> : null}
      <View style={styles.asker}>
        {q.askedBy.kind === 'agent' ? (
          <Tile kind="agent" size="sm">
            <Text style={styles.initial}>{asker.slice(0, 1)}</Text>
          </Tile>
        ) : null}
        <Text variant="rowMeta" tone="body2" style={{ flex: 1 }}>
          {why}
        </Text>
      </View>
      {error ? <Notice testID="review-error">{error}</Notice> : null}
      <View style={{ gap: 8 }}>
        {choice('yes', q.yesLabel)}
        {choice('no', q.noLabel)}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  quote: { borderRadius: 16, paddingVertical: 14, paddingHorizontal: 16, gap: 8 },
  quoteHead: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  asker: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  initial: { color: '#ffffff', fontFamily: 'Inter_600SemiBold', fontSize: 11 },
  answered: {
    minHeight: 52,
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
})
