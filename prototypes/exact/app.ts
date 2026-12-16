import type { Answer, Result, Sources, Store } from './app.contract.d.ts';
import { scanMbox } from './mbox.ts';

// The data module: every source app.contract asks for, answered from the
// tracker's HTTP API. The server's address is the person's (their tailnet
// name), so fetch is granted for any http(s) origin. The device token is a
// secret: the Keychain on iOS, Keystore-wrapped on Android, localStorage on
// the web build.

export const grants = ['net.fetch https:', 'net.fetch http:', 'secret.keep server', 'secret.keep token', 'fs.read app:/tmp/picked', 'device.camera scanPurpose'].join('\n');

const ok = { ok: true, error: '' };
const refused = (error: string) => ({ ok: false, error });

// Messages per import request, as the server's contract asks.
const IMPORT_BATCH = 15;

const base = (server: string) => `${server.replace(/\/+$/, '')}/api/v1`;

function request(store: Store, server: string, path: string, init: RequestInit = {}) {
  return fetch(`${base(server)}${path}`, {
    ...init,
    exactTimeout: 10000,
    headers: { authorization: `Bearer ${store.get('token') ?? ''}`, 'content-type': 'application/json' },
  });
}

async function json(store: Store, server: string, path: string): Promise<unknown> {
  const res = await request(store, server, path);
  if (!res.ok) throw new Error(`The server answered ${res.status}.`);
  return res.json();
}

// A write: the reply says why the server refused, in words for the person.
async function write(store: Store, server: string, path: string, method: string, body?: unknown): Promise<{ ok: boolean; error: string; res?: Response }> {
  try {
    const res = await request(store, server, path, { method, body: body === undefined ? undefined : JSON.stringify(body) });
    if (res.ok) return { ...ok, res };
    if (res.status === 409 || res.status === 422 || res.status === 503) {
      const body: unknown = await res.json().catch(() => null);
      if (isObj(body) && str(body.reason) !== '') return refused(str(body.reason));
    }
    return refused(
      res.status === 400 ? 'The server didn’t accept that. Check the fields.'
      : res.status === 401 ? 'The server no longer knows this device’s token.'
      : res.status === 403 ? 'This needs a device token with full access.'
      : res.status === 404 ? 'That is gone from the tracker.'
      : `The server answered ${res.status}.`);
  } catch (e) {
    if ((e as { code?: string }).code === 'bake') throw e;
    return refused('Can’t reach the server.');
  }
}

const orNull = (v: string) => (v.trim() === '' ? null : v.trim());
// "2026-12-01" as the noon-UTC instant the web app stores, so the day never shifts.
const noon = (day: string) => `${day}T12:00:00.000Z`;
// A local "2026-12-15T15:00" and the zone's offset (minutes east of UTC) as an ISO instant, or null.
function instant(local: string, offset: number): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(local);
  if (!m) return null;
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) - offset * 60000).toISOString();
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => v !== null && typeof v === 'object';
const str = (v: unknown) => (typeof v === 'string' ? v : '');
// An ISO date as epoch milliseconds; 0 when the field is null.
const ms = (v: unknown) => (typeof v === 'string' ? Date.parse(v) || 0 : 0);

const list = (v: unknown) => (Array.isArray(v) ? v.filter(isObj) : []);
const groupLabel = (s: string) =>
  s === 'interviewing' ? 'Talking' : s === 'offer' ? 'Offer' : s === 'applied' ? 'Applied' : 'Closed';
const kindLabel: Record<string, string> = {
  recruiter_screen: 'recruiter screen',
  hiring_manager: 'hiring manager',
  technical: 'technical',
  take_home: 'take-home',
  onsite: 'onsite',
  final: 'final',
  other: 'interview',
};

// Who made a change, as Activity names them: "You", "Inbox", or the agent's app ("Claude").
function actorOf(v: unknown): { kind: string; name: string } {
  const a = isObj(v) ? v : {};
  if (a.kind === 'agent') return { kind: 'agent', name: str(a.name) || 'An agent' };
  if (a.kind === 'inbox') return { kind: 'inbox', name: 'Inbox' };
  return { kind: 'you', name: 'You' };
}

