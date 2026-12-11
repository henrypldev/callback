// A stand-in tracker for app.test.contract: a change feed that opens, and a list with one
// application per feed connection made so far, so a reconnect is visible in the list.
// The first feed ends after 1.5 s, as a restarted server or a proxy would end it.
//   bun tools/feed-peer.mjs [port]     (default 4799)
const port = Number(process.argv[2] ?? 4799);
let connections = 0;
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
const json = (body) => Response.json(body, { headers: cors });
const server = Bun.serve({
  port,
  hostname: '127.0.0.1',
  fetch(request) {
    const { pathname } = new URL(request.url);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (pathname === '/api/v1/events') {
      connections += 1;
      const encoder = new TextEncoder();
      const first = connections === 1;
      return new Response(new ReadableStream({
        start(c) {
          c.enqueue(encoder.encode(': connected\n\n'));
          if (first) setTimeout(() => c.close(), 1500);
        },
      }), {
        headers: { ...cors, 'content-type': 'text/event-stream', 'cache-control': 'no-cache' },
      });
    }
    if (pathname === '/api/v1/applications') {
      return json(Array.from({ length: connections }, (_, i) => ({
        id: `app-${i + 1}`, company: `Company ${i + 1}`, role: 'Engineer', status: 'applied', source: 'manual',
        appliedAt: '2026-12-01T12:00:00.000Z', lastActivityAt: '2026-12-01T12:00:00.000Z', interviews: [],
      })));
    }
    if (pathname === '/api/v1/tokens' || pathname === '/api/v1/questions' || pathname === '/api/v1/agent/runs') return json([]);
    if (pathname === '/api/v1/activity') return json({ entries: [], nextBefore: null });
    if (pathname === '/api/v1/agent') return json({ available: false, reason: 'Not on this peer.', model: '', running: null });
    if (pathname === '/api/v1/preferences') {
      return json({
        agents: { minConfidence: 0.9, logApplications: true, markRejections: true, addInterviews: true, markOffers: false, askInChat: true, askHere: true },
        inbox: { applications: true, interviews: true, rejections: true, offers: true },
        builtinAgent: { enabled: false, prepNotes: false, feedbackRequests: false, followUps: false },
      });
    }
    if (pathname === '/api/v1/viewer') return json({ user: { onboardedAt: '2026-12-01T00:00:00.000Z' }, mailbox: null, classifier: { kind: 'heuristic' } });
    return new Response('not found', { status: 404, headers: cors });
  },
});
console.log(`feed peer on ${server.port}`);
