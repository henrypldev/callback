/* oxlint-disable no-console -- a command-line script; its output is the point. */

// Fills an empty database with a realistic job search, so every screen has
// something to show: about fifteen applications across every status,
// interview rounds (some coming up), follow-ups, contacts, prep notes
// written by an agent, emails found by the inbox with the phrase that
// mattered, two open questions under "Needs you", and a few days of
// activity by you, the inbox, Claude and ChatGPT, some of it unread.
//
//   DATABASE_PATH=data/demo.db bun tools/seed-demo.ts
//
// Then start the app on the same file (`DATABASE_PATH=data/demo.db bun run
// dev`, or `bun apps/server/src/main.ts` after `bun run build`). Dates are
// relative to now, so "Coming up" always has rounds in it.
//
// Every row goes in through the Store, the same writes the app makes. The
// one shortcut: the Store stamps your and agents' changes with the current
// time, so after each step the script moves that step's activity entries
// back to when the story says they happened. It refuses a database that
// already has applications, so it can't mix demo data into real data.

import { Effect, Layer } from 'effect'

import { ensureOwner } from '../apps/server/src/auth/owner'
import { databasePath } from '../apps/server/src/config'
import { migrateDatabase } from '../apps/server/src/migrate'
import { actorForToken, createToken } from '../apps/server/src/operations'
import { makeSqliteStore, openDatabase } from '../apps/server/src/store/sqlite'
import { Store } from '../apps/server/src/store/Store'
import type { By, NewEmail, StoreShape } from '../apps/server/src/store/Store'
import type { Actor } from '../packages/contracts/src/models'
import type { EmailPlan } from '../packages/domain/src/emailPlan'
import { findEvidence } from '../packages/domain/src/evidence'

const path = databasePath()
await migrateDatabase(path)
const { client, db } = await openDatabase(path)
const store = makeSqliteStore(db)
const layer = Layer.succeed(Store, Store.of(store))
const run = <A, E>(effect: Effect.Effect<A, E, Store>) => Effect.runPromise(effect.pipe(Effect.provide(layer)))
const op = <A, E>(f: (s: StoreShape) => Effect.Effect<A, E>) => run(f(store))

const now = new Date()
/** `days` ago (negative: ahead) at hh:mm local time. */
function at(days: number, hh = 9, mm = 0) {
  const d = new Date(now)
  d.setDate(d.getDate() - days)
  d.setHours(hh, mm, 0, 0)
  return d
}
const noonDaysAgo = (days: number) => {
  const d = at(days)
  return new Date(`${d.toISOString().slice(0, 10)}T12:00:00Z`)
}

/** Runs one step, then dates the activity entries it wrote `when`. */
async function step<A>(when: Date, write: () => Promise<A>): Promise<A> {
  const before = await client.execute('select coalesce(max(rowid), 0) as n from activity')
  const result = await write()
  await client.execute({
    sql: 'update activity set at = ? where rowid > ?',
    args: [when.getTime(), Number(before.rows[0]?.n ?? 0)],
  })
  return result
}

const owner = await run(ensureOwner)
const me = owner.id
if ((await op((s) => s.listApplications(me))).length > 0) {
  console.error(`${path} already has applications. Point DATABASE_PATH at a new file.`)
  client.close()
  process.exit(1)
}

// Agents, with real tokens (printed at the end) so you can connect one.
const claudeToken = await run(createToken(me, { name: 'Claude on my Mac', access: 'agent', client: 'claude' }))
const chatgptToken = await run(createToken(me, { name: 'ChatGPT', access: 'agent', client: 'chatgpt' }))
const phone = await run(createToken(me, { name: 'Henry’s iPhone', access: 'full', client: 'other' }))
const claude = actorForToken(claudeToken)
const chatgpt = actorForToken(chatgptToken)

const you: By = { actor: { kind: 'you', via: null } }
const onPhone: By = { actor: actorForToken(phone) }
const agent = (actor: Actor, confidence: number, quote: string): By => ({
  actor,
  confidence,
  evidence: { emailId: null, from: null, before: '', hit: quote, after: '' },
})

