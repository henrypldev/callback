// One function per layer of the app. Each gets the driver context from drive.cjs.

const app = (company, role, status, appliedAt, extra = {}) => ({
  company,
  role,
  status,
  location: null,
  jobUrl: null,
  companyDomain: null,
  notes: null,
  appliedAt,
  ...extra,
});

/** Empties the server, then adds a known set. Returns each application's id by company+role. */
async function seed({ api }) {
  for (const a of (await api('/applications')).body) await api(`/applications/${a.id}`, { method: 'DELETE' });
  const ids = {};
  const add = async (a) => {
    ids[`${a.company}/${a.role}`] = (await api('/applications', { method: 'POST', body: a })).body.id;
  };
  await add(app('Acme Robotics', 'Staff Engineer', 'applied', '2026-12-01T12:00:00.000Z', { location: 'Remote', jobUrl: 'https://acme.example/jobs/1', companyDomain: 'acme.com', notes: 'Referral from Sam' }));
  await add(app('Globex', 'Senior Designer', 'interviewing', '2026-11-20T12:00:00.000Z'));
  await add(app('Acme Robotics', 'Principal Engineer', 'applied', '2026-11-28T12:00:00.000Z'));
  await add(app('Initech', 'Product Manager', 'rejected', '2026-10-15T12:00:00.000Z'));
  await add(app('Hooli', 'Engineering Manager', 'offer', '2026-10-01T12:00:00.000Z'));
  const globex = ids['Globex/Senior Designer'];
  const future = new Date(Date.now() + 5 * 86400000);
  future.setUTCHours(15, 0, 0, 0);
  await api(`/applications/${globex}/interviews`, { method: 'POST', body: { kind: 'technical', outcome: 'scheduled', scheduledAt: future.toISOString(), notes: 'Pairing with Dana' } });
  await api(`/applications/${globex}/interviews`, { method: 'POST', body: { kind: 'recruiter_screen', outcome: 'completed', scheduledAt: '2026-12-02T10:00:00.000Z', notes: null } });
  return ids;
}

module.exports = {
  async home(ctx) {
    const { ui, api, step, assert, eq, connect, SERVER } = ctx;
    ctx.ids = await seed(ctx);
    await step('before connecting, the list offers to connect', async () => {
      await ui.waitFor('connect-first');
    });
    await step('a wrong token is refused and the sheet stays', async () => {
      await ui.tap('connect-first');
      await ui.type('server', SERVER);
      await ui.type('token', 'cbk_wrong');
      await ui.tap('connect-save');
      await ui.waitText('connect-error', 'The server doesn’t know that token.');
      await ui.tap('connect-cancel');
    });
    await step('a device token connects and the list shows every application', async () => {
      await connect(ui);
      await ui.waitFor('search');
      const server = (await api('/applications')).body;
      for (const a of server) await ui.waitFor(`app-${a.id}`);
      eq(await ui.page.locator('[data-testid^="app-"]').count(), server.length, 'rows');
      await ui.shot('home');
    });
    await step('the greeting and summary say what is going on', async () => {
      assert(/^Good (morning|afternoon|evening)$/.test(await ui.text('greeting')), 'greeting');
      await ui.waitText('summary', 'One interview coming up, 3 applications in progress.');
    });
    await step('Coming up lists the scheduled round', async () => {
      await ui.waitFor(`soon-${ctx.ids['Globex/Senior Designer']}-1`);
    });
    await step('the status filter narrows the list and keeps its counts', async () => {
      await ui.choose('filter', 'applied');
      eq(await ui.page.locator('[data-testid^="app-"]').count(), 2, 'applied rows');
      await ui.choose('filter', 'rejected');
      eq(await ui.page.locator('[data-testid^="app-"]').count(), 1, 'rejected rows');
      await ui.choose('filter', 'all');
      eq(await ui.page.locator('[data-testid^="app-"]').count(), 5, 'all rows');
    });
    await step('search matches company and role', async () => {
      await ui.type('search', 'acme');
      eq(await ui.page.locator('[data-testid^="app-"]').count(), 2, 'acme rows');
      await ui.type('search', 'designer');
      eq(await ui.page.locator('[data-testid^="app-"]').count(), 1, 'designer rows');
      await ui.type('search', 'zzz');
      await ui.waitFor('none');
      await ui.type('search', '');
    });
    await step('a status change made elsewhere shows up live', async () => {
      const id = ctx.ids['Acme Robotics/Staff Engineer'];
      await api(`/applications/${id}/status`, { method: 'PUT', body: { status: 'offer' } });
      await ui.waitText('summary', 'One interview coming up, 2 applications in progress.');
    });
  },
};
