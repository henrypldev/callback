// One function per layer of the app. Each gets the driver context from drive.cjs.

const app = (company, role, status, appliedAt, extra = {}) => ({
  company,
  role,
  status,
  location: null,
  jobUrl: null,
  companyDomain: null,
  notes: null,
  salary: null,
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
      await ui.tap('tab-applications');
      await ui.waitFor('search');
      const server = (await api('/applications')).body;
      for (const a of server) await ui.waitFor(`app-${a.id}`);
      eq(await ui.page.locator('[data-testid^="app-"]').count(), server.length, 'rows');
      await ui.shot('home');
    });
    await step('the greeting and summary say what is going on', async () => {
      await ui.tap('tab-home');
      assert(/^Good (morning|afternoon|evening)$/.test(await ui.text('greeting')), 'greeting');
      await ui.waitText('summary', 'One thing coming up, 3 applications in progress.');
    });
    await step('Coming up lists the scheduled round', async () => {
      const [round] = (await api(`/applications/${ctx.ids['Globex/Senior Designer']}`)).body.interviews.filter((r) => r.outcome === 'scheduled');
      await ui.waitFor(`soon-${round.id}`);
    });
    await step('the pipeline segments narrow the list and keep their counts', async () => {
      await ui.tap('tab-applications');
      await ui.tap('segment-applied');
      eq(await ui.count('[data-testid^="app-"]'), 2, 'applied rows');
      await ui.tap('segment-closed');
      eq(await ui.count('[data-testid^="app-"]'), 1, 'closed rows');
      await ui.tap('segment-all');
      eq(await ui.count('[data-testid^="app-"]'), 5, 'all rows');
    });
    await step('search matches company and role', async () => {
      await ui.type('search', 'acme');
      eq(await ui.count('[data-testid^="app-"]'), 2, 'acme rows');
      await ui.type('search', 'designer');
      eq(await ui.count('[data-testid^="app-"]'), 1, 'designer rows');
      await ui.type('search', 'zzz');
      await ui.waitFor('none');
      await ui.type('search', '');
    });
    await step('a status change made elsewhere shows up live', async () => {
      const id = ctx.ids['Acme Robotics/Staff Engineer'];
      await api(`/applications/${id}/status`, { method: 'PUT', body: { status: 'offer' } });
      await ui.tap('tab-home');
      await ui.waitText('summary', 'One thing coming up, 2 applications in progress.');
      await ui.tap('tab-applications');
    });
  },

  async detail(ctx) {
    const { ui, api, step, assert, eq, sleep, connect } = ctx;
    const id = (name) => ctx.ids[name];
    const staff = id('Acme Robotics/Staff Engineer');
    const principal = id('Acme Robotics/Principal Engineer');
    const initech = id('Initech/Product Manager');
    const rounds = async (appId) => (await api(`/applications/${appId}`)).body.interviews;
    const back = () => ui.back();
    const count = (prefix) => ui.page.locator(`[data-testid^="${prefix}"]`).count();

    await step('a row opens its application with the facts the server holds', async () => {
      await ui.tap(`app-${staff}`);
      await ui.waitText('detail-title', 'Acme Robotics');
      const server = (await api(`/applications/${staff}`)).body;
      eq(await ui.text('detail-role'), server.role, 'role');
      eq(await ui.text('detail-where'), 'Acme Robotics · Remote', 'company and location');
      eq(await ui.text('detail-domain'), 'acme.com', 'domain');
      eq(await ui.text('detail-notes'), 'Referral from Sam', 'notes');
      eq(await ui.text('detail-applied'), 'Dec 1, 2026', 'applied day');
      eq(await ui.text('detail-source'), 'By you', 'source');
      await ui.shot('detail');
    });
    await step('a status tap changes the status on the server and shows in History', async () => {
      await ui.tap('change-status');
      await ui.tap('status-interviewing');
      await ui.waitGone('status-cancel');
      eq((await api(`/applications/${staff}`)).body.status, 'interviewing', 'server status');
      const [latest] = (await api(`/applications/${staff}`)).body.activity;
      await ui.waitText(`history-${latest.id}`, /Moved Acme Robotics to Talking/);
      await ui.tap('change-status');
      await ui.tap('status-rejected');
      await sleep(600);
      eq((await api(`/applications/${staff}`)).body.status, 'rejected', 'server status');
    });
    await step('Edit fills the sheet from the application; Save is disabled until it is valid', async () => {
      await ui.tap('edit');
      await ui.waitFor('edit-company');
      eq(await ui.visible('edit-company').inputValue(), 'Acme Robotics', 'company prefilled');
      eq(await ui.visible('edit-day').inputValue(), '2026-12-01', 'day prefilled');
      await ui.type('edit-company', '');
      assert(await ui.visible('edit-save').isDisabled(), 'save disabled with no company');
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
      eq(await ui.visible('round-when').inputValue(), when, 'when prefilled');
      eq(await ui.visible('round-kind').inputValue(), 'onsite', 'kind prefilled');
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
      execFileSync('bun', ['-e', `import {Database} from "bun:sqlite"; (()=>{const d=new Database(process.env.DB); d.exec("pragma busy_timeout=5000"); return d})().run("update emails set application_id=?, intent='interview_invite' where subject like 'Interview invitation: Engineering Manager'", ["${hooli}"])`], { env: { ...process.env, DB: process.env.DB || '/tmp/exact-parity.db' } });
      const mail = (await api(`/applications/${hooli}`)).body.emails;
      assert(mail.length > 0, 'the server lists the email');
      await ui.tap(`app-${hooli}`);
      await ui.tap('open-emails');
      await ui.waitFor(`email-${mail[0].id}`);
      assert(/Hooli Recruiting · Interview invite/.test(await ui.text(`email-${mail[0].id}`)), 'sender and intent');
      await ui.shot('emails');
      await back();
      await back();
    });
    await step('an agent token can edit but sees no Delete or Merge', async () => {
      const agent = (await api('/tokens', { method: 'POST', body: { name: 'driver agent', access: 'agent', client: 'claude' } })).body.token;
      await ui.tap('tab-home');
      await connect(ui, agent);
      await ui.tap('tab-applications');
      await ui.tap(`app-${id('Hooli/Engineering Manager')}`);
      await ui.waitText('actions-note', 'Deleting and merging need a Device token.');
      assert(!(await ui.has('delete')) && !(await ui.has('merge')), 'no destructive buttons');
      await ui.tap('change-status');
      await ui.tap('status-withdrawn');
      await sleep(500);
      eq((await api(`/applications/${id('Hooli/Engineering Manager')}`)).body.status, 'withdrawn', 'agent status change');
      await back();
      await ui.tap('tab-home');
      await connect(ui, ctx.TOKEN);
      await ui.tap('tab-applications');
    });
  },

  async add(ctx) {
    const { ui, api, step, assert, eq, sleep } = ctx;
    const back = () => ui.back();
    const find = async (company) => (await api('/applications')).body.filter((a) => a.company === company);
    await step('New Application starts disabled, says why, and defaults the day to today', async () => {
      await ui.tap('add-application');
      await ui.waitFor('add-company');
      assert(await ui.visible('add-save').isDisabled(), 'save disabled');
      await ui.waitText('add-hint', 'Enter the company to save.');
      await ui.type('add-company', 'Stark Industries');
      await ui.waitText('add-hint', 'Enter the role to save.');
      const today = new Intl.DateTimeFormat('en-CA').format(new Date());
      eq(await ui.visible('add-day').inputValue(), today, 'default day');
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

  async settings(ctx) {
    const { ui, api, step, assert, eq, sleep, connect } = ctx;
    const viewer = async () => (await api('/viewer')).body;
    const day = (n) => {
      const d = new Date();
      d.setDate(d.getDate() - n);
      return new Intl.DateTimeFormat('en-CA').format(d);
    };
    const localMidnight = (iso) => new Date(`${iso}T00:00:00`).toISOString();

    await step('Home offers onboarding until a start date is chosen', async () => {
      await ui.tap('tab-home');
      eq((await viewer()).user.onboardedAt, null, 'server starts not onboarded');
      await ui.waitFor('onboarding-text');
      assert(/Pick when your job search started/.test(await ui.text('onboarding-text')), 'mailbox text');
      await ui.shot('onboarding');
    });
    await step('Choosing "Last month" starts the mailbox sync from that day', async () => {
      await ui.tap('onboarding-start');
      await ui.tap('start-1');
      eq(await ui.visible('start-day').inputValue(), day(30), 'quick pick day');
      await ui.tap('start-save');
      await ui.waitGone('start-save');
      const v = await viewer();
      eq(v.mailbox.startDate, localMidnight(day(30)), 'server start date');
      assert(v.user.onboardedAt !== null, 'server marks the user onboarded');
      await ui.waitGone('onboarding-text');
    });
    await step('Home shows the inbox being read while the sync is behind', async () => {
      await ui.waitFor('syncing');
      await ui.shot('home-syncing');
    });
    await step('Settings shows the mailbox the server reports', async () => {
      await ui.tap('open-settings');
      await ui.waitText('mailbox-user', 'me@example.com');
      const v = (await viewer()).mailbox;
      eq(await ui.text('mailbox-where'), `${v.host} · ${v.folder} · since ${new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(`${day(30)}T12:00:00`))}`, 'where');
      eq(await ui.text('classifier'), 'Keyword heuristic', 'classifier');
      eq(await ui.text('server-address'), ctx.SERVER, 'server');
      await ui.shot('settings');
    });
    await step('Check for New Email runs a sync step and reports it', async () => {
      await ui.tap('mailbox-sync');
      await ui.waitText('mailbox-message', /^Check failed: .*ECONNREFUSED/);
      const v = (await viewer()).mailbox;
      assert(v.lastSyncedAt !== null && /ECONNREFUSED/.test(v.lastError), 'server recorded the attempt');
      await ui.waitText('mailbox-error', /^Last error: .*ECONNREFUSED/);
    });
    await step('Change Start Date moves the server\'s start date', async () => {
      await ui.tap('mailbox-start');
      await ui.type('start-day', day(60));
      await ui.tap('start-save');
      await ui.waitGone('start-save');
      eq((await viewer()).mailbox.startDate, localMidnight(day(60)), 'server start date');
    });
    await step('Rescan From Scratch asks first, then rescans and keeps hand-added applications', async () => {
      const before = (await api('/applications')).body.length;
      await ui.tap('mailbox-rescan');
      await ui.tap('rescan-cancel');
      assert(!(await ui.has('mailbox-message')) || !/Rescanning/.test(await ui.text('mailbox-message')), 'cancel does nothing');
      await ui.tap('mailbox-rescan');
      await ui.tap('rescan-confirm');
      await ui.waitText('mailbox-message', /^(Rescanning from the start date|A check is running right now)/);
      eq((await api('/applications')).body.length, before, 'hand-added applications stay');
    });
    await step('a new agent token is listed once, works on the server, and is not shown again', async () => {
      await ui.tap('settings-tokens');
      await ui.type('token-name', 'Claude on my laptop');
      await ui.tap('token-create');
      await ui.waitFor('token-value');
      const secret = await ui.text('token-value');
      assert(/^cbk_/.test(secret), 'a cbk_ secret is shown');
      const mine = (await api('/tokens')).body.find((t) => t.name === 'Claude on my laptop');
      eq([mine.access, mine.client, mine.hint], ['agent', 'claude', secret.slice(-4)], 'server token');
      eq((await api('/viewer', { token: secret })).status, 200, 'the secret authenticates');
      eq((await api('/tokens', { token: secret })).status, 403, 'an agent token cannot list tokens');
      await ui.shot('tokens');
      await ui.tap('token-done');
      assert(!(await ui.has('token-value')), 'secret hidden after Done');
      ctx.agentTokenId = mine.id;
    });
    await step('a Device token can be made too, and the current device cannot revoke itself', async () => {
      await ui.type('token-name', 'Spare phone');
      await ui.choose('token-access', 'full');
      await ui.tap('token-create');
      await ui.waitFor('token-value');
      const secret = await ui.text('token-value');
      eq((await api('/tokens', { token: secret })).status, 200, 'a device token can list tokens');
      await ui.tap('token-done');
      const rows = (await api('/tokens')).body;
      const current = rows.find((t) => t.hint === ctx.TOKEN.slice(-4));
      assert(!(await ui.has(`revoke-${current.id}`)), 'no revoke on this device');
      ctx.spare = { id: rows.find((t) => t.name === 'Spare phone').id, secret };
    });
    await step('Revoke asks first, and the server stops accepting the token', async () => {
      await ui.tap(`revoke-${ctx.agentTokenId}`);
      await ui.tap('revoke-cancel');
      eq((await api('/tokens')).body.some((t) => t.id === ctx.agentTokenId), true, 'still there after Keep It');
      await ui.tap(`revoke-${ctx.agentTokenId}`);
      await ui.tap('revoke-confirm');
      await ui.waitGone(`revoke-${ctx.agentTokenId}`);
      eq((await api('/tokens')).body.some((t) => t.id === ctx.agentTokenId), false, 'gone from the server');
      await ui.tap(`revoke-${ctx.spare.id}`);
      await ui.tap('revoke-confirm');
      await ui.waitGone(`revoke-${ctx.spare.id}`);
      eq((await api('/viewer', { token: ctx.spare.secret })).status, 401, 'the revoked token is refused');
    });
    await step('with an agent token, Settings explains what it can not do', async () => {
      const agent = (await api('/tokens', { method: 'POST', body: { name: 'settings agent', access: 'agent', client: 'claude' } })).body.token;
      await ui.tap('tab-home');
      await ui.tap('open-connect');
      await ui.type('token', agent);
      await ui.tap('connect-save');
      await ui.waitGone('connect-save');
      await ui.waitFor('mailbox-needs-device');
      assert(!(await ui.has('mailbox-sync')), 'no mailbox actions for an agent token');
      assert(await ui.visible('settings-tokens').evaluate((e) => e.hasAttribute('disabled')), 'the tokens button is disabled');
      assert(/agent token: it can read and edit/.test(await ui.body()), 'the agent note is shown');
      await ui.shot('settings-agent');
      await ui.tap('open-connect');
      await ui.type('token', ctx.TOKEN);
      await ui.tap('connect-save');
      await ui.waitGone('connect-save');
      await ui.waitFor('mailbox-user');
    });
    await step('Disconnect forgets the token, and the list offers to connect again', async () => {
      await ui.tap('disconnect');
      await ui.waitFor('connect-first');
      assert(!(await ui.has('search')), 'no list without a connection');
      await connect(ui);
      await ui.waitFor('greeting');
    });
  },

  async import(ctx) {
    const { ui, api, step, assert, eq } = ctx;
    const path = require('node:path');
    const { execFileSync } = require('node:child_process');
    const stored = () =>
      JSON.parse(
        execFileSync('bun', ['-e', `import {Database} from "bun:sqlite"; console.log(JSON.stringify(new Database(process.env.DB, {readonly: true}).query("select provider_message_id as id, from_address as f, subject from emails where provider_message_id like 'fx-%' order by provider_message_id").all()))`], {
          env: { ...process.env, DB: process.env.DB || '/tmp/exact-parity.db' },
        }).toString(),
      );
    await step('Import needs a file before it can run', async () => {
      await ui.tap('tab-home');
      await ui.tap('open-settings');
      await ui.tap('open-import');
      await ui.waitFor('mbox');
      assert(await ui.visible('import-run').evaluate((e) => e.hasAttribute('disabled') || e.getAttribute('aria-disabled') === 'true'), 'run disabled');
      await ui.waitText('import-file', 'Choose the file from your Takeout download first.');
    });
    await step('a picked .mbox is read on the device and only job emails reach the server', async () => {
      await ui.visible('mbox').setInputFiles(path.join(__dirname, 'fixtures', 'takeout.mbox'));
      await ui.waitText('import-file', 'takeout.mbox');
      await ui.shot('import');
      await ui.tap('import-run');
      await ui.waitText('import-done', 'Done. Checked 7 emails, found 3 job emails, 1 matched to applications.', 20000);
      const rows = stored();
      eq(rows.map((r) => r.id), ['fx-1@example', 'fx-2@example', 'fx-6@example'], 'emails the server stored');
      eq(rows.map((r) => r.f), ['no-reply@greenhouse.io', 'recruiter@globex.com', 'careers@wayne.example'], 'senders');
      await ui.shot('import-done');
    });
    await step('importing the same file again stores nothing twice', async () => {
      await ui.tap('import-run');
      await ui.waitText('import-done', /^Done\. Checked 7 emails/, 20000);
      eq(stored().length, 3, 'stored emails');
    });
    await step('an agent token cannot import', async () => {
      await ui.back();
      const agent = (await api('/tokens', { method: 'POST', body: { name: 'import agent', access: 'agent', client: 'claude' } })).body.token;
      await ui.tap('open-connect');
      await ui.type('token', agent);
      await ui.tap('connect-save');
      await ui.waitGone('connect-save');
      assert(await ui.visible('open-import').evaluate((e) => e.hasAttribute('disabled')), 'import button disabled');
      await ui.tap('open-connect');
      await ui.type('token', ctx.TOKEN);
      await ui.tap('connect-save');
      await ui.waitGone('connect-save');
    });
  },
};