const create = (
  when: Date,
  company: string,
  role: string,
  extra: Partial<Parameters<StoreShape['createApplication']>[1]> = {},
  by = you,
) =>
  step(when, () =>
    op((s) =>
      s.createApplication(
        me,
        {
          company,
          role,
          status: 'applied',
          appliedAt: noonDaysAgo(Math.round((now.getTime() - when.getTime()) / 86_400_000)),
          ...extra,
        },
        by,
      ),
    ),
  )

let messageNumber = 0
/** An email through the inbox's own write: stored, attached, and its change logged with the quote. */
async function inboxEmail(
  received: Date,
  email: {
    from: string
    fromName: string
    subject: string
    text: string
    intent: NewEmail['intent']
    confidence: number
  },
  target: Extract<EmailPlan, { kind: 'record' }>['target'],
  extra: Partial<Extract<EmailPlan, { kind: 'record' }>> = {},
) {
  messageNumber++
  const intent = email.intent ?? 'other'
  return op((s) =>
    s.applyEmail(
      me,
      {
        provider: 'inbound',
        providerMessageId: `demo-${messageNumber}@callback.local`,
        threadId: null,
        fromAddress: email.from,
        fromName: email.fromName,
        subject: email.subject,
        snippet: email.text.slice(0, 200),
        receivedAt: received,
        intent,
        intentConfidence: email.confidence,
        classifiedBy: 'demo',
        classifiedAt: received,
      },
      {
        kind: 'record',
        target,
        statusIntent: intent === 'other' ? null : intent,
        interviewKind: null,
        question: null,
        evidence: findEvidence({ subject: email.subject, text: email.text }, intent),
        ...extra,
      },
    ),
  )
}

// Closed, long ago.
const github = await create(at(30, 10), 'GitHub', 'Senior Mobile Engineer', {
  companyDomain: 'github.com',
  location: 'Remote',
})
await inboxEmail(
  at(15, 16, 20),
  {
    from: 'no-reply@greenhouse.io',
    fromName: 'GitHub Recruiting',
    subject: 'Your application to GitHub',
    text: 'Hi Henry, thank you for your interest. Unfortunately we have decided not to move forward with your application at this time.',
    intent: 'rejection',
    confidence: 0.97,
  },
  { kind: 'existing', applicationId: github.id, role: null },
)

await create(at(22, 11), 'Canva', 'Product Engineer', {
  location: 'Sydney / Remote',
  jobUrl: 'https://www.canva.com/careers/',
})
await create(at(14, 18), 'Monzo', 'iOS Engineer', { location: 'London', salary: '£95–110k' })
await create(at(6, 20), 'Spotify', 'Senior Engineer, Mobile Platform', { location: 'Stockholm' })

// Airbnb: found by the inbox, closed by the inbox.
const airbnb = await inboxEmail(
  at(19, 8, 5),
  {
    from: 'careers@airbnb.com',
    fromName: 'Airbnb Careers',
    subject: 'Thank you for applying to Airbnb',
    text: 'Hi Henry, thank you for your application for Staff Software Engineer, Guest Experience. Our team will review it shortly.',
    intent: 'application_confirmation',
    confidence: 0.95,
  },
  {
    kind: 'create',
    company: 'Airbnb',
    role: 'Staff Software Engineer',
    companyDomain: 'airbnb.com',
    status: 'applied',
  },
)
const airbnbId = airbnb.kind === 'recorded' ? (airbnb.applicationId ?? '') : ''
await inboxEmail(
  at(5, 17, 40),
  {
    from: 'careers@airbnb.com',
    fromName: 'Airbnb Careers',
    subject: 'Update on your Airbnb application',
    text: 'After careful consideration, we’ve decided to move forward with other candidates whose experience more closely matches the role.',
    intent: 'rejection',
    confidence: 0.96,
  },
  { kind: 'existing', applicationId: airbnbId, role: null },
)

