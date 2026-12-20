// Production Chromium (P1 · soğuk açılış bütçesi): temiz bağlamda açılışta indirilen JavaScript bayt sayısı
// ve splash'a kadar geçen süre ölçülür; Phaser (saha motoru) kariyer başlangıcı ve Merkez/Kadro/Taktik/Piyasa/
// Maç Merkezi boyunca İSTENMEMELİDİR. Süre ölçümü ortama bağlıdır; yalnızca bilgi amaçlıdır, sert sınır yoktur.
// HM26_PROFILE=midrange: orta sınıf Android yaklaşımı (CPU 4× yavaşlatma, ~12 Mbps indirme, 150 ms gecikme).
// Bu bir emülasyondur; gerçek cihaz ölçümünün yerine geçmez.
import { chromium } from 'playwright';
import { saveFailureShot, startTrace, stopTrace } from './e2e-failure-shot.mjs';

const base = process.env.HM26_BASE_URL || 'http://127.0.0.1:4173';
const executablePath = process.env.HM26_CHROMIUM;
const browser = await chromium.launch(executablePath
  ? { executablePath, headless: true, args: ['--no-sandbox', '--single-process', '--no-zygote', '--disable-dev-shm-usage'] }
  : { headless: true });
let passed = 0, failed = 0;
const check = (name, condition, detail = '') => { condition ? passed++ : failed++; console.log(`${condition ? '✅' : '❌'} ${name}${detail ? ` | ${detail}` : ''}`); };

const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
await startTrace(context);
const page = await context.newPage();
const profile = process.env.HM26_PROFILE === 'midrange' ? 'midrange' : 'desktop';
if (profile === 'midrange') {
  const cdp = await context.newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: (12 * 1024 * 1024) / 8, uploadThroughput: (2 * 1024 * 1024) / 8 });
}
// En büyük içerik boyası: sayfa başında gözlemci kur (önceden yüklenmiş girdiler de dahil).
await page.addInitScript(() => {
  window.__m26Lcp = 0;
  try { new PerformanceObserver((list) => { for (const e of list.getEntries()) window.__m26Lcp = e.startTime; }).observe({ type: 'largest-contentful-paint', buffered: true }); } catch { /* desteklenmiyor */ }
});
page.setDefaultTimeout(20000);
const errors = [];
page.on('pageerror', (error) => errors.push(error.message));
await page.addInitScript(() => { localStorage.setItem('m26_audio', JSON.stringify({ master: 0, fx: 0, crowd: 0, music: 0 })); });

// Her JS yanıtının boyutunu ve zamanını topla.
const jsResponses = [];
page.on('response', async (response) => {
  const url = response.url();
  if (!/\.js(\?|$)/.test(url)) return;
  const headers = response.headers();
  jsResponses.push({ url: new URL(url).pathname, size: Number(headers['content-length'] ?? 0), at: Date.now() });
});

try {
  const t0 = Date.now();
  await page.goto(base, { waitUntil: 'load' });
  await page.getByRole('button', { name: /Başla|Kayıt Yuvaları/ }).first().waitFor();
  const splashMs = Date.now() - t0;
  // Aktarılan bayt: content-length gelmese de performans girdisi transferSize/encodedBodySize verir.
  const vitals = await page.evaluate(() => {
    const nav = performance.getEntriesByType('navigation')[0];
    const fcp = performance.getEntriesByName('first-contentful-paint')[0];
    const js = performance.getEntriesByType('resource').filter((e) => /\.js(\?|$)/.test(e.name));
    return {
      fcp: fcp ? Math.round(fcp.startTime) : null,
      lcp: window.__m26Lcp ? Math.round(window.__m26Lcp) : null,
      dcl: nav ? Math.round(nav.domContentLoadedEventEnd) : null,
      load: nav ? Math.round(nav.loadEventEnd) : null,
      jsBytes: js.reduce((sum, e) => sum + (e.encodedBodySize || e.transferSize || 0), 0),
      jsCount: js.length,
      phaserRequested: js.some((e) => /\/assets\/(phaser|PhaserPitch)-/.test(e.name)),
    };
  });
  const kb = (n) => (n ? `${(n / 1024).toFixed(1)} KB` : 'ölçülemedi');
  console.log(`ℹ️  [${profile}] splash'a kadar ${splashMs} ms · FCP ${vitals.fcp ?? '—'} ms · LCP ${vitals.lcp ?? '—'} ms · DCL ${vitals.dcl ?? '—'} ms · load ${vitals.load ?? '—'} ms · JS ${vitals.jsCount} dosya, ${kb(vitals.jsBytes)} aktarıldı`);
  check(`[${profile}] splash 20 sn içinde görünür`, splashMs < 20000, `${splashMs} ms`);
  check('soğuk açılışta Phaser istenmiyor', !vitals.phaserRequested);

  await page.getByRole('button', { name: /Başla|Kayıt Yuvaları/ }).first().click();
  await page.getByText('Yeni Kariyer — Yuva 1').first().click();
  await page.locator('input').first().fill('Açılış Testi');
  await page.getByText('Eski Futbolcu').first().click();
  for (let i = 0; i < 6 && !(await page.getByText('Denizli Yeşilova').count()); i++) await page.getByRole('button', { name: 'Devam', exact: true }).first().click();
  await page.getByText('Denizli Yeşilova').first().click();
  await page.getByRole('button', { name: /Kulüp Brifingine Git/ }).click();
  await page.getByRole('button', { name: /Kariyeri Başlat/ }).click();
  await page.getByRole('button', { name: 'Anladım' }).first().click({ timeout: 2500 }).catch(() => {});
  await page.getByRole('navigation', { name: 'Ana gezinme' }).waitFor();
  for (const tab of ['Kadro', 'Taktik', 'Piyasa', 'Merkez']) {
    await page.getByRole('navigation', { name: 'Ana gezinme' }).getByRole('button', { name: tab, exact: true }).click();
    await page.getByText('Ekran yükleniyor…').waitFor({ state: 'detached', timeout: 15000 }).catch(() => {});
  }
  check('Kadro/Taktik/Piyasa/Merkez gezintisinde Phaser istenmiyor', !jsResponses.some((r) => /\/assets\/(phaser|PhaserPitch)-/.test(r.url)));

  check('uygulama hatası yok', errors.length === 0, errors.join(' | '));
} catch (error) {
  failed++; console.error('❌ Soğuk açılış akışı:', error?.stack ?? error);
} finally {
  await saveFailureShot(page, 'cold-start', failed > 0);
  await stopTrace(context, 'cold-start', failed > 0);
  await context.close();
  await browser.close();
}
console.log(`\nCOLD-START-BROWSER: ${passed}/${passed + failed}`);
if (failed) process.exitCode = 1;
