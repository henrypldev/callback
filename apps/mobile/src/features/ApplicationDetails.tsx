import type { ApplicationDetail } from '@job-tracker/contracts/models'
import type { EmailIntent } from '@job-tracker/contracts/types'
import { shortDate, weekdayDate } from '@job-tracker/domain/format'
import { Linking, View } from 'react-native'

import { formatDay } from '~/lib/format'
import { CheckIcon, CrossIcon, MailIcon, SendIcon, VideoIcon } from '~/ui/icons'
import { Group, GroupBody, Row, Section } from '~/ui/layout'
import { Tile } from '~/ui/status'
import { Text } from '~/ui/text'
import type { TileKind } from '~/ui/theme'

type Fact = { label: string; value: string; testID: string; onPress?: () => void }

function facts(app: ApplicationDetail): Array<Fact> {
  const rows: Array<Fact> = [
    {
      label: 'Applied',
      value: `${formatDay(app.appliedAt)}${app.source === 'email' ? ' · found in your inbox' : ' · added by you'}`,
      testID: 'fact-applied',
    },
  ]
  if (app.followUpAt) {
    rows.push({
      label: app.followUpLabel ?? 'Follow up',
      value: weekdayDate(app.followUpAt),
      testID: 'fact-follow-up',
    })
  }
  if (app.salary) {
    rows.push({ label: 'Salary', value: app.salary, testID: 'fact-salary' })
  }
  if (app.location) {
    rows.push({ label: 'Location', value: app.location, testID: 'fact-location' })
  }
  if (app.jobUrl) {
    const url = app.jobUrl
    rows.push({
      label: 'Job post',
      value: url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, ''),
      onPress: () => void Linking.openURL(url),
      testID: 'fact-url',
    })
  }
  if (app.companyDomain) {
    rows.push({ label: 'Emails from', value: app.companyDomain, testID: 'fact-domain' })
  }
  rows.push({ label: 'Notes', value: app.notes ?? 'None yet. Add some with Edit.', testID: 'fact-notes' })
  return rows
}

/** The facts at a glance and your notes. */
export function ApplicationDetails({ app }: { app: ApplicationDetail }) {
  return (
    <Section title="Details">
      <Group testID="facts">
        {facts(app).map((f) => (
          <View key={f.label} style={{ paddingVertical: 12, gap: 2 }}>
            <Text variant="rowMeta" tone="secondary">
              {f.label}
            </Text>
            <Text testID={f.testID} variant="body" tone={f.onPress ? 'accent' : 'ink'} onPress={f.onPress}>
              {f.value}
            </Text>
          </View>
        ))}
      </Group>
    </Section>
  )
}

const INTENT_LOOK: Record<EmailIntent, { tile: TileKind; label: string; Icon: typeof MailIcon }> = {
  application_confirmation: { tile: 'applied', label: 'Confirmation', Icon: SendIcon },
  interview_invite: { tile: 'interview', label: 'Interview invite', Icon: VideoIcon },
  rejection: { tile: 'closed', label: 'Rejection', Icon: CrossIcon },
  offer: { tile: 'offer', label: 'Offer', Icon: CheckIcon },
  other: { tile: 'closed', label: 'Other', Icon: MailIcon },
}

/** The emails matched to an application, newest first. */
export function ApplicationEmails({ app, now }: { app: ApplicationDetail; now: Date }) {
  if (app.emails.length === 0) {
    return (
      <GroupBody>
        <Text variant="meta" tone="secondary" testID="no-emails">
          No emails matched yet. Emails from {app.companyDomain ?? 'this company'} show up here once your mailbox is
          connected.
        </Text>
      </GroupBody>
    )
  }
  return (
    <Group testID="emails-list" style={{ paddingHorizontal: 0 }}>
      {app.emails.map((e) => {
        const look = INTENT_LOOK[e.intent ?? 'other']
        return (
          <Row
            key={e.id}
            testID={`email-${e.id}`}
            titleLines={2}
            leading={
              <Tile kind={look.tile} size="md">
                <look.Icon color="#fff" size={16} />
              </Tile>
            }
            title={e.subject}
            meta={`${e.fromName ?? e.fromAddress}${e.intent && e.intent !== 'other' ? ` · ${look.label}` : ''} · ${shortDate(e.receivedAt, now)}`}
          />
        )
      })}
    </Group>
  )
}