// Ramp: talking, take-home due.
const ramp = await create(at(16, 9, 30), 'Ramp', 'Mobile Engineer', {
  companyDomain: 'ramp.com',
  location: 'New York',
  salary: '$190–220k',
})
await step(at(10, 12), () => op((s) => s.changeStatus(me, { applicationId: ramp.id, to: 'interviewing' }, you)))
await step(at(10, 12, 1), () =>
  op((s) =>
    s.addInterview(
      me,
      { applicationId: ramp.id, kind: 'hiring_manager', outcome: 'completed', scheduledAt: at(7, 16) },
      you,
    ),
  ),
)
await step(at(4, 18, 30), () => op((s) => s.setFollowUp(me, ramp.id, { at: at(-3, 17), label: 'Take-home due' }, you)))
await step(at(4, 18, 31), () =>
  op((s) => s.addContact(me, ramp.id, { name: 'Jordan Ellis', role: 'Hiring manager', email: 'jordan@ramp.com' }, you)),
)

// Duolingo: logged by ChatGPT.
await create(
  at(3, 21, 15),
  'Duolingo',
  'Senior Software Engineer, Android',
  { location: 'Pittsburgh / Remote' },
  agent(chatgpt, 0.97, 'I just sent my application to Duolingo for the Android role'),
)

// Datadog: you withdrew, on your phone, yesterday.
const datadog = await create(at(18, 10), 'Datadog', 'Mobile Engineer', { location: 'Paris' })
await step(at(1, 9, 12), () => op((s) => s.changeStatus(me, { applicationId: datadog.id, to: 'withdrawn' }, onPhone)))

// Plaid: applied; ChatGPT set a follow-up yesterday.
const plaid = await create(at(11, 14), 'Plaid', 'Software Engineer, Mobile SDKs', {
  companyDomain: 'plaid.com',
  location: 'San Francisco',
})
await step(at(1, 11, 48), () =>
  op((s) =>
    s.setFollowUp(
      me,
      plaid.id,
      { at: at(-1, 9), label: 'Chase if no reply' },
      agent(chatgpt, 0.93, 'Remind me to chase Plaid on Friday'),
    ),
  ),
)

// Shopify: the inbox found the onsite yesterday.
const shopify = await create(at(20, 15), 'Shopify', 'Staff Mobile Developer', {
  companyDomain: 'shopify.com',
  location: 'Toronto',
})
await step(at(9, 10), () =>
  op((s) =>
    s.addInterview(
      me,
      { applicationId: shopify.id, kind: 'recruiter_screen', outcome: 'completed', scheduledAt: at(9, 10) },
      you,
    ),
  ),
)
await step(at(9, 10, 1), () => op((s) => s.changeStatus(me, { applicationId: shopify.id, to: 'interviewing' }, you)))
await inboxEmail(
  at(1, 14, 5),
  {
    from: 'recruiting@shopify.com',
    fromName: 'Maya at Shopify',
    subject: 'Shopify onsite: Monday',
    text: 'Hi Henry! Great news, the team would like to invite you to an onsite interview at our Toronto office on Monday. Please confirm your availability.',
    intent: 'interview_invite',
    confidence: 0.94,
  },
  { kind: 'existing', applicationId: shopify.id, role: null },
  { interviewKind: 'onsite' },
)
const shopifyRound = (await op((s) => s.getApplication(me, shopify.id))).interviews.find((i) => i.kind === 'onsite')
if (shopifyRound) {
  await step(at(1, 14, 6), () =>
    op((s) =>
      s.updateInterview(me, shopifyRound.id, { scheduledAt: at(-4, 9), notes: 'All day, Toronto office' }, you),
    ),
  )
}

