import type { InterviewKind } from '@job-tracker/contracts/types'

// Pure helpers that read a job email the way a person skims one: who sent
// it, which company it's about, which role. Jev answers "what does this email
// mean" but can't extract free text, so names come from here.

export interface JobDetails {
  /** Display name, e.g. "Acme". Null when nothing looked like a company. */
  company: string | null
  role: string | null
  /** The company's own email domain, when the sender used it (not an ATS or a webmail domain). */
  companyDomain: string | null
}

/**
 * Domains that send email on behalf of many companies: applicant tracking
 * systems, job boards, scheduling tools and webmail. Their domain says
 * nothing about the company, so we look at the sender name and subject.
 */
const SHARED_SENDER_DOMAINS = [
  'ashbyhq.com',
  'bamboohr.com',
  'breezy.hr',
  'calendly.com',
  'dover.com',
  'gem.com',
  'goodtime.io',
  'greenhouse-mail.io',
  'greenhouse.io',
  'hire.lever.co',
  'icims.com',
  'indeed.com',
  'indeedemail.com',
  'jobvite.com',
  'lever.co',
  'linkedin.com',
  'myworkday.com',
  'otta.com',
  'paradox.ai',
  'recruitee.com',
  'rippling.com',
  'smartrecruiters.com',
  'successfactors.com',
  'taleo.net',
  'teamtailor.com',
  'welcometothejungle.com',
  'wellfound.com',
  'workable.com',
  'workday.com',
  // Webmail
  'gmail.com',
  'googlemail.com',
  'hotmail.com',
  'icloud.com',
  'me.com',
  'outlook.com',
  'proton.me',
  'protonmail.com',
  'yahoo.com',
]

/** Two-part public suffixes we see in practice. Not the full Public Suffix List; good enough for naming. */
const TWO_PART_SUFFIXES = new Set(['co.uk', 'com.au', 'co.jp', 'com.br', 'co.nz', 'co.in', 'com.mx', 'co.za'])

/** "careers.mail.acme.co.uk" → "acme.co.uk". */
export function registrableDomain(host: string): string {
  const parts = host.toLowerCase().split('.').filter(Boolean)
  const lastTwo = parts.slice(-2).join('.')
  const keep = TWO_PART_SUFFIXES.has(lastTwo) ? 3 : 2
  return parts.slice(-keep).join('.')
}

export function isSharedSenderDomain(domain: string): boolean {
  const d = domain.toLowerCase()
  return SHARED_SENDER_DOMAINS.some((s) => d === s || d.endsWith(`.${s}`))
}

// Sender names like "Acme Hiring Team", "Talent at Acme", "Acme via Greenhouse".
const SENDER_NOISE =
  /\s*(?:\b(?:hiring|recruiting|recruitment|talent(?: acquisition)?|careers?|jobs|people|hr)\b(?: team)?|\bvia \w+|\bno-?reply\b|\bteam\b)\s*/gi
const SENDER_PREFIX = /^(?:the\s+)?(?:recruiting|talent|careers|hiring|people)\s+(?:team\s+)?(?:at|@)\s+/i

function companyFromSenderName(name: string | null): string | null {
  if (!name) {
    return null
  }
  const stripped = name.replace(SENDER_PREFIX, '').replaceAll(SENDER_NOISE, ' ').replaceAll(/\s+/g, ' ').trim()
  // A bare person's name ("Jane Doe") isn't a company. We can't tell for sure;
  // treat it as a company only when the name had a hiring-ish word in it.
  return stripped && stripped !== name.trim() ? stripped : null
}

const COMPANY = String.raw`([A-Z0-9][\w&.'’ -]{0,60}?)`
const END = String.raw`(?=\s*(?:[!.,:;|–—(]|$|\s-\s|\sfor\s))`

