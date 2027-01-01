// K1 regression: a restored decision keeps play paused after it is dismissed; play resumes only on the user's action.
// Real React UI, IndexedDB and replayable engine sessions. Chromium iPhone emulation is not iOS Safari.
import { chromium, devices } from 'playwright';
import { createServer as createNetServer } from 'node:net';
import { createServer as createViteServer } from 'vite';
import { mkdirSync } from 'node:fs';

const probe = createNetServer();
await new Promise((resolve, reject) => { probe.once('error', reject); probe.listen(0, '127.0.0.1', resolve); });
const port = probe.address().port;
await new Promise((resolve) => probe.close(resolve));
const server = await createViteServer({ server: { host: '127.0.0.1', port, strictPort: true }, logLevel: 'silent' });
await server.listen();
const base = `http://127.0.0.1:${port}`;
const browser = await chromium.launch({ ...(process.env.HM26_CHROMIUM ? { executablePath: process.env.HM26_CHROMIUM } : {}), headless: true, args: ['--no-sandbox'] });
const { defaultBrowserType: _defaultBrowserType, ...iphone } = devices['iPhone 13'];
const shots = process.env.HM26_SCREENSHOTS;
if (shots) mkdirSync(shots, { recursive: true });
let passed = 0, failed = 0;
const check = (label, ok, detail = '') => { ok ? passed++ : failed++; console.log(`${ok ? '✅' : '❌'} ${label}${detail ? ` | ${detail}` : ''}`); };
const cp = (page) => page.evaluate(() => window.__liveStore.snapshot().liveMatchCheckpoint);
const subCommands = (checkpoint) => checkpoint.commands.filter((command) => command.type === 'SUB_REQUEST');
const safeAction = (locator, safe) => locator.evaluate((node, insets) => {
  const r = node.getBoundingClientRect();
  return { ok: r.height >= 43.5 && r.width >= 43.5 && r.top >= insets.top - 1 && r.bottom <= innerHeight - insets.bottom + 1 && r.left >= insets.left - 1 && r.right <= innerWidth - insets.right + 1, x: r.x, y: r.y, right: r.right, bottom: r.bottom, width: r.width, height: r.height, viewport: [innerWidth, innerHeight] };
}, safe);
async function acknowledged(page) {
  const deadline = Date.now() + 15000;
  let last;
  while (Date.now() < deadline) {
    const result = await page.evaluate(async () => {
      const before = window.__liveStore?.snapshot().liveMatchCheckpoint;
      const saved = await window.__liveStore?.read();
      const after = window.__liveStore?.snapshot().liveMatchCheckpoint;
      const status = document.querySelector('[data-testid="live-checkpoint-status"]')?.textContent ?? '';
      const stable = before && after && before.checksum === after.checksum && saved?.blob?.liveMatchCheckpoint?.checksum === after.checksum && status.includes('kaydedildi');
      return { checkpoint: stable ? after : null, detail: { before: before?.checksum, after: after?.checksum, stored: saved?.blob?.liveMatchCheckpoint?.checksum, status } };
    });
    if (result.checkpoint) return result.checkpoint;
    last = result.detail;
    await page.waitForTimeout(50);
  }
  throw new Error(`Canlı kayıt onaylanmadı: ${JSON.stringify(last)}`);
}
async function setup() {
  const context = await browser.newContext({ ...iphone, viewport: { width: 390, height: 844 }, locale: 'tr', reducedMotion: 'reduce' });
  await context.addInitScript(() => { Object.defineProperty(navigator, 'vibrate', { configurable: true, writable: true, value: undefined }); });
  const page = await context.newPage(); page.setDefaultTimeout(12000);
  const errors = []; page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(`${base}/tools/live-resume-fixture.html`);
  await page.waitForFunction(() => !!window.__liveStore);
  await page.evaluate(() => {
    document.documentElement.style.setProperty('--m26-safe-top', '47px');
    document.documentElement.style.setProperty('--m26-safe-bottom', '34px');
    document.documentElement.style.setProperty('--m26-safe-left', '6px');
    document.documentElement.style.setProperty('--m26-safe-right', '6px');
  });
  const notice = page.getByRole('button', { name: 'Anladım', exact: true });
  if (await notice.count()) await notice.tap();
  return { context, page, errors };
}
async function resume(page) {
  await page.getByRole('button', { name: 'Maça Devam Et', exact: true }).tap();
  await page.getByRole('timer').waitFor();
  return acknowledged(page);
}
try {
  const { context, page, errors } = await setup();
  try {
    // A decision is always saved paused by the live flow; restoring it must keep play paused.
    await page.evaluate(() => window.__liveStore.seedDecision('injury'));
    await resume(page);
    // Tur 151: no decision window. The restored injury is answered by the engine default (WAIT_INJURED), without a sheet.
    await page.waitForFunction(() => (window.__liveStore.snapshot().liveMatchCheckpoint?.commands ?? []).some((c) => c.type === 'WAIT_INJURED'), null, { timeout: 60000 }).catch(() => {});
    check('Geri yüklenen sakatlık kararı pencere açmadan tedavi komutu olarak işlenir', await page.getByRole('dialog', { name: /Sakatlık Kararı/ }).count() === 0
      && (await cp(page)).commands.some((c) => c.type === 'WAIT_INJURED') && (await cp(page)).view.paused === true);
    const stepAfterClose = (await cp(page)).step;
    await page.waitForTimeout(1500);
    const idle = await cp(page);
    check('Karar kapanınca oyun kendiliğinden devam etmez', idle.view.paused === true && idle.step === stepAfterClose, `paused=${idle.view.paused} step=${stepAfterClose}->${idle.step}`);
    check('Duraklı durumda devam düğmesi görünür', await page.getByRole('button', { name: 'Maça devam et', exact: true }).count() > 0);
    await page.getByRole('button', { name: 'Maça devam et', exact: true }).tap();
    await page.waitForFunction(() => window.__liveStore.snapshot().liveMatchCheckpoint?.view.paused === false, null, { timeout: 8000 });
    check('Açık devam komutu maçı başlatır', (await cp(page)).view.paused === false);
    check('Tarayıcı hatası yok', errors.length === 0, errors.join(' | '));
  } finally {
    await context.close();
  }
} finally {
  await browser.close();
  await server.close();
}
console.log(`\n${passed}/${passed + failed} duraklatma geri yükleme (K1) Chromium kontrolü geçti.`);
if (failed) process.exitCode = 1;
