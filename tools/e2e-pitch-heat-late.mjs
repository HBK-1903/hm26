// Regression: canlı maç 80'+ dakikada Isı Haritası açıkken konsol sekmeleri değişince
// 2B saha çökmemeli ("Saha animasyonu yüklenemedi" geri dönüşü görünmemeli) ve Isı
// kapatılınca saha geri gelmeli. Gerçek motor oturumu (fixture seedLateMatch) ve gerçek IndexedDB kullanılır.
import { chromium } from 'playwright';
import { createServer as createViteServer } from 'vite';

let server, browser, passed = 0, failed = 0;
const errors = [], consoleErrors = [];
const check = (name, ok, detail = '') => {
  ok ? passed++ : failed++;
  console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ` | ${detail}` : ''}`);
};
const FALLBACK = 'Saha animasyonu yüklenemedi';
// Motorun sakatlık kararı ekranı oyuncuya aittir; test onu gerçek seçenekle kapatır (overlay'i atlamaz).
let decisions = 0;
// Konsol sekmesi çekmecesi (MatchDrawer) sahayı ve alt sekme çubuğunu örter; yalnız konsol
// çekmeceleri kapatılır, karar ekranları (Sakatlık Kararı vb.) asla atlanmaz.
const CONSOLE_DRAWERS = ['Reytingler ve Karne', 'Analiz ve Şut Haritası', 'Canlı Puan Durumu', 'Oyuncu Değişikliği', 'Spiker ve Maç Günlüğü'];
const closeConsoleDrawers = async (page) => {
  for (const name of CONSOLE_DRAWERS) {
    const dialog = page.getByRole('dialog', { name, exact: true });
    if (await dialog.isVisible().catch(() => false)) {
      await dialog.getByRole('button', { name: 'Kapat', exact: true }).last().click({ force: true });
      await page.waitForTimeout(400);
    }
  }
};
const settleDecisions = async (page) => {
  await closeConsoleDrawers(page);
  for (let i = 0; i < 6; i++) {
    const wait = page.getByRole('button', { name: /Dönüşünü bekle/ }).first();
    if (!(await wait.isVisible().catch(() => false))) return;
    await wait.click({ force: true });
    decisions++;
    await page.waitForTimeout(600);
  }
};

try {
  server = await createViteServer({ server: { host: '127.0.0.1', port: 0, strictPort: false, allowedHosts: true }, logLevel: 'silent' });
  await server.listen();
  const port = server.httpServer.address().port;
  browser = await chromium.launch({ ...(process.env.HM26_CHROMIUM ? { executablePath: process.env.HM26_CHROMIUM } : {}), args: ['--no-sandbox', '--disable-dev-shm-usage'] });

  const run = async (width) => {
    const context = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 722 }, locale: 'tr', reducedMotion: 'no-preference' });
    const page = await context.newPage();
    page.setDefaultTimeout(20000);
    page.on('pageerror', (error) => errors.push(`${width}px: ${error.message}`));
    page.on('console', (message) => { if (message.type() === 'error') consoleErrors.push(`${width}px: ${message.text().slice(0, 200)}`); });
    page.on('dialog', (dialog) => dialog.accept());
    await page.goto(`http://127.0.0.1:${port}/tools/live-resume-fixture.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!window.__liveStore);
    const notice = page.getByRole('button', { name: 'Anladım' });
    if (await notice.count()) await notice.first().click();

    const seeded = await page.evaluate(() => window.__liveStore.seedLateMatch(81));
    check(`[${width}px] gerçek oturum 80'+ dakikaya ilerletildi`, seeded.minute >= 80, `dakika=${seeded.minute}, ısı örneği=${seeded.samples}`);
    await page.getByRole('button', { name: 'Maça Devam Et', exact: true }).click();
    await page.getByTestId('matchday-live').waitFor();
    await page.locator('[data-testid="live-phaser"] canvas').waitFor({ timeout: 30000 });
    await page.waitForTimeout(1200);

    const state = () => page.evaluate((fallback) => ({
      canvas: document.querySelectorAll('[data-testid="live-phaser"] canvas').length,
      fallback: document.body.innerText.includes(fallback),
    }), FALLBACK);
    const heat = page.getByRole('button', { name: /Isı Haritası/ });
    const tab = (name) => page.getByRole('tablist', { name: 'Maç konsolu sekmeleri' }).getByRole('tab', { name });

    let s = await state();
    check(`[${width}px] başlangıçta saha canvas'ı var ve geri dönüş yok`, s.canvas >= 1 && !s.fallback, JSON.stringify(s));

    const heatTrace = [];
    // Isı düğmesi: sakatlık kararı ekranı açılırsa önce karar çözülür; durum doğrulanana kadar yeniden dener.
    const setHeat = async (expected) => {
      for (let attempt = 0; attempt < 4; attempt++) {
        await settleDecisions(page);
        if ((await heat.getAttribute('aria-pressed')) !== expected) await heat.click({ force: true });
        await page.waitForTimeout(500);
        heatTrace.push(`${await heat.getAttribute('aria-pressed')}`);
        if ((await heat.getAttribute('aria-pressed')) === expected) return true;
      }
      return false;
    };
    const heatOn = await setHeat('true');
    check(`[${width}px] Isı açıldı`, heatOn, `izleme=${heatTrace.join(' → ')}`);
    s = await state();
    check(`[${width}px] Isı açıkken saha korunur`, s.canvas >= 1 && !s.fallback, JSON.stringify(s));

    // Maç konsolu sekmesi değişimi: saha sekmeden çıkıp geri girer (Phaser yeniden kurulur).
    const sequence = ['Reytingler ve Karne', 'Analiz ve Şut Haritası', 'Canlı Puan Durumu', 'Canlı Saha', 'Analiz ve Şut Haritası', 'Canlı Saha'];
    let switchFailures = 0;
    for (const name of sequence) {
      await settleDecisions(page);
      await tab(name).click({ force: true });
      await page.waitForTimeout(700);
      await closeConsoleDrawers(page);
      if (name === 'Canlı Saha') {
        await page.locator('[data-testid="live-phaser"] canvas').waitFor({ timeout: 15000 }).catch(() => {});
        await page.waitForTimeout(900);
        s = await state();
        if (!(s.canvas >= 1 && !s.fallback)) switchFailures++;
      }
    }
    s = await state();
    check(`[${width}px] Isı açıkken sekme değişimleri sonrası saha geri gelir`, switchFailures === 0 && s.canvas >= 1 && !s.fallback, `başarısız dönüş=${switchFailures}, ${JSON.stringify(s)}`);

    // Isı kapatılınca saha geri gelmeli (eski kodda geri dönüş kalıcıydı).
    const heatOff = await setHeat('false');
    const blocker = heatOff ? '' : await heat.evaluate((el) => {
      const r = el.getBoundingClientRect(), top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      return (top?.parentElement?.innerText || top?.innerText || '').replace(/\s+/g, ' ').slice(0, 220);
    });
    check(`[${width}px] Isı kapatıldı`, heatOff, `izleme=${heatTrace.slice(-3).join(' → ')}${blocker ? ` | engel=${blocker}` : ''}`);
    s = await state();
    check(`[${width}px] Isı kapatıldıktan sonra saha çalışır`, s.canvas >= 1 && !s.fallback, JSON.stringify(s));

    await page.screenshot({ path: `_shots/pitch-heat-late-${width}.png` });
    await context.close();
  };

  // Kurtarma senaryosu: bir saha olayı çözülmez → izleyici "Saha animasyonu yüklenemedi" gösterir.
  // Oyuncu Isı'yı açıp kapayınca (veya saha sekmesine dönünce) saha yeniden kurulmalı.
  const runStall = async (width) => {
    const context = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 722 }, locale: 'tr', reducedMotion: 'no-preference' });
    const page = await context.newPage();
    page.setDefaultTimeout(20000);
    page.on('pageerror', (error) => errors.push(`${width}px stall: ${error.message}`));
    page.on('dialog', (dialog) => dialog.accept());
    await page.goto(`http://127.0.0.1:${port}/tools/live-resume-fixture.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!window.__liveStore);
    const notice = page.getByRole('button', { name: 'Anladım' });
    if (await notice.count()) await notice.first().click();
    await page.evaluate(() => window.__liveStore.seedLateMatch(81));
    await page.getByRole('button', { name: 'Maça Devam Et', exact: true }).click();
    await page.getByTestId('matchday-live').waitFor();
    await page.locator('[data-testid="live-phaser"] canvas').waitFor({ timeout: 30000 });
    await page.evaluate(() => window.__liveStore.armPitchStallOnce());
    // Sakatlık kararı saati durdurur; yardım eden döngü kararı çözer ve maçı yeniden başlatır.
    let fallbackSeen = false;
    const until = Date.now() + 60000;
    while (Date.now() < until && !fallbackSeen) {
      await settleDecisions(page);
      const playing = page.getByRole('button', { name: 'Maça devam et' });
      if (await playing.isVisible().catch(() => false)) await playing.click({ force: true });
      fallbackSeen = await page.evaluate((fallback) => document.body.innerText.includes(fallback), FALLBACK);
      if (!fallbackSeen) await page.waitForTimeout(500);
    }
    const diag = fallbackSeen ? '' : await page.evaluate(() => ({
      clock: document.querySelector('[role="timer"]')?.textContent?.trim() ?? null,
      pauseButton: document.querySelector('button.live-score__pause')?.getAttribute('aria-label') ?? null,
      phaser: document.querySelector('[data-testid="live-phaser"]')?.getAttribute('data-paused') ?? null,
    }));
    check(`[${width}px] kurtarma: bir olay çözülmeyince geri dönüş görünür`, fallbackSeen, fallbackSeen ? '' : JSON.stringify(diag));
    if (!fallbackSeen) { await context.close(); return; }
    const heat = page.getByRole('button', { name: /Isı Haritası/ });
    await settleDecisions(page);
    await heat.click({ force: true });
    await page.waitForTimeout(400);
    await heat.click({ force: true });
    const recovered = await page.waitForFunction((fallback) => {
      const canvas = document.querySelectorAll('[data-testid="live-phaser"] canvas').length;
      return canvas >= 1 && !document.body.innerText.includes(fallback);
    }, FALLBACK, { timeout: 15000 }).then(() => true, () => false);
    check(`[${width}px] kurtarma: Isı aç/kapat sahayı yeniden kurar`, recovered);
    await context.close();
  };

  await runStall(862);
  await run(862);
  await run(390);
  console.log(`ℹ️ sakatlık kararı çözüldü: ${decisions}`);
  check('sayfa hatası (pageerror) yok', errors.length === 0, errors.slice(0, 3).join(' | '));
  if (consoleErrors.length) console.log(`ℹ️ konsol hata kayıtları: ${consoleErrors.length} | ${consoleErrors.slice(0, 3).join(' | ')}`);
} catch (error) {
  failed++;
  console.error('❌ Beklenmeyen hata:', error?.message ?? error);
} finally {
  await browser?.close();
  await server?.close();
  console.log(`\nE2E-PITCH-HEAT-LATE: ${passed} geçti, ${failed} başarısız`);
  process.exitCode = failed ? 1 : 0;
}