// Arc: the inbox asked about an offer yesterday; you said yes.
const arc = await create(at(25, 9), 'Arc', 'Founding iOS Engineer', {
  companyDomain: 'arc.net',
  location: 'New York',
  salary: '$200k + equity',
})
await step(at(12, 9), () => op((s) => s.changeStatus(me, { applicationId: arc.id, to: 'interviewing' }, you)))
await step(at(12, 9, 1), () =>
  op((s) =>
    s.addInterview(me, { applicationId: arc.id, kind: 'final', outcome: 'completed', scheduledAt: at(4, 15) }, you),
  ),
)
const offer = await step(at(1, 17, 5), () =>
  inboxEmail(
    at(1, 17, 5),
    {
      from: 'josh@arc.net',
      fromName: 'Josh at Arc',
      subject: 'Offer from The Browser Company',
      text: 'Henry, we’re thrilled to extend you an offer. Your formal offer letter is attached; let us know by Friday.',
      intent: 'offer',
      confidence: 0.97,
    },
    { kind: 'existing', applicationId: arc.id, role: null },
    {
      statusIntent: null,
      question: {
        text: "Is Arc's email an offer?",
        yesLabel: 'Yes',
        noLabel: 'No',
        company: 'Arc',
        proposal: { kind: 'status', to: 'offer', interviewKind: null },
      },
    },
  ),
)
if (offer.kind === 'recorded' && offer.questionId) {
  const questionId = offer.questionId
  await step(at(1, 17, 20), () => op((s) => s.answerQuestion(me, questionId, 'yes', you.actor)))
}
await step(at(1, 17, 22), () => op((s) => s.setFollowUp(me, arc.id, { at: at(-1, 17), label: 'Offer deadline' }, you)))

// Notion: the inbox found a receipt this morning.
await inboxEmail(
  at(0, 8, 31),
  {
    from: 'no-reply@greenhouse.io',
    fromName: 'Notion',
    subject: 'Thank you for applying to Notion',
    text: 'Hi Henry, thanks for applying to the Software Engineer, Mobile role at Notion. Your application has been received and we will be in touch.',
    intent: 'application_confirmation',
    confidence: 0.96,
  },
  {
    kind: 'create',
    company: 'Notion',
    role: 'Software Engineer, Mobile',
    companyDomain: 'makenotion.com',
    status: 'applied',
  },
)

// Figma: Claude booked the technical round from the calendar invite this morning, and wrote prep notes.
const figma = await create(at(13, 10), 'Figma', 'Product Engineer', {
  companyDomain: 'figma.com',
  location: 'London',
  jobUrl: 'https://www.figma.com/careers/',
})
await step(at(8, 11), () =>
  op((s) =>
    s.addInterview(
      me,
      { applicationId: figma.id, kind: 'recruiter_screen', outcome: 'completed', scheduledAt: at(6, 14) },
      you,
    ),
  ),
)
await step(at(8, 11, 1), () => op((s) => s.changeStatus(me, { applicationId: figma.id, to: 'interviewing' }, you)))
const invite = agent(claude, 0.97, 'Confirming your technical interview on Thursday at 15:00 with Priya and Sam.')
await step(at(0, 9, 14), () =>
  op((s) =>
    s.addInterview(
      me,
      {
        applicationId: figma.id,
        kind: 'technical',
        outcome: 'scheduled',
        scheduledAt: at(-1, 15),
        notes: 'With Priya and Sam',
      },
      invite,
    ),
  ),
)
await step(at(0, 9, 15), () =>
  op((s) => s.addContact(me, figma.id, { name: 'Priya Raman', role: 'Recruiter', email: 'priya@figma.com' }, invite)),
)
await step(at(0, 9, 15), () =>
  op((s) => s.addContact(me, figma.id, { name: 'Sam Okafor', role: 'Engineering manager', email: null }, invite)),
)
await step(at(0, 7, 55), () =>
  op((s) =>
    s.addNote(
      me,
      figma.id,
      {
        title: 'Technical round prep',
        body: [
          '**Format**: 60 minutes, pairing in their codebase (TypeScript), then 15 minutes of questions.',
          '',
          'Questions to ask:',
          '1. How do mobile and web share the multiplayer engine?',
          '2. What does on-call look like for the product teams?',
          '3. How are design-eng pairs set up?',
          '4. What would the first 90 days look like?',
          '',
          'Read: https://www.figma.com/blog/how-figmas-multiplayer-technology-works/',
          'Read: https://www.figma.com/blog/building-a-professional-design-tool-on-the-web/',
        ].join('\n'),
      },
      agent(claude, 0.9, 'Can you put together prep for the Figma technical?'),
    ),
  ),
)

