// Runs app.test.contract against a fresh feed peer (tools/feed-peer.mjs on port 4799).
//   CHROME=/path/to/chrome bun tools/feed-test.mjs [host]     (host defaults to web)
const peer = Bun.spawn([process.execPath, 'tools/feed-peer.mjs', '4799'], { cwd: import.meta.dir + '/..', stdout: 'ignore' });
await Bun.sleep(500);
const test = Bun.spawn([process.execPath, 'exact.mjs', 'test', process.argv[2] ?? 'web'], { cwd: import.meta.dir + '/..', stdout: 'inherit', stderr: 'inherit', env: { ...process.env, EXACT_FEEDBACK: '0' } });
const code = await test.exited;
peer.kill();
process.exit(code);
