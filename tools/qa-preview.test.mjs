import { strict as assert } from 'node:assert';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { createServer as createHttpServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { checkQaPreviewBuild, startQaPreview, stopQaPreview } from './qa-preview.mjs';

const probe = createServer();
await new Promise((resolve, reject) => { probe.once('error', reject); probe.listen(0, '127.0.0.1', resolve); });
const port = probe.address().port;
await new Promise((resolve) => probe.close(resolve));
const url = `http://127.0.0.1:${port}`;
const preview = startQaPreview(process.cwd(), port);
try {
  let ready = false;
  for (let i = 0; i < 80 && !ready; i++) {
    if (preview.exitCode !== null || preview.signalCode !== null) throw new Error('Preview stopped before it became ready');
    try { ready = (await fetch(url, { signal: AbortSignal.timeout(500) })).ok; } catch { /* wait for Vite */ }
    if (!ready) await delay(50);
  }
  assert.ok(ready, 'Preview must serve the built game');
  assert.equal((await checkQaPreviewBuild(process.cwd(), url)).ok, true, 'Preview must match dist index and service worker');
  await stopQaPreview(preview);
  assert.ok(preview.exitCode !== null || preview.signalCode !== null, 'Preview process must exit');
  await assert.rejects(fetch(url, { signal: AbortSignal.timeout(1000) }), 'Preview port must be closed');
} finally {
  await stopQaPreview(preview);
}

// An already-running server can return HTTP 200 for an older build. Neither a
// stale HTML shell nor a stale service worker is a valid browser-test target.
const index = await readFile('dist/index.html'), worker = await readFile('dist/sw.js');
let mismatch = 'index';
const fake = createHttpServer((req, res) => {
  if (req.url === '/') return res.end(mismatch === 'index' ? 'stale html' : index);
  if (req.url === '/sw.js') return res.end(mismatch === 'worker' ? 'stale worker' : worker);
  res.writeHead(404); res.end();
});
await new Promise((resolve, reject) => { fake.once('error', reject); fake.listen(0, '127.0.0.1', resolve); });
const fakeUrl = `http://127.0.0.1:${fake.address().port}`;
try {
  let checked = await checkQaPreviewBuild(process.cwd(), fakeUrl);
  assert.equal(checked.ok, false); assert.equal(checked.reachable, true); assert.match(checked.reason, /index\.html/);
  mismatch = 'worker'; checked = await checkQaPreviewBuild(process.cwd(), fakeUrl);
  assert.equal(checked.ok, false); assert.equal(checked.reachable, true); assert.match(checked.reason, /sw\.js/);
  mismatch = ''; checked = await checkQaPreviewBuild(process.cwd(), fakeUrl);
  assert.equal(checked.ok, true);
} finally { await new Promise((resolve) => fake.close(resolve)); }
assert.equal((await checkQaPreviewBuild(process.cwd(), fakeUrl)).reachable, false, 'Unreachable preview is distinguished from stale build');

// An uncooperative child must not leave the QA runner or its server hanging.
const stubborn = spawn(process.execPath, ['-e', "process.on('SIGTERM', () => {}); console.log('ready'); setInterval(() => {}, 1000)"], { stdio: ['ignore', 'pipe', 'ignore'] });
try {
  await once(stubborn.stdout, 'data');
  await stopQaPreview(stubborn, 100);
  assert.equal(stubborn.signalCode, 'SIGKILL');
} finally {
  await stopQaPreview(stubborn);
}
console.log('✅ QA preview matches dist index and service worker, rejects stale content, releases its port and force-stops stubborn children');
