// Built PWA + real Service Worker/IndexedDB, with no injected engine actions.
// A test-only fixture moves the isolated career's next league match to today.
import { chromium } from 'playwright';
import { createServer as createNetServer } from 'node:net';
import { preview } from 'vite';

const probe = createNetServer();
await new Promise((resolve, reject) => { probe.once('error', reject); probe.listen(0, '127.0.0.1', resolve); });
const port = probe.address().port;
await new Promise((resolve) => probe.close(resolve));
let server, browser, context, passed = 0, failed = 0;
const errors = [];
const check = (name, ok, detail = '') => { ok ? passed++ : failed++; console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ` | ${detail}` : ''}`); };
try {
  server = await preview({ preview: { host: '127.0.0.1', port, strictPort: true }, logLevel: 'silent' });
  browser = await chromium.launch({ ...(process.env.HM26_CHROMIUM ? { executablePath: process.env.HM26_CHROMIUM } : {}), args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'tr', reducedMotion: 'no-preference' });
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('dialog', (dialog) => dialog.accept());
  const readSave = () => page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => { const r = indexedDB.open('manager26', 1); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
    const entry = await new Promise((resolve, reject) => { const r = db.transaction('saves').objectStore('saves').get(1); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
    db.close(); return entry ?? null;
  });
  const waitSave = async (predicate) => {
    const end = Date.now() + 20000;
    while (Date.now() < end) { const saved = await readSave(); if (predicate(saved)) return saved; await page.waitForTimeout(50); }
    throw new Error('Onaylanmış üretim IndexedDB kaydı zamanında oluşmadı');
  };
  await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'networkidle' });
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.getByRole('button', { name: /Başla|Kayıt Yuvaları/ }).first().click();
  await page.getByText('Yeni Kariyer — Yuva 1').first().click();
  await page.locator('input').first().fill('Pas Deneyi');
  await page.getByText('Eski Futbolcu').first().click();
  for (let i = 0; i < 6 && !(await page.getByText('Denizli Yeşilova').count()); i++) await page.getByRole('button', { name: 'Devam', exact: true }).first().click();
  await page.getByText('Denizli Yeşilova').first().click();
  await page.getByRole('button', { name: /Kulüp Brifingine Git/ }).click();
  await page.getByRole('button', { name: /Kariyeri Başlat/ }).click();
  const notice = page.getByRole('button', { name: 'Anladım' });
  if (await notice.count()) await notice.first().click();
  await waitSave((saved) => !!saved?.blob?.career);
  await page.reload();
  await page.getByRole('button', { name: /Devam Et —/ }).waitFor();
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => { const r = indexedDB.open('manager26', 1); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
    await new Promise((resolve, reject) => {
      const tx = db.transaction('saves', 'readwrite'), store = tx.objectStore('saves'), request = store.get(1);
      request.onsuccess = () => {
        const entry = request.result, blob = entry.blob;
        const fixture = blob.fixtures.find((item) => item.comp === 'lig' && (item.homeId === blob.career.clubId || item.awayId === blob.career.clubId));
        fixture.day = blob.career.day; fixture.played = false; store.put(entry);
      };
      tx.oncomplete = resolve; tx.onerror = () => reject(tx.error);
    });
    db.close();
  });
  await page.getByRole('button', { name: /Devam Et —/ }).click();
  await page.getByRole('button', { name: /Maç Merkezine Git/ }).first().click();
  await page.getByRole('button', { name: /Maça Başla/ }).first().click();
  await page.getByRole('timer').waitFor();
  const pause = page.getByRole('button', { name: 'Maçı duraklat', exact: true });
  if (await pause.count()) await pause.click();
  await page.locator('[data-testid="live-phaser"] canvas').waitFor({ timeout: 30000 });
  await page.getByRole('button', { name: '4 kat hız' }).click();
  const before = await waitSave((saved) => saved?.blob?.liveMatchCheckpoint?.view?.paused && saved.blob.liveMatchCheckpoint.view.speed === 'x4');
  check('Üretim sürümünde normal hareket ve gerçek v8 maç kaydı açıktır', before.blob.career.settings.reduceMotion === false
    && before.blob.liveMatchCheckpoint.input.ruleset === 'match-flow-v8'
    && await page.getByTestId('live-phaser').getAttribute('data-reduced-motion') === 'false');
  await context.setOffline(true);
  await page.evaluate((initialStep) => {
    window.__offlinePossession = null;
    const observer = new MutationObserver(() => {
      const live = document.querySelector('[data-testid="matchday-live"]');
      const pitch = document.querySelector('[data-testid="live-phaser"]');
      const button = document.querySelector('button[aria-label="Maçı duraklat"]');
      const step = Number(live?.getAttribute('data-engine-step'));
      const actions = Number(pitch?.getAttribute('data-presented-possession-actions'));
      const sequence = Number(pitch?.getAttribute('data-presented-sequence'));
      if (step <= initialStep || actions < 1 || !sequence || !button) return;
      window.__offlinePossession = { step, actions, sequence, kind: pitch.getAttribute('data-presented-kind') };
      observer.disconnect(); button.click();
    });
    observer.observe(document.body, { subtree: true, attributes: true, childList: true });
  }, before.blob.liveMatchCheckpoint.step);
  await page.getByRole('button', { name: 'Maça devam et', exact: true }).click();
  await page.waitForFunction(() => !!window.__offlinePossession, null, { timeout: 35000 });
  await page.getByRole('button', { name: 'Maça devam et', exact: true }).waitFor();
  const observed = await page.evaluate(() => window.__offlinePossession);
  const saved = await waitSave((entry) => entry?.blob?.liveMatchCheckpoint?.view?.paused && entry.blob.liveMatchCheckpoint.step === observed.step);
  check('Ağ kapalıyken üretim Phaser sahası gerçek maçın pas/taşıma zincirini alır ve duraklar',
    await page.evaluate(() => !navigator.onLine && !!navigator.serviceWorker.controller) && observed.actions > 0 && observed.sequence > 0
    && await page.getByTestId('live-phaser').getAttribute('data-paused') === 'true'
    && (await page.locator('[data-testid="live-phaser"] canvas').getAttribute('aria-label')).includes('temsili'),
    `adım=${observed.step}, eylem=${observed.actions}, tür=${observed.kind}`);
  check('Çevrimdışı gerçek adım mevcut IndexedDB şemasında saklanır', saved.blob.version === 5
    && saved.blob.liveMatchCheckpoint.stateHash && !Object.prototype.hasOwnProperty.call(saved.blob.liveMatchCheckpoint.view, 'possession'));
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: /Devam Et —/ }).first().click();
  await page.getByRole('button', { name: 'Maça Devam Et', exact: true }).click();
  await page.locator('[data-testid="live-phaser"] canvas').waitFor({ timeout: 30000 });
  const restored = await waitSave((entry) => entry?.blob?.liveMatchCheckpoint?.view?.paused && entry.blob.liveMatchCheckpoint.step === observed.step);
  check('Çevrimdışı yenileme aynı hash ve duraklamayı korur; eski pas zinciri tekrarlanmaz',
    restored.blob.liveMatchCheckpoint.stateHash === saved.blob.liveMatchCheckpoint.stateHash
    && JSON.stringify(restored.blob.liveMatchCheckpoint.view.events) === JSON.stringify(saved.blob.liveMatchCheckpoint.view.events)
    && !(await page.getByTestId('live-phaser').getAttribute('data-presented-possession-actions'))
    && await page.evaluate(() => !navigator.onLine && !!navigator.serviceWorker.controller));
  check('Üretim/çevrimdışı pas kontrolünde yakalanmamış tarayıcı hatası yok', errors.length === 0, errors.join(' | '));
} catch (error) { failed++; console.error('❌ Üretim pas testi tamamlanamadı:', error); }
finally {
  await context?.close(); await browser?.close();
  if (server) await new Promise((resolve, reject) => server.httpServer.close((error) => error ? reject(error) : resolve()));
}
console.log(`\nPOSSESSION-PRODUCTION-BROWSER: ${passed}/${passed + failed}`);
if (failed) process.exitCode = 1;
