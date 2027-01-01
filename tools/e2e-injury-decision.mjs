// Real-Chromium check of the LiveMatch injury handling (Tur 151: no decision sheet; engine default = wait), using a deterministic injected event.
import { chromium } from 'playwright';
import { createServer as createNetServer } from 'node:net';
import { createServer as createViteServer } from 'vite';

const probe = createNetServer();
await new Promise((resolve, reject) => { probe.once('error', reject); probe.listen(0, '127.0.0.1', resolve); });
const port = probe.address().port;
await new Promise((resolve) => probe.close(resolve));
let server, passed = 0, failed = 0;
const check = (name, condition, detail = '') => {
  condition ? passed++ : failed++;
  console.log(`${condition ? '✅' : '❌'} ${name}${detail ? ` | ${detail}` : ''}`);
};
try {
  server = await createViteServer({ server: { host: '127.0.0.1', port, strictPort: true }, logLevel: 'silent' });
  await server.listen();
  const executablePath = process.env.HM26_CHROMIUM;
  const launchOptions = executablePath ? { executablePath, args: ['--no-sandbox', '--single-process', '--no-zygote', '--disable-dev-shm-usage'] } : {};
  for (const [width, side] of [[320, 'home'], [390, 'away']]) {
    const browser = await chromium.launch(launchOptions);
    try {
      const page = await browser.newPage({ viewport: { width, height: width === 320 ? 720 : 844 }, locale: 'tr' });
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await page.goto(`http://127.0.0.1:${port}/tools/injury-decision-fixture.html?side=${side}`);
      await page.getByRole('button', { name: '4 kat hız' }).click();
      // Tur 151 contract: no decision sheet. The injury is answered by the engine default (wait) and the feed records it.
      const feedText = async () => page.getByRole('log', { name: 'Maç olay akışı' }).innerText();
      await page.getByRole('tab', { name: 'Spiker ve Maç Günlüğü' }).click();
      const sheetAfterInjury = await page.getByRole('dialog', { name: /^(Sakatlık Kararı|Karar Anı|VAR İncelemesi)/ }).count();
      check(`${width}px ${side}: sakatlıkta karar penceresi açılmaz`, sheetAfterInjury === 0);
      await page.waitForFunction(() => window.__injuryFixture.state().phase === 'waiting', null, { timeout: 60000 });
      const waiting = await page.evaluate(() => window.__injuryFixture.state());
      check(`${width}px ${side}: motor bekle kararını bir kez verir`, waiting.phase === 'waiting' && waiting.waitCalls === 1, JSON.stringify(waiting));
      const beforeStep = waiting.steps;
      await page.waitForFunction((step) => window.__injuryFixture.state().steps > step, beforeStep, { timeout: 15000 });
      check(`${width}px ${side}: maç karar beklemeden akmaya devam eder`, true);
      const feedReady = await page.waitForFunction(() => document.querySelector('[role="log"]')?.textContent?.includes('Tedavi: iki maç dakikası'), null, { timeout: 60000 }).then(() => true, () => false);
      check(`${width}px ${side}: tedavi satırı akışa düşer`, feedReady);
      await page.evaluate(() => window.__injuryFixture.allowReturn());
      await page.waitForFunction(() => window.__injuryFixture.state().phase === 'returned', null, { timeout: 30000 });
      await page.waitForFunction(() => document.body.textContent?.includes('QA: oyuncu tedaviden döndü.'), null, { timeout: 30000 });
      const sheetAfterReturn = await page.getByRole('dialog', { name: /^(Sakatlık Kararı|Karar Anı|VAR İncelemesi)/ }).count();
      check(`${width}px ${side}: dönüş yeni karar penceresi açmaz`, sheetAfterReturn === 0);
      const feed = await feedText();
      check(`${width}px ${side}: tedavi kararı ve dönüş gerçek akışta kalır`, /Tedavi: iki maç dakikası/.test(feed) && /QA: oyuncu tedaviden döndü/.test(feed));
      check(`${width}px ${side}: yakalanmamış tarayıcı hatası yok`, errors.length === 0, errors.join(' | '));
    } catch (error) {
      failed++;
      console.error(`❌ ${width}px ${side}:`, error);
    } finally {
      await browser.close();
    }
  }
} finally {
  if (server) await server.close();
}
console.log(`\nINJURY-DECISION-BROWSER: ${passed}/${passed + failed}`);
if (failed) process.exitCode = 1;
