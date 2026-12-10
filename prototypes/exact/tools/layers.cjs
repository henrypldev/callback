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

  async detail(ctx) {
    const { ui, api, step, assert, eq, sleep } = ctx;
    const id = (name) => ctx.ids[name];
    const staff = id('Acme Robotics/Staff Engineer');
    const principal = id('Acme Robotics/Principal Engineer');
    const initech = id('Initech/Product Manager');
    const rounds = async (appId) => (await api(`/applications/${appId}`)).body.interviews;
    const back = () => ui.page.getByText('Back', { exact: true }).first().click().then(() => sleep(300));
    const count = (prefix) => ui.page.locator(`[data-testid^="${prefix}"]`).count();

    await step('a row opens its application with the facts the server holds', async () => {
      await ui.tap(`app-${staff}`);
      await ui.waitText('detail-title', 'Acme Robotics');
      const server = (await api(`/applications/${staff}`)).body;
      eq(await ui.text('detail-role'), server.role, 'role');
      eq(await ui.text('detail-location'), 'Remote', 'location');
      eq(await ui.text('detail-domain'), 'acme.com', 'domain');
      eq(await ui.text('detail-notes'), 'Referral from Sam', 'notes');
      eq(await ui.text('detail-applied'), 'Dec 1, 2026', 'applied day');
      eq(await ui.text('detail-source'), 'By you', 'source');
      await ui.shot('detail');
    });
    await step('a status tap changes the status on the server and shows in History', async () => {
      await ui.tap('status-interviewing');
      await ui.waitFor('status-current');
      eq((await api(`/applications/${staff}`)).body.status, 'interviewing', 'server status');
      await ui.waitText('event-0', /Moved to Interviewing/);
      await ui.tap('status-rejected');
      await sleep(600);
      eq((await api(`/applications/${staff}`)).body.status, 'rejected', 'server status');
    });
    await step('Edit fills the sheet from the application; Save is disabled until it is valid', async () => {
      await ui.tap('edit');
      await ui.waitFor('edit-company');
      eq(await ui.page.locator(ui.t('edit-company')).inputValue(), 'Acme Robotics', 'company prefilled');
      eq(await ui.page.locator(ui.t('edit-day')).inputValue(), '2026-12-01', 'day prefilled');
      await ui.type('edit-company', '');
      assert(await ui.page.locator(ui.t('edit-save')).isDisabled(), 'save disabled with no company');
      await ui.waitText('edit-hint', 'Enter the company to save.');
      await ui.shot('edit');
    });
    await step('saving an edit changes every field on the server', async () => {
      await ui.type('edit-company', 'Acme Robotics Inc');
      await ui.type('edit-role', 'Staff Engineer II');
      await ui.choose('edit-status', 'offer');
      await ui.type('edit-location', 'Berlin');
      await ui.type('edit-url', 'https://acme.example/jobs/2');
      await ui.type('edit-domain', 'ACME.io');
      await ui.type('edit-notes', 'Second call went well');
      await ui.type('edit-day', '2026-12-03');
      await ui.tap('edit-save');
      await ui.waitGone('edit-save');
      const a = (await api(`/applications/${staff}`)).body;
      eq([a.company, a.role, a.status, a.location, a.jobUrl, a.companyDomain, a.notes, a.appliedAt.slice(0, 10)],
        ['Acme Robotics Inc', 'Staff Engineer II', 'offer', 'Berlin', 'https://acme.example/jobs/2', 'acme.io', 'Second call went well', '2026-12-03'], 'server fields');
      await ui.waitText('detail-title', 'Acme Robotics Inc');
    });
    const when = '2026-12-20T14:30';
    await step('Add round sends the kind, time and notes to the server', async () => {
      await ui.tap('add-round');
      await ui.waitText('round-title', 'Round 1');
      await ui.choose('round-kind', 'onsite');
      await ui.type('round-when', when);
      await ui.type('round-notes', 'Bring a laptop');
      await ui.tap('round-save');
      await ui.waitGone('round-save');
      const [r] = await rounds(staff);
      eq([r.kind, r.outcome, r.scheduledAt, r.notes], ['onsite', 'scheduled', new Date(when).toISOString(), 'Bring a laptop'], 'server round');
      await ui.waitFor('round-1');
    });
    await step('a round opens filled; its outcome changes on the server', async () => {
      await ui.tap('round-1');
      eq(await ui.page.locator(ui.t('round-when')).inputValue(), when, 'when prefilled');
      eq(await ui.page.locator(ui.t('round-kind')).inputValue(), 'onsite', 'kind prefilled');
      await ui.choose('round-outcome', 'completed');
      await ui.tap('round-save');
      await ui.waitGone('round-save');
      eq((await rounds(staff))[0].outcome, 'completed', 'server outcome');
    });
    await step('a round is removed after asking, and gone from the server', async () => {
      await ui.tap('round-1');
      await ui.tap('round-delete');
      await ui.tap('round-delete-confirm');
      await ui.waitGone('round-save');
      eq((await rounds(staff)).length, 0, 'rounds left');
      await ui.waitFor('no-rounds');
    });
    await step('a duplicate is offered, and merging moves the application into the one picked', async () => {
      await ui.waitFor('merge-duplicate');
      await ui.tap('merge-duplicate');
      await ui.tap(`target-${principal}`);
      await ui.shot('merge');
      await ui.tap('merge-save');
      await ui.waitGone('merge-save');
      eq((await api(`/applications/${staff}`)).status, 404, 'merged-away application');
      await ui.waitText('detail-title', 'Acme Robotics');
      await ui.waitText('detail-role', 'Principal Engineer');
    });
    await step('Delete asks first; Keep It leaves it, Delete Forever removes it', async () => {
      await back();
      await ui.tap(`app-${initech}`);
      await ui.waitText('detail-title', 'Initech');
      await ui.tap('delete');
      await ui.tap('remove-cancel');
      eq((await api(`/applications/${initech}`)).status, 200, 'still there');
      await ui.tap('delete');
      await ui.tap('remove-confirm');
      await ui.waitGone('detail-title');
      eq((await api(`/applications/${initech}`)).status, 404, 'deleted');
      assert(!(await ui.has(`app-${initech}`)), 'row gone from the list');
    });
    await step('emails the server matched to an application are listed on it', async () => {
      // Matching needs the Jev classifier, so link the imported mail in the database the way it would be.
      const { execFileSync } = require('node:child_process');
      const hooli = id('Hooli/Engineering Manager');
      await api('/mailbox/import', { method: 'POST', body: { messages: [{ messageId: '<driver-1@example>', inReplyTo: null, references: [], fromAddress: 'jobs@hooli.com', fromName: 'Hooli Recruiting', subject: 'Interview invitation: Engineering Manager', date: '2026-12-05T10:00:00.000Z', text: 'We would like to schedule an interview.' }] } });
      execFileSync('bun', ['-e', `import {Database} from "bun:sqlite"; new Database(process.env.DB).run("update emails set application_id=?, intent='interview_invite' where subject like 'Interview invitation: Engineering Manager'", ["${hooli}"])`], { env: { ...process.env, DB: process.env.DB || '/tmp/exact-parity.db' } });
      const mail = (await api(`/applications/${hooli}`)).body.emails;
      assert(mail.length > 0, 'the server lists the email');
      await ui.tap(`app-${hooli}`);
      await ui.waitFor(`email-${mail[0].id}`);
      assert(/Hooli Recruiting · Interview invite/.test(await ui.text(`email-${mail[0].id}`)), 'sender and intent');
      await ui.shot('emails');
      await back();
    });
    await step('an agent token can edit but sees no Delete or Merge', async () => {
      const agent = (await api('/tokens', { method: 'POST', body: { name: 'driver agent', access: 'agent' } })).body.token;
      await ui.tap('open-connect');
      await ui.type('token', agent);
      await ui.tap('connect-save');
      await ui.waitGone('connect-save');
      await ui.tap(`app-${id('Hooli/Engineering Manager')}`);
      await ui.waitText('actions-note', 'Deleting and merging need a Device token.');
      assert(!(await ui.has('delete')) && !(await ui.has('merge')), 'no destructive buttons');
      await ui.tap('status-withdrawn');
      await sleep(500);
      eq((await api(`/applications/${id('Hooli/Engineering Manager')}`)).body.status, 'withdrawn', 'agent status change');
      await back();
      await ui.tap('open-connect');
      await ui.type('token', ctx.TOKEN);
      await ui.tap('connect-save');
      await ui.waitGone('connect-save');
    });
  },

  async add(ctx) {
    const { ui, api, step, assert, eq, sleep } = ctx;
    const back = () => ui.page.getByText('Back', { exact: true }).first().click().then(() => sleep(300));
    const find = async (company) => (await api('/applications')).body.filter((a) => a.company === company);
    await step('New Application starts disabled, says why, and defaults the day to today', async () => {
      await ui.tap('add-application');
      await ui.waitFor('add-company');
      assert(await ui.page.locator(ui.t('add-save')).isDisabled(), 'save disabled');
      await ui.waitText('add-hint', 'Enter the company to save.');
      await ui.type('add-company', 'Stark Industries');
      await ui.waitText('add-hint', 'Enter the role to save.');
      const today = new Intl.DateTimeFormat('en-CA').format(new Date());
      eq(await ui.page.locator(ui.t('add-day')).inputValue(), today, 'default day');
      await ui.shot('add');
    });
    await step('saving creates it on the server and opens it', async () => {
      await ui.type('add-role', 'Applied Researcher');
      await ui.choose('add-status', 'interviewing');
      await ui.type('add-location', 'New York');
      await ui.type('add-url', 'https://stark.example/careers/7');
      await ui.type('add-domain', 'Stark.com');
      await ui.type('add-notes', 'Met at a meetup');
      await ui.type('add-day', '2026-12-08');
      await ui.tap('add-save');
      await ui.waitText('detail-title', 'Stark Industries');
      const [a] = await find('Stark Industries');
      eq([a.role, a.status, a.location, a.jobUrl, a.companyDomain, a.notes, a.appliedAt.slice(0, 10), a.source],
        ['Applied Researcher', 'interviewing', 'New York', 'https://stark.example/careers/7', 'stark.com', 'Met at a meetup', '2026-12-08', 'manual'], 'server fields');
      await ui.waitText('detail-role', 'Applied Researcher');
      await back();
      await ui.waitFor(`app-${a.id}`);
    });
    await step('only the required fields: the optional ones are stored as null', async () => {
      await ui.tap('add-application');
      await ui.type('add-company', 'Cyberdyne');
      await ui.type('add-role', 'Test Engineer');
      await ui.tap('add-save');
      await ui.waitText('detail-title', 'Cyberdyne');
      const [a] = await find('Cyberdyne');
      eq([a.status, a.location, a.jobUrl, a.companyDomain, a.notes], ['applied', null, null, null, null], 'optional fields');
      await back();
    });
    await step('cancel leaves nothing behind', async () => {
      const before = (await api('/applications')).body.length;
      await ui.tap('add-application');
      await ui.type('add-company', 'Never Saved');
      await ui.tap('add-cancel');
      await ui.waitGone('add-company');
      await sleep(300);
      eq((await api('/applications')).body.length, before, 'application count');
    });
  },
};
