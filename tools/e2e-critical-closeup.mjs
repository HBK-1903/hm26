// Real-Chromium check of the critical-moment close-up in the actual Phaser scene.
// Recorded shot events are fired into the isolated fixture; only the camera zoom is
// measured. Reduced motion and the "Kritik anlarda yavaşlat" setting must turn it off.
import { chromium } from 'playwright';
import { createServer } from 'node:net';
import { createServer as createViteServer } from 'vite';

async function freePort() {
  const probe = createServer();
  await new Promise((resolve, reject) => { probe.once('error', reject); probe.listen(0, '127.0.0.1', resolve); });
  const port = probe.address().port;
  await new Promise((resolve) => probe.close(resolve));
  return port;
}
let server, browser, total = 0, failed = 0;
const errors = [];
const check = (name, condition, detail = '') => {
  total++; if (!condition) failed++;
  console.log(`${condition ? '✅' : '❌'} ${name}${detail ? ` | ${detail}` : ''}`);
};
// Samples the real camera zoom for ~1.2 s after a shot is fired and returns the peak ratio.
const peakRatio = (page, base) => page.evaluate(async (baseZoom) => {
  const fixture = window.__pitchFixture;
  let peak = 1;
  const until = performance.now() + 1200;
  await new Promise((resolve) => {
    const tick = () => {
      peak = Math.max(peak, fixture.cameraZoom() / baseZoom);
      if (performance.now() < until) requestAnimationFrame(tick); else resolve();
    };
    tick();
  });
  return peak;
}, base);

try {
  const port = await freePort();
  server = await createViteServer({ server: { host: '127.0.0.1', port, strictPort: true }, logLevel: 'silent' });
  await server.listen();
  const executablePath = process.env.HM26_CHROMIUM;
  browser = await chromium.launch(executablePath ? { executablePath, args: ['--no-sandbox', '--single-process', '--no-zygote', '--disable-dev-shm-usage'] } : {});
  const page = await browser.newPage({ viewport: { width: 390, height: 640 }, locale: 'tr' });
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(`http://127.0.0.1:${port}/tools/pitch-motion-fixture.html`);
  await page.waitForFunction(() => window.__pitchReady, null, { timeout: 15000 });
  await page.evaluate(() => window.__pitchFixture.update({ paused: false, stepMs: 260 }));
  await page.waitForFunction(() => !window.__pitchFixture.snapshot().paused, null, { timeout: 5000 });
  const base = await page.evaluate(() => window.__pitchFixture.cameraZoom());
  const shot = (sequence) => ({ kind: 'chance', actionType: 'shot', side: 'home', minute: 10, sequence, path: ['L-D', 'C-M', 'C-A'], actors: ['home-10'] });
  const fire = async (sequence) => {
    const sample = peakRatio(page, base);
    await page.evaluate((event) => window.__pitchFixture.event(event), shot(sequence));
    const peak = await sample;
    await page.waitForFunction((n) => window.__pitchFixture.resolvedSequences().includes(n), sequence, { timeout: 8000 });
    return peak;
  };

  await page.evaluate(() => window.__pitchFixture.update({ criticalFocus: true, reduceMotion: false }));
  const on = await fire(101);
  check('Kritik şut: kamera 1.15–1.20× yakınlaşır', on >= 1.15 && on <= 1.2, `peak=${on.toFixed(3)}`);
  // Restore is timed by Phaser's clock, which can run slowly in a headless browser: wait, do not sample once.
  await page.waitForFunction((b) => Math.abs(window.__pitchFixture.cameraZoom() - b) < 1e-3, base, { timeout: 8000 }).catch(() => {});
  check('Yakın plan sonrası kamera başlangıç zoomuna döner', await page.evaluate((b) => Math.abs(window.__pitchFixture.cameraZoom() - b) < 1e-3, base));

  await page.evaluate(() => window.__pitchFixture.update({ criticalFocus: false }));
  const off = await fire(102);
  check('"Kritik anlarda yavaşlat" kapalıyken yakın plan yok (en fazla 1.06×)', off <= 1.06, `peak=${off.toFixed(3)}`);

  await page.evaluate(() => window.__pitchFixture.update({ criticalFocus: true, reduceMotion: true }));
  const reduced = await fire(103);
  check('Azaltılmış hareket: zoom yok (1.00×)', Math.abs(reduced - 1) < 0.001, `peak=${reduced.toFixed(3)}`);

  check('Tarayıcıda yakalanmamış saha hatası yok', errors.length === 0, errors.join(' | '));
} catch (error) {
  failed++; console.error('❌ Kritik yakın plan testi:', error);
} finally {
  if (browser) await browser.close();
  if (server) await server.close();
}
console.log(`\nCRITICAL-CLOSEUP-BROWSER: ${total - failed}/${total}`);
if (failed) process.exitCode = 1;
