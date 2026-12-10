import type { Answer, Result, Sources, Store } from './app.contract.d.ts';

// The data module: every source app.contract asks for, answered from the
// tracker's HTTP API. The server's address is the person's (their tailnet
// name), so fetch is granted for any http(s) origin. The device token is a
// secret: the Keychain on iOS, Keystore-wrapped on Android, localStorage on
// the web build.

export const grants = ['net.fetch https:', 'net.fetch http:', 'secret.keep server', 'secret.keep token'].join('\n');

const ok = { ok: true, error: '' };
const refused = (error: string) => ({ ok: false, error });

const day = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
const dayTime = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const formatDay = (iso: string) => day.format(new Date(iso));

const KIND: Record<string, string> = {
  recruiter_screen: 'Recruiter screen',
  hiring_manager: 'Hiring manager',
  technical: 'Technical',
  take_home: 'Take-home',
  onsite: 'Onsite',
  final: 'Final',
  other: 'Other',
};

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

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => v !== null && typeof v === 'object';
const str = (v: unknown) => (typeof v === 'string' ? v : '');
// An ISO date as epoch milliseconds; 0 when the field is null.
const ms = (v: unknown) => (typeof v === 'string' ? Date.parse(v) || 0 : 0);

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

  forgetConnection: async (_args, store) => {
    store.forget('token');
    return ok;
  },

  // One event per write on the server; the count is what the list and detail re-ask on.
  watchChanges: ([server], store) => {
    let count = 0;
    return fetch(`${base(server)}/events`, {
      headers: { authorization: `Bearer ${store.get('token') ?? ''}` },
      exactStream: (event: { type: string }) => {
        if (event.type === 'error') throw new Error('The change feed closed.');
        count += 1;
        return { count };
      },
      exactStreamOpen: true,
    }) as unknown as Promise<Result<'watchChanges'>>;
  },

  loadApplications: async ([server], store): Promise<Result<'loadApplications'>> => {
    const body = await json(store, server, '/applications');
    if (!Array.isArray(body)) throw new Error('The server returned an invalid list.');
    return body.filter(isObj).map((a) => ({
      id: str(a.id),
      company: str(a.company),
      role: str(a.role),
      status: str(a.status),
      source: str(a.source),
      appliedDay: str(a.appliedAt).slice(0, 10),
      lastMs: ms(a.lastActivityAt),
      rounds: (Array.isArray(a.interviews) ? a.interviews.filter(isObj) : []).map((r) => ({
        id: str(r.id),
        round: Number(r.round) || 0,
        kind: str(r.kind),
        outcome: str(r.outcome),
        ms: ms(r.scheduledAt),
      })),
    }));
  },

  loadApplication: async ([server, id], store): Promise<Result<'loadApplication'>> => {
    const a = await json(store, server, `/applications/${encodeURIComponent(id)}`);
    if (!isObj(a)) throw new Error('The server returned an invalid application.');
    const interviews = Array.isArray(a.interviews) ? a.interviews.filter(isObj) : [];
    return {
      id: str(a.id),
      company: str(a.company),
      role: str(a.role),
      status: str(a.status),
      applied: formatDay(str(a.appliedAt)),
      notes: str(a.notes),
      rounds: interviews.map((r) => ({
        id: str(r.id),
        title: `Round ${String(r.round)} · ${KIND[str(r.kind)] ?? str(r.kind)}`,
        when: str(r.scheduledAt) ? dayTime.format(new Date(str(r.scheduledAt))) : '',
        outcome: str(r.outcome),
      })),
    };
  },

  saveStatus: async ([server, id, status], store) => {
    try {
      const res = await request(store, server, `/applications/${encodeURIComponent(id)}/status`, {
        method: 'PUT',
        body: JSON.stringify({ status }),
      });
      return res.ok ? ok : refused(`The server answered ${res.status}.`);
    } catch (e) {
      if ((e as { code?: string }).code === 'bake') throw e;
      return refused('Can’t reach the server.');
    }
  },
};

export const answer: Answer = (source, args, store, storage, native) => sources[source](args, store, storage, native);