// The email (or chat line) behind a change, split so the view can highlight `hit`.
function quoteOf(v: unknown) {
  const e = isObj(v) ? v : null;
  return {
    hasQuote: e !== null && str(e.hit) !== '',
    from: str(e?.from),
    before: str(e?.before),
    hit: str(e?.hit),
    after: str(e?.after),
    emailId: str(e?.emailId),
  };
}

const percent = (v: unknown) => (typeof v === 'number' ? Math.round(v * 100) : -1);

// The sentence for one activity entry ("Figma booked your technical round") and the title of its
// "why" card. The server sends what changed; the words are the client's.
function wordsFor(change: Obj, company: string, actor: string): { title: string; why: string; tile: string } {
  const c = company || 'An application';
  switch (change.kind) {
    case 'created':
      return { title: actor === 'Inbox' ? `Applied to ${c}` : `Added ${c}`, why: `Why ${c} was added`, tile: 'created' };
    case 'status': {
      const to = str(change.to);
      if (to === 'rejected') return { title: `${c} closed your application`, why: `Why ${c} was closed`, tile: 'closed' };
      if (to === 'withdrawn') return { title: `Withdrew from ${c}`, why: `Why ${c} was closed`, tile: 'closed' };
      if (to === 'offer') return { title: `${c} sent an offer`, why: `Why ${c} is an offer`, tile: 'offer' };
      return { title: `Moved ${c} to ${groupLabel(to)}`, why: `Why ${c} moved to ${groupLabel(to)}`, tile: 'status' };
    }
    case 'edited': {
      const fields = Array.isArray(change.fields) ? change.fields.map(String) : [];
      return { title: `Edited ${c}${fields.length > 0 ? `: ${fields.join(', ')}` : ''}`, why: `Why ${c} was edited`, tile: 'edited' };
    }
    case 'interview_added':
      return { title: `${c} booked your ${kindLabel[str(change.interviewKind)] ?? 'interview'} round`, why: `Why the round was booked`, tile: 'interview' };
    case 'interview_updated': {
      const o = str(change.outcome);
      const n = Number(change.round) || 0;
      return {
        title: o === 'completed' ? `Round ${n} at ${c} done` : o === 'cancelled' ? `Round ${n} at ${c} cancelled` : `Round ${n} at ${c} moved`,
        why: `Why round ${n} changed`,
        tile: 'interview',
      };
    }
    case 'note_added':
      return { title: str(change.title) !== '' ? `${str(change.title)} for ${c}` : `Prep notes for ${c}`, why: `Why ${actor} wrote this`, tile: 'note' };
    case 'contact_added':
      return { title: `Added ${str(change.name)} at ${c}`, why: `Where ${str(change.name)} came from`, tile: 'contact' };
    case 'follow_up':
      return change.at == null
        ? { title: `Follow-up cleared for ${c}`, why: `Why the follow-up was cleared`, tile: 'followup' }
        : { title: `${str(change.label) || 'Follow-up'} set for ${c}`, why: `Why ${actor} set this`, tile: 'followup' };
    case 'merged':
      return { title: `Merged ${str(change.company)} into ${c}`, why: `Why these were merged`, tile: 'edited' };
    case 'deleted':
      return { title: `Deleted ${c}`, why: `Why ${c} was deleted`, tile: 'closed' };
    case 'asked':
      return { title: `Asked: ${str(change.text)}`, why: `Why ${actor} asked`, tile: 'question' };
    case 'answered':
      return { title: `${change.answer === 'yes' ? 'Yes' : 'No'} to “${str(change.text)}”`, why: `What the question was about`, tile: 'question' };
    default:
      return { title: `Changed ${c}`, why: `Why ${c} changed`, tile: 'edited' };
  }
}

function entryOf(e: Obj) {
  const actor = actorOf(e.actor);
  const change = isObj(e.change) ? e.change : {};
  const quote = quoteOf(e.evidence);
  const sure = actor.kind === 'you' ? -1 : percent(e.confidence);
  return {
    id: str(e.id),
    appId: str(e.applicationId),
    company: str(e.company),
    ...wordsFor(change, str(e.company), actor.name),
    actorKind: actor.kind,
    actor: actor.name,
    // What the sub-line says after the actor: how sure, else whose email.
    note: sure >= 0 ? `${sure}% sure` : quote.from,
    sure,
    ...quote,
    undoable: e.undoable === true,
    undone: e.undoneAt != null,
    unread: e.unread === true,
    ms: ms(e.at),
  };
}