/** Subject lines from ATS templates. Each returns [company?, role?]. */
const SUBJECT_PATTERNS: Array<{ re: RegExp; company: number; role?: number }> = [
  // "Your application for Senior Engineer at Acme"
  {
    re: new RegExp(String.raw`application (?:for|to) (?:the )?(.+?) (?:position |role )?at ${COMPANY}${END}`, 'i'),
    role: 1,
    company: 2,
  },
  // "Thank you for applying to Acme", "Thanks for your application to Acme"
  {
    re: new RegExp(String.raw`(?:applying|application|interest)(?: in| to| with| at) ${COMPANY}${END}`, 'i'),
    company: 1,
  },
  // LinkedIn: "Henry, your application was sent to Acme"
  { re: new RegExp(String.raw`application was sent to ${COMPANY}${END}`, 'i'), company: 1 },
  // "Senior Engineer at Acme - Update", "Mobile Engineer at Acme | Next steps"
  { re: new RegExp(String.raw`^(.{3,80}?) at ${COMPANY}\s*[|–—-]\s`, 'i'), role: 1, company: 2 },
  // "Acme | Application received", "Acme - Interview invitation"
  {
    re: new RegExp(String.raw`^${COMPANY}\s*[|–—-]\s*(?:your )?(?:application|interview|next steps|update)`, 'i'),
    company: 1,
  },
  // "Interview with Acme"
  { re: new RegExp(String.raw`interview (?:with|at) ${COMPANY}${END}`, 'i'), company: 1 },
]