// Stripe: Claude closed it this morning, 98% sure.
const stripe = await create(at(17, 13), 'Stripe', 'Mobile Engineer', {
  companyDomain: 'stripe.com',
  location: 'Dublin',
})
await step(at(0, 10, 2), () =>
  op((s) =>
    s.changeStatus(
      me,
      { applicationId: stripe.id, to: 'rejected' },
      {
        actor: claude,
        confidence: 0.98,
        evidence: {
          emailId: null,
          from: 'Stripe Recruiting',
          before: '…after careful review, we’ve decided to ',
          hit: 'move forward with other candidates',
          after: ' for the Mobile Engineer role.',
        },
      },
    ),
  ),
)

// Linear: the inbox wasn't sure about an email; that's a question for you.
const linear = await create(at(9, 16), 'Linear', 'Senior Product Engineer', {
  companyDomain: 'linear.app',
  location: 'Remote (Europe)',
})
await step(at(0, 7, 20), () =>
  inboxEmail(
    at(0, 7, 20),
    {
      from: 'karri@linear.app',
      fromName: 'Karri at Linear',
      subject: 'Quick chat?',
      text: 'Hey Henry, loved your work on the offline sync. Could you share your availability next week for a quick call with the team?',
      intent: 'interview_invite',
      confidence: 0.68,
    },
    { kind: 'existing', applicationId: linear.id, role: null },
    {
      statusIntent: null,
      question: {
        text: "Is Linear's email an interview invite?",
        yesLabel: 'Yes',
        noLabel: 'No',
        company: 'Linear',
        proposal: { kind: 'status', to: 'interviewing', interviewKind: 'recruiter_screen' },
      },
    },
  ),
)

// Vercel: Claude asked, in its chat too, whether you applied.
await step(at(0, 6, 40), () =>
  op((s) =>
    s.askQuestion(me, {
      applicationId: null,
      company: 'Vercel',
      role: 'Design Engineer',
      askedBy: claude,
      text: 'Did you apply to Vercel?',
      yesLabel: 'Add it',
      noLabel: 'Ignore',
      proposal: {
        kind: 'create',
        company: 'Vercel',
        role: 'Design Engineer',
        companyDomain: 'vercel.com',
        status: 'applied',
      },
      alsoInChat: true,
      confidence: 0.71,
      evidence: {
        emailId: null,
        from: null,
        before: '',
        hit: 'Just finished the Vercel application, fingers crossed',
        after: '',
      },
    }),
  ),
)

// Questions were asked when their entries say.
await client.execute(
  `update questions set created_at = (select at from activity where activity.kind = 'asked' and json_extract(activity.change, '$.questionId') = questions.id)`,
)
// You last looked last night: this morning's changes by the inbox and agents are unread.
await op((s) => s.markActivitySeen(me, at(1, 22)))
await op((s) => s.markOnboarded(me, at(30, 9)))

const apps = await op((s) => s.listApplications(me))
const activity = await op((s) => s.listActivity(me, { limit: 200 }, now))
const questions = await op((s) => s.listQuestions(me))
client.close()

console.log(`Seeded ${path}:`)
console.log(
  `  ${apps.length} applications, ${activity.entries.length} activity entries (${activity.entries.filter((e) => e.unread).length} unread), ${questions.length} open questions`,
)
console.log(`  Claude's token:  ${claudeToken.token}`)
console.log(`  ChatGPT's token: ${chatgptToken.token}`)
console.log(`  Phone's token:   ${phone.token}`)