function questionOf(q: Obj) {
  const asker = actorOf(q.askedBy);
  const proposal = isObj(q.proposal) ? q.proposal : {};
  return {
    id: str(q.id),
    appId: str(q.applicationId),
    company: str(q.company),
    role: str(q.role),
    askerKind: asker.kind,
    asker: asker.kind === 'inbox' ? 'Your inbox' : asker.name,
    text: str(q.text),
    yesLabel: str(q.yesLabel) || 'Yes',
    noLabel: str(q.noLabel) || 'No',
    proposalKind: str(proposal.kind),
    proposalTo: proposal.kind === 'status' ? str(proposal.to) : proposal.kind === 'create' ? str(proposal.status) : '',
    sure: percent(q.confidence),
    ...quoteOf(q.evidence),
    alsoInChat: q.alsoInChat === true,
    ms: ms(q.createdAt),
  };
}

// Strips the Markdown an agent writes (`**Format**:`) to plain lines.
const plain = (md: string) => md.replace(/\*\*(.+?)\*\*/g, '$1').replace(/^#+\s*/gm, '').trim();

const runOf = (r: Obj) => ({
  id: str(r.id),
  job: str(r.job),
  appId: str(r.applicationId),
  company: str(r.company),
  status: str(r.status),
  trigger: str(r.trigger),
  summary: str(r.summary),
  error: str(r.error),
  ms: ms(r.finishedAt) || ms(r.startedAt) || ms(r.createdAt),
});

// Events seen across every stream; never reset, so a reopened feed still changes `count`.
let feedCount = 0;

const sources: Sources = {
  loadConnection: async (_args, store): Promise<Result<'loadConnection'>> => {
    const server = store.get('server') ?? '';
    return { server, connected: server !== '' && (store.get('token') ?? '') !== '' };
  },

  saveConnection: async ([server, token], store) => {
    if (!/^https?:\/\/[^/]+/.test(server)) return refused('Start the address with https://');
    try {
      const res = await fetch(`${base(server)}/viewer`, { exactTimeout: 10000, headers: { authorization: `Bearer ${token}` } });
      if (res.status === 401) return refused('The server doesn’t know that token.');
      if (!res.ok) return refused(`The server answered ${res.status}.`);
    } catch (e) {
      if ((e as { code?: string }).code === 'bake') throw e;
      return refused('Can’t reach that address. Is the server running, and are you on your tailnet?');
    }
    store.set('server', server);
    store.set('token', token);
    return ok;
  },

  // A Device token's QR code from the web app's Agents page:
  // callback://connect?server=<address>&token=<token>.
  connectWithCode: async ([code], store, storage, native) => {
    const query = code.startsWith('callback://connect?') ? code.slice('callback://connect?'.length) : '';
    // By hand: the data module's runtime may have no URLSearchParams.
    const param = (name: string) => {
      const pair = query.split('&').find((p) => p.startsWith(`${name}=`));
      try {
        return pair ? decodeURIComponent(pair.slice(name.length + 1).replaceAll('+', ' ')) : '';
      } catch {
        return '';
      }
    };
    const server = param('server');
    const token = param('token');
    if (server === '' || token === '') return refused('That isn’t a Callback code. Make one on the tracker’s Agents page.');
    return sources.saveConnection([server, token], store, storage, native);
  },

  forgetConnection: async (_args, store) => {
    store.forget('token');
    return ok;
  },

  // One event per write on the server; the count is what the list and detail re-ask on.
  // The count outlives a stream, so a reopened feed (its `open` event counts) asks them again
  // and a change made during the gap shows. An ended stream answers `down`; the view reopens
  // it by refreshing this resource, after a back-off (the data module has no timers).
  watchChanges: ([server], store) =>
    fetch(`${base(server)}/events`, {
      headers: { authorization: `Bearer ${store.get('token') ?? ''}` },
      exactStream: (event: { type: string }) => {
        if (event.type === 'error') return { count: feedCount, down: true };
        feedCount += 1;
        return { count: feedCount, down: false };
      },
      exactStreamOpen: true,
      // The server sends a keep-alive every 25 s; two missed ones mean a dead link (Wi-Fi gone, no close).
      exactIdleTimeout: 60000,
    }) as unknown as Promise<Result<'watchChanges'>>,

  loadApplications: async ([server], store): Promise<Result<'loadApplications'>> => {
    const body = await json(store, server, '/applications');
    if (!Array.isArray(body)) throw new Error('The server returned an invalid list.');
    return body.filter(isObj).map((a) => {
      const question = isObj(a.question) ? a.question : null;
      return {
        id: str(a.id),
        company: str(a.company),
        role: str(a.role),
        status: str(a.status),
        source: str(a.source),
        appliedDay: str(a.appliedAt).slice(0, 10),
        // The latest activity entry: "no reply in N days" counts from it.
        lastMs: isObj(a.lastChange) ? ms(a.lastChange.at) : ms(a.lastActivityAt),
        followUpMs: ms(a.followUpAt),
        followUpLabel: str(a.followUpLabel),
        questionId: str(question?.id),
        rounds: list(a.interviews).map((r) => ({
          id: str(r.id),
          round: Number(r.round) || 0,
          kind: str(r.kind),
          outcome: str(r.outcome),
          ms: ms(r.scheduledAt),
        })),
      };
    });
  },

  loadApplication: async ([server, id], store): Promise<Result<'loadApplication'>> => {
    const a = await json(store, server, `/applications/${encodeURIComponent(id)}`);
    if (!isObj(a)) throw new Error('The server returned an invalid application.');
    return {
      id: str(a.id),
      company: str(a.company),
      role: str(a.role),
      status: str(a.status),
      source: str(a.source),
      location: str(a.location),
      jobUrl: str(a.jobUrl),
      companyDomain: str(a.companyDomain),
      notes: str(a.notes),
      salary: str(a.salary),
      followUpMs: ms(a.followUpAt),
      followUpLabel: str(a.followUpLabel),
      appliedDay: str(a.appliedAt).slice(0, 10),
      interviews: list(a.interviews).map((r) => ({
        id: str(r.id),
        round: Number(r.round) || 0,
        kind: str(r.kind),
        outcome: str(r.outcome),
        ms: ms(r.scheduledAt),
        notes: str(r.notes),
      })),
      emails: list(a.emails).map((e) => ({
        id: str(e.id),
        subject: str(e.subject),
        sender: str(e.fromName) || str(e.fromAddress),
        intent: str(e.intent),
        snippet: str(e.snippet),
        ms: ms(e.receivedAt),
      })),
      contacts: list(a.contacts).map((c) => ({ id: str(c.id), name: str(c.name), role: str(c.role), email: str(c.email) })),
      prepNotes: list(a.prepNotes).map((n) => ({
        id: str(n.id),
        title: str(n.title),
        body: plain(str(n.body)),
        author: actorOf(n.author).name,
        ms: ms(n.createdAt),
      })),
      history: list(a.activity).map(entryOf),
    };
  },

  loadMergeTargets: async ([server, id], store): Promise<Result<'loadMergeTargets'>> => {
    const body = await json(store, server, `/applications/${encodeURIComponent(id)}/merge-targets`);
    if (!Array.isArray(body)) throw new Error('The server returned an invalid list.');
    return body.filter(isObj).map((t) => ({
      id: str(t.id),
      company: str(t.company),
      role: str(t.role),
      status: str(t.status),
      likely: t.likely === true,
    }));
  },

  // A token that can list tokens has full access: the others get a 403 there.
  loadAccess: async ([server], store): Promise<Result<'loadAccess'>> => {
    const res = await request(store, server, '/tokens');
    if (res.status === 403) return { full: false };
    if (!res.ok) throw new Error(`The server answered ${res.status}.`);
    return { full: true };
  },

  loadViewer: async ([server], store): Promise<Result<'loadViewer'>> => {
    const v = await json(store, server, '/viewer');
    if (!isObj(v)) throw new Error('The server returned an invalid viewer.');
    const user = isObj(v.user) ? v.user : {};
    const m = isObj(v.mailbox) ? v.mailbox : null;
    const classifier = isObj(v.classifier) ? v.classifier : {};
    const login = isObj(v.imapLogin) ? v.imapLogin : null;
    return {
      onboarded: user.onboardedAt != null,
      hasMailbox: m !== null,
      user: str(m?.user),
      host: str(m?.host),
      folder: str(m?.folder),
      status: str(m?.status),
      startDay: str(m?.startDate).slice(0, 10),
      scanned: Number(m?.scanned) || 0,
      matched: Number(m?.matched) || 0,
      lastSyncedMs: ms(m?.lastSyncedAt),
      lastError: str(m?.lastError),
      progress: Number(m?.progress) || 0,
      caughtUp: m?.caughtUp === true,
      cursorMs: ms(m?.cursor),
      classifier: str(classifier.kind),
      fallback: str(classifier.fallbackReason),
      loginUser: str(login?.user),
      loginHost: str(login?.host),
    };
  },

  finishOnboarding: async ([server], store) => {
    const { ok: done, error } = await write(store, server, '/onboarding/finish', 'POST');
    return { ok: done, error };
  },

  // The server logs in with these before it saves them; a refusal says why (422 { reason }).
  saveMailboxLogin: async ([server, user, password, host], store) => {
    const { ok: done, error } = await write(store, server, '/mailbox/login', 'PUT', { user, password, host });
    return { ok: done, error };
  },

  startMailbox: async ([server, day, offset], store) => {
    const startDate = instant(`${day}T00:00`, offset);
    if (!startDate) return { ok: false, error: 'Choose a start date.', message: '' };
    const { ok: done, error } = await write(store, server, '/mailbox/start', 'POST', { startDate });
    return { ok: done, error, message: '' };
  },

  syncMailbox: async ([server], store) => {
    const r = await write(store, server, '/mailbox/sync', 'POST', {});
    if (!r.ok || !r.res) return { ok: false, error: r.error, message: '' };
    const body = (await r.res.json()) as { step?: Obj };
    const step = body.step ?? {};
    const message =
      step.kind === 'ran'
        ? `Checked ${Number(step.fetched) || 0} new emails, ${Number(step.matched) || 0} matched.${step.caughtUp === true ? '' : ' More to go; it continues in the background.'}`
        : step.kind === 'skipped' ? 'A check is already running in the background.'
        : step.kind === 'login_failed' ? 'The mail server refused the login.'
        : `Check failed: ${str(step.message)}`;
    return { ok: true, error: '', message };
  },

  rescanMailbox: async ([server], store) => {
    const r = await write(store, server, '/mailbox/rescan', 'POST', {});
    if (!r.ok || !r.res) return { ok: false, error: r.error, message: '' };
    const body = (await r.res.json()) as { result?: string };
    const message =
      body.result === 'started' ? 'Rescanning from the start date. Applications found in email will reappear as it goes.'
      : body.result === 'busy' ? 'A check is running right now. Try again in a minute.'
      : 'Choose a start date first.';
    return { ok: true, error: '', message };
  },

  // A Takeout .mbox the person picked: read here, and only the job-looking mail is sent, in batches.
  importMbox: async ([server, path, sinceDay, offset], store, storage) => {
    const since = instant(`${sinceDay}T00:00`, offset);
    if (since === null) return { ok: false, error: 'Choose the day your job search started.', read: 0, found: 0, recorded: 0, matched: 0 };
    let scan: Awaited<ReturnType<typeof scanMbox>>;
    try {
      const { size } = await storage.fs.stat(path);
      scan = await scanMbox(size, (position, length) => storage.fs.readRange(path, position, length).then((b) => new Uint8Array(b)), Date.parse(since));
    } catch (e) {
      if ((e as { code?: string }).code === 'bake') throw e;
      return { ok: false, error: 'Couldn’t read that file.', read: 0, found: 0, recorded: 0, matched: 0 };
    }
    let recorded = 0;
    let matched = 0;
    for (let i = 0; i < scan.messages.length; i += IMPORT_BATCH) {
      const sent = await write(store, server, '/mailbox/import', 'POST', { messages: scan.messages.slice(i, i + IMPORT_BATCH) });
      if (!sent.ok || !sent.res) return { ok: false, error: sent.error, read: scan.read, found: scan.messages.length, recorded, matched };
      const counts = (await sent.res.json()) as { recorded?: number; matched?: number };
      recorded += Number(counts.recorded) || 0;
      matched += Number(counts.matched) || 0;
    }
    return { ok: true, error: '', read: scan.read, found: scan.messages.length, recorded, matched };
  },

  loadTokens: async ([server], store): Promise<Result<'loadTokens'>> => {
    const body = await json(store, server, '/tokens');
    if (!Array.isArray(body)) throw new Error('The server returned an invalid list.');
    const mine = (store.get('token') ?? '').slice(-4);
    return body.filter(isObj).map((t) => ({
      id: str(t.id),
      name: str(t.name),
      hint: str(t.hint),
      access: str(t.access),
      client: str(t.client),
      createdMs: ms(t.createdAt),
      usedMs: ms(t.lastUsedAt),
      current: str(t.hint) === mine,
    }));
  },

  createToken: async ([server, name, access, client], store) => {
    const r = await write(store, server, '/tokens', 'POST', { name: name.trim(), access, client: access === 'full' ? 'other' : client });
    if (!r.ok || !r.res) return { ok: false, error: r.error, name: '', token: '' };
    const body = await r.res.json();
    return { ok: true, error: '', name: isObj(body) ? str(body.name) : name, token: isObj(body) ? str(body.token) : '' };
  },

  revokeToken: async ([server, id], store) => {
    const { ok: done, error } = await write(store, server, `/tokens/${encodeURIComponent(id)}`, 'DELETE');
    return { ok: done, error };
  },

  // Open questions, oldest first: "Needs you".
  loadQuestions: async ([server], store): Promise<Result<'loadQuestions'>> => {
    const body = await json(store, server, '/questions');
    if (!Array.isArray(body)) throw new Error('The server returned an invalid list.');
    return body.filter(isObj).map(questionOf);
  },

  answerQuestion: async ([server, id, answer], store) => {
    const { ok: done, error } = await write(store, server, `/questions/${encodeURIComponent(id)}/answer`, 'POST', { answer });
    return { ok: done, error };
  },

  // The newest 100 changes, grouped by the day they happened in the phone's zone, and the
  // agents that made any of them (Activity's filter chips).
  loadActivity: async ([server, offset], store): Promise<Result<'loadActivity'>> => {
    const body = await json(store, server, '/activity?limit=100');
    if (!isObj(body) || !Array.isArray(body.entries)) throw new Error('The server returned an invalid page.');
    const days: { day: string; ms: number; entries: ReturnType<typeof entryOf>[] }[] = [];
    const agents: string[] = [];
    for (const entry of list(body.entries).map(entryOf)) {
      if (entry.actorKind === 'agent' && !agents.includes(entry.actor)) agents.push(entry.actor);
      const day = new Date(entry.ms + offset * 60000).toISOString().slice(0, 10);
      const last = days.at(-1);
      if (last && last.day === day) last.entries.push(entry);
      else days.push({ day, ms: entry.ms, entries: [entry] });
    }
    return { days, agents };
  },

  undoChange: async ([server, id], store) => {
    const { ok: done, error } = await write(store, server, `/activity/${encodeURIComponent(id)}/undo`, 'POST');
    return { ok: done, error };
  },

  markSeen: async ([server], store) => {
    const { ok: done, error } = await write(store, server, '/activity/seen', 'POST');
    return { ok: done, error };
  },

  loadPreferences: async ([server], store): Promise<Result<'loadPreferences'>> => {
    const p = await json(store, server, '/preferences');
    if (!isObj(p)) throw new Error('The server returned invalid preferences.');
    const agents = isObj(p.agents) ? p.agents : {};
    const inbox = isObj(p.inbox) ? p.inbox : {};
    const builtin = isObj(p.builtinAgent) ? p.builtinAgent : {};
    return {
      minConfidence: Math.round((Number(agents.minConfidence) || 0.9) * 100),
      logApplications: agents.logApplications === true,
      markRejections: agents.markRejections === true,
      addInterviews: agents.addInterviews === true,
      markOffers: agents.markOffers === true,
      askInChat: agents.askInChat === true,
      askHere: agents.askHere === true,
      inboxApplications: inbox.applications === true,
      inboxInterviews: inbox.interviews === true,
      inboxRejections: inbox.rejections === true,
      inboxOffers: inbox.offers === true,
      builtinEnabled: builtin.enabled === true,
      builtinPrepNotes: builtin.prepNotes === true,
      builtinFeedbackRequests: builtin.feedbackRequests === true,
      builtinFollowUps: builtin.followUps === true,
    };
  },

  // One rule, by its place in Preferences ("agents.markOffers"): the rest are sent back as they are.
  setRule: async ([server, key, value], store) => {
    const [group, field] = key.split('.');
    let current: unknown;
    try {
      current = await json(store, server, '/preferences');
    } catch (e) {
      if ((e as { code?: string }).code === 'bake') throw e;
      return refused('Can’t reach the server.');
    }
    if (!isObj(current) || !isObj(current[group]) || !(field in current[group])) return refused('That setting isn’t on this server.');
    const next = { ...current, [group]: { ...current[group], [field]: group === 'agents' && field === 'minConfidence' ? value / 100 : value === 1 } };
    const { ok: done, error } = await write(store, server, '/preferences', 'PUT', next);
    return { ok: done, error };
  },

  // The built-in agent: whether it can run, what it is doing, and what it did lately.
  loadAgent: async ([server], store): Promise<Result<'loadAgent'>> => {
    const [status, runs] = await Promise.all([json(store, server, '/agent'), json(store, server, '/agent/runs')]);
    if (!isObj(status) || !Array.isArray(runs)) throw new Error('The server returned an invalid agent.');
    return {
      available: status.available === true,
      reason: str(status.reason),
      model: str(status.model),
      runs: runs.filter(isObj).slice(0, 20).map(runOf),
    };
  },

  runAgent: async ([server, job, appId], store) => {
    const { ok: done, error } = await write(store, server, '/agent/runs', 'POST', { job, applicationId: appId === '' ? null : appId });
    return { ok: done, error };
  },

  saveFollowUp: async ([server, id, when, label, offset], store) => {
    const at = when === '' ? null : instant(when, offset);
    const { ok: done, error } = await write(store, server, `/applications/${encodeURIComponent(id)}/follow-up`, 'PUT', { at, label: at === null ? null : orNull(label) });
    return { ok: done, error };
  },

  saveStatus: async ([server, id, status], store) => {
    const { ok: done, error } = await write(store, server, `/applications/${encodeURIComponent(id)}/status`, 'PUT', { status });
    return { ok: done, error };
  },

  saveApplication: async ([server, id, company, role, status, location, jobUrl, domain, notes, salary, day], store) => {
    const body = {
      company: company.trim(),
      role: role.trim(),
      status,
      location: orNull(location),
      jobUrl: orNull(jobUrl),
      companyDomain: orNull(domain)?.toLowerCase() ?? null,
      notes: orNull(notes),
      salary: orNull(salary),
      appliedAt: noon(day),
    };
    const { ok: done, error } = await write(store, server, `/applications/${encodeURIComponent(id)}`, 'PUT', body);
    return { ok: done, error };
  },

  createApplication: async ([server, company, role, status, location, jobUrl, domain, notes, salary, day], store) => {
    const body = {
      company: company.trim(),
      role: role.trim(),
      status,
      location: orNull(location),
      jobUrl: orNull(jobUrl),
      companyDomain: orNull(domain)?.toLowerCase() ?? null,
      notes: orNull(notes),
      salary: orNull(salary),
      appliedAt: noon(day),
    };
    const made = await write(store, server, '/applications', 'POST', body);
    if (!made.ok || !made.res) return { ok: false, error: made.error, id: '' };
    const created = await made.res.json();
    return { ok: true, error: '', id: isObj(created) ? str(created.id) : '' };
  },

  removeApplication: async ([server, id], store) => {
    const { ok: done, error } = await write(store, server, `/applications/${encodeURIComponent(id)}`, 'DELETE');
    return { ok: done, error };
  },

  mergeApplication: async ([server, id, target], store) => {
    const { ok: done, error } = await write(store, server, `/applications/${encodeURIComponent(id)}/merge`, 'POST', { targetId: target });
    return { ok: done, error };
  },

  saveRound: async ([server, appId, id, kind, outcome, when, notes, offset], store) => {
    const body = { kind, outcome, scheduledAt: instant(when, offset), notes: orNull(notes) };
    const { ok: done, error } =
      id === ''
        ? await write(store, server, `/applications/${encodeURIComponent(appId)}/interviews`, 'POST', body)
        : await write(store, server, `/interviews/${encodeURIComponent(id)}`, 'PUT', body);
    return { ok: done, error };
  },

  removeRound: async ([server, id], store) => {
    const { ok: done, error } = await write(store, server, `/interviews/${encodeURIComponent(id)}`, 'DELETE');
    return { ok: done, error };
  },
};

export const answer: Answer = (source, args, store, storage, native) => sources[source](args, store, storage, native);
