// HM26 v9 Faz 3 — terminal presentation cues (defensive ring, block burst, foul marker) in a real Chromium Phaser scene.
// Uses the same fixture as e2e-possession-animation; only recorded terminal facts are drawn.
import { chromium } from 'playwright';
import { createServer as createNetServer } from 'node:net';
import { createServer as createViteServer } from 'vite';

const probe = createNetServer();
await new Promise((resolve, reject) => { probe.once('error', reject); probe.listen(0, '127.0.0.1', resolve); });
const port = probe.address().port;
await new Promise((resolve) => probe.close(resolve));
let server, browser, passed = 0, failed = 0;
const errors = [];
const check = (name, pass, detail = '') => { if (pass) passed++; else failed++; console.log(`${pass ? '✅' : '❌'} ${name}${detail ? ` | ${detail}` : ''}`); };
let sequence = 7000;
// Chain: home-2 → home-5 → home-10 ending in C-A (the terminal zone must be the final path zone).
const makeEvent = (terminal) => ({ kind: 'info', side: 'home', path: ['C-D', 'C-M', 'R-M', 'C-A'], sequence: ++sequence,
  possession: { side: 'home', path: ['C-D', 'C-M', 'R-M', 'C-A'], actions: [
    { fromId: 'home-2', toId: 'home-5', fromZone: 'C-D', toZone: 'C-M', intent: 'progressive' },
    { fromId: 'home-5', toId: 'home-5', fromZone: 'C-M', toZone: 'R-M', intent: 'progressive' },
    { fromId: 'home-5', toId: 'home-10', fromZone: 'R-M', toZone: 'C-A', intent: 'through' },
  ], ...(terminal ? { terminal } : {}) } });

try {
  server = await createViteServer({ server: { host: '127.0.0.1', port, strictPort: true }, logLevel: 'silent' });
  await server.listen();
  browser = await chromium.launch({ ...(process.env.HM26_CHROMIUM ? { executablePath: process.env.HM26_CHROMIUM } : {}), args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const page = await browser.newPage({ viewport: { width: 800, height: 620 }, locale: 'tr' });
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(`http://127.0.0.1:${port}/tools/pitch-motion-fixture.html`);
  await page.waitForFunction(() => window.__pitchReady, null, { timeout: 20000 });
  const prepare = async (reduced = false) => page.evaluate((r) => {
    const f = window.__pitchFixture;
    f.update({ paused: true, reduceMotion: true, stepMs: 640, runtime: { x: 50, y: 15, z: 0, owner: 'home', ownerId: 'home-10', activeIds: [] } });
    f.update({ paused: false, reduceMotion: r, stepMs: 640 });
  }, reduced);
  // Play one event and return the cue kinds that exist immediately after its resolution.
  const play = async (event) => {
    await page.evaluate((cue) => { window.__pitchFixture.event(cue); }, event);
    await page.waitForFunction((seq) => window.__pitchFixture.resolvedSequences().includes(seq), event.sequence, { timeout: 10000 });
    const snap = await page.evaluate(() => window.__pitchFixture.snapshot());
    return snap.cues.map((cue) => cue.kind).filter((kind) => ['defense-ring', 'block-burst', 'foul-mark'].includes(kind));
  };
  const sleep = (ms) => page.evaluate((t) => new Promise((resolve) => setTimeout(resolve, t)), ms);

  await prepare(false);
  const turnover = await play(makeEvent({ kind: 'press_turnover', zone: 'C-A', fromId: 'home-10', byId: 'away-4' }));
  check('Savunma halkası: basın kaybında kazanan rakip oyuncuda çizilir', turnover.includes('defense-ring'), turnover.join(','));
  await sleep(1200);

  const ownSide = await play(makeEvent({ kind: 'press_turnover', zone: 'C-A', fromId: 'home-10', byId: 'home-3' }));
  check('Savunma halkası yalnızca karşı takım oyuncusu için çizilir (kendi takımı halka almaz)', !ownSide.includes('defense-ring'), ownSide.join(',') || 'none');
  await sleep(1200);

  const foul = await play(makeEvent({ kind: 'foul', zone: 'C-A', fromId: 'home-10', byId: 'away-4' }));
  check('Faul terminali yalnızca son bölgede bir işaret çizer', foul.includes('foul-mark') && !foul.includes('defense-ring'), foul.join(','));
  await sleep(1200);

  const block = await play(makeEvent({ kind: 'shot', zone: 'C-A', shooterId: 'home-10', outcome: 'blocked', blockerId: 'away-6' }));
  check('Blok efekti: engellenen şutta engelleyen oyuncu halkalanır ve nokta patlaması çizilir', block.includes('block-burst') && block.includes('defense-ring'), block.join(','));
  await sleep(1200);

  const offTarget = await play(makeEvent({ kind: 'shot', zone: 'C-A', shooterId: 'home-10', outcome: 'off_target' }));
  check('Hedef dışı şutta blok efekti üretilmez', offTarget.length === 0, offTarget.join(',') || 'none');
  await sleep(1200);

  const invalid = makeEvent({ kind: 'press_turnover', zone: 'R-M', fromId: 'home-10', byId: 'away-4' });
  const invalidCues = await play(invalid);
  check('Geçersiz terminal yalnızca terminali düşürür: zincir yine oynar, halka çizilmez', !invalidCues.includes('defense-ring')
    && await page.evaluate((seq) => window.__pitchFixture.resolvedSequences().includes(seq), invalid.sequence));
  await sleep(1200);

  await prepare(true);
  const reduced = await play(makeEvent({ kind: 'press_turnover', zone: 'C-A', fromId: 'home-10', byId: 'away-4' }));
  check('Azaltılmış hareket: savunma halkası statik olarak çizilir', reduced.includes('defense-ring'), reduced.join(','));
  await sleep(900);
  const after = await page.evaluate(() => window.__pitchFixture.snapshot().cues.map((cue) => cue.kind));
  check('Halkalar bir süre sonra temizlenir (sahne birikmez)', !after.includes('defense-ring') && !after.includes('block-burst'), after.join(',') || 'none');
  check('Tarayıcıda yakalanmamış sahne hatası yok', errors.length === 0, errors.join(' | '));
} catch (error) { failed++; console.error('❌ Test tamamlanamadı:', error); }
finally { await browser?.close(); await server?.close(); }
console.log(`\nPOSSESSION-TERMINAL-BROWSER: ${passed}/${passed + failed}`);
if (failed) process.exitCode = 1;