/** Phrases that introduce a role: "applying for the X role", "interest in the X position". */
// `loose` patterns catch plenty that isn't a role ("applying to Acme"), so
// what they find must also look like a job title.
const ROLE_PATTERNS: Array<{ re: RegExp; loose?: boolean }> = [
  { re: /\b(?:for|to|in|on) the (.{3,80}?) (?:position|role|opening|opportunity|job|vacancy)\b/i },
  { re: /\b(?:position|role|job|vacancy) of (.{3,80}?)(?=[.,;!]|\s+at\s|\s+with\s|$)/im },
  { re: /^(?:position|role|job(?: title)?|title)\s*:\s*(.{3,80})$/im },
  {
    re: /\b(?:application|applying|applied|candidacy|interest) (?:for|to|as) (?:the |a |an )?(.{3,80}?)(?=\s+(?:at|with|position|role)\b|[.,;!|(]|\s[-–—]\s|$)/im,
    loose: true,
  },
]

/**
 * The last word of most job titles. Lower-case "engineer" only counts after
 * a capitalised word ("Software engineer"), so prose like "our engineers"
 * isn't read as a role.
 */
const TITLE_NOUNS = [
  'Engineer',
  'Developer',
  'Designer',
  'Manager',
  'Scientist',
  'Analyst',
  'Architect',
  'Intern',
  'Specialist',
  'Consultant',
  'Director',
  'Researcher',
  'Programmer',
  'Administrator',
  'Lead',
  'Officer',
  'Associate',
  'Strategist',
  'Technician',
  'Writer',
  'Advocate',
  'Owner',
  'Partner',
  'Executive',
  'Tester',
  'SRE',
  'SWE',
  'Head',
]
const MODIFIER = String.raw`(?:[A-Z][\w+#.'’/&-]*|i[A-Z]\w*|of|and|&|\/|-)`
const TITLE_RE = new RegExp(
  String.raw`((?:${MODIFIER}[ \t]+){0,6}(?:${TITLE_NOUNS.map((n) => `[${n[0]}${n[0]?.toLowerCase()}]${n.slice(1)}`).join('|')})s?(?:[ \t]+(?:I{1,3}|IV|V|[1-5]))?(?:[ \t]+of[ \t]+[A-Z][\w&]*(?:[ \t]+[A-Z][\w&]*){0,3})?(?:[ \t]*\([^)\n]{1,40}\))?)(?![\w-])`,
  'g',
)
/** Words a title-cased subject puts before the role: "Your Application For Mobile Engineer". */
const LEADING_NOISE = new Set(
  're fwd fw your our the a an new job position role update on for to at with thank thanks you we application applying applied received interview invitation invite hi hello dear next steps regarding about of and confirmation'.split(
    ' ',
  ),
)
/** Titles of the people writing to you, not the job: "Jane Doe, Technical Recruiter". */
const NOT_THE_ROLE = /\b(?:recruit\w*|talent|sourc\w*|people|hiring|hr|acquisition|coordinator|team)\b/i

/** Job-title-shaped phrases in a piece of text, in order. */
export function findTitles(text: string): Array<string> {
  const out: Array<string> = []
  for (const m of text.matchAll(TITLE_RE)) {
    const words = (m[1] ?? '').split(/\s+/)
    while (words.length > 1 && LEADING_NOISE.has((words[0] ?? '').toLowerCase())) {
      words.shift()
    }
    while (words.length > 1 && /^(?:of|and|&|\/|-)$/.test(words[0] ?? '')) {
      words.shift()
    }
    const title = words.join(' ')
    // One word alone is a role only when it's specific and capitalised: "Designer", not "engineers" or "Lead".
    const bare =
      words.length === 1 &&
      (/^[a-z]/.test(title) || /^(?:Lead|Head|Owner|Partner|Associate|Executive|Officer)s?$/.test(title))
    if (!bare && !NOT_THE_ROLE.test(title)) {
      out.push(title)
    }
  }
  return out
}

const clean = (s: string | undefined) => {
  const t = s
    ?.replace(/^(?:the|a|an)\s+/i, '')
    .replace(/[\s"'’]+$/, '')
    .trim()
  return t ? t : null
}

function findRole(subject: string, text: string): string | null {
  const body = text.slice(0, 4000)
  for (const p of ROLE_PATTERNS) {
    const role = clean(p.re.exec(`${subject}\n${body}`)?.[1])
    const vague = !role || /^(?:this|that|your|our|it|us|you|them)\b/i.test(role)
    if (!vague && (!p.loose || findTitles(role).length > 0)) {
      return role
    }
  }
  return findTitles(subject)[0] ?? findTitles(body)[0] ?? null
}

export function extractJobDetails(email: {
  fromAddress: string
  fromName: string | null
  subject: string
  text: string
}): JobDetails {
  const senderDomain = email.fromAddress.split('@')[1]?.toLowerCase() ?? ''
  const shared = !senderDomain || isSharedSenderDomain(senderDomain)
  const companyDomain = shared ? null : registrableDomain(senderDomain)

  let company: string | null = null
  let role: string | null = null
  for (const p of SUBJECT_PATTERNS) {
    const m = p.re.exec(email.subject)
    if (m) {
      company = clean(m[p.company])
      role = p.role ? clean(m[p.role]) : null
      break
    }
  }

  role ??= findRole(email.subject, email.text)

  company ??= companyFromSenderName(email.fromName)
  if (!company && companyDomain) {
    const label = companyDomain.split('.')[0] ?? ''
    company = label ? label.charAt(0).toUpperCase() + label.slice(1) : null
  }

  return { company, role, companyDomain }
}

/** Lower-cased, punctuation-free key for "is this the same company?". */
export function companyKey(name: string): string {
  return name
    .toLowerCase()
    .replaceAll(/\b(?:inc|llc|ltd|limited|corp|corporation|gmbh|co|plc|sa|ag)\b\.?/g, '')
    .replaceAll(/[^a-z0-9]/g, '')
}

const INTERVIEW_KIND_PATTERNS: Array<[InterviewKind, RegExp]> = [
  ['take_home', /take[- ]home|coding (?:challenge|assignment|exercise)|assessment/i],
  ['onsite', /on-?site|in[- ]person|super ?day|virtual onsite/i],
  ['final', /final (?:round|interview|stage)/i],
  ['hiring_manager', /hiring manager/i],
  ['technical', /technical|coding|system design|pair(?:ing)?|live code/i],
  ['recruiter_screen', /recruiter|phone screen|intro(?:ductory)? call|initial (?:call|chat|conversation)|screening/i],
]

/** Best guess at the round type from an invite. "other" when nothing fits; the person can fix it. */
export function guessInterviewKind(subject: string, text: string): InterviewKind {
  const haystack = `${subject}\n${text.slice(0, 2000)}`
  return INTERVIEW_KIND_PATTERNS.find(([, re]) => re.test(haystack))?.[0] ?? 'other'
}
