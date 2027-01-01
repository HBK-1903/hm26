// Real Chromium + GameProvider + MatchSession. Only the isolated fixture's
// IndexedDB is touched; this is not a physical-device or hearing test.
import { chromium } from 'playwright';
import { createServer as createNetServer } from 'node:net';
import { createServer as createViteServer } from 'vite';
import { mkdirSync } from 'node:fs';

const probe = createNetServer();
await new Promise((resolve, reject) => { probe.once('error', reject); probe.listen(0, '127.0.0.1', resolve); });
const port = probe.address().port;
await new Promise((resolve) => probe.close(resolve));
const server = await createViteServer({ server: { host: '127.0.0.1', port, strictPort: true }, logLevel: 'silent' });
await server.listen();
const base = `http://127.0.0.1:${port}/tools/live-resume-fixture.html?strict`;
const launch = () => chromium.launch({ ...(process.env.HM26_CHROMIUM ? { executablePath: process.env.HM26_CHROMIUM } : {}),
  headless: true, args: ['--no-sandbox', '--single-process', '--no-zygote', '--disable-dev-shm-usage'] });
const shots = process.env.HM26_SCREENSHOTS;
if (shots) mkdirSync(shots, { recursive: true });
let passed = 0, failed = 0;
const check = (name, ok, detail = '') => { ok ? passed++ : failed++; console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ` | ${detail}` : ''}`); };
const initial = async (context) => {
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(base);
  await page.waitForFunction(() => !!window.__liveStore && !!document.querySelector('[data-testid="matchday-prep"]'));
  const notice = page.getByRole('button', { name: 'Anladım' });
  if (await notice.count()) await notice.first().click();
  return { page, errors };
};
const inViewport = (page, selectors) => page.evaluate((selectors) => {
  const root = document.querySelector('[data-testid="cinematic-overlay"]');
  const content = document.querySelector('[data-testid="cinematic-decisions"]');
  const rects = selectors.map((selector) => {
    const node = document.querySelector(selector), r = node?.getBoundingClientRect();
    return r ? { selector, left: r.left, right: r.right, top: r.top, bottom: r.bottom, height: r.height,
      inside: r.width > 0 && r.height >= 44 && r.left >= -1 && r.right <= innerWidth + 1 && r.top >= -1 && r.bottom <= innerHeight + 1 } : { selector, inside: false };
  });
  return { noOverflow: document.documentElement.scrollWidth <= innerWidth + 1 && root?.scrollWidth <= innerWidth + 1
    && content?.scrollWidth <= content?.clientWidth + 1, rects };
}, selectors);
const screenshot = async (page, name) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png` }); };

try {
  for (const profile of [
    { name: '320-light', width: 320, height: 720, theme: 'light', reduce: false, size: 'normal', hc: false },
    { name: '390-dark-large', width: 390, height: 844, theme: 'dark', reduce: true, size: 'buyuk', hc: true },
    { name: '844-landscape', width: 844, height: 390, theme: 'light', reduce: false, size: 'buyuk', hc: false },
    { name: '1280-desktop', width: 1280, height: 800, theme: 'dark', reduce: false, size: 'normal', hc: false },
  ]) {
    const browser = await launch();
    const context = await browser.newContext({ viewport: { width: profile.width, height: profile.height }, locale: 'tr-TR' });
    let errors = [];
    try {
      const opened = await initial(context), page = opened.page; errors = opened.errors;
      await page.evaluate((p) => {
        window.__liveStore.setAppearance(p.theme, { reduceMotion: p.reduce, textSize: p.size, highContrast: p.hc });
        window.__liveStore.setIntroPlan();
      }, profile);
      await page.waitForFunction(() => window.__liveStore.snapshot().tactics[1].name === 'Yayın QA Planı');
      await page.getByRole('group', { name: 'Maç planı seçimi' }).locator('button').nth(1).click();
      const facts = await page.evaluate(() => window.__liveStore.introFacts(1));
      const before = await page.evaluate(() => JSON.stringify(window.__liveStore.snapshot()));
      const opener = page.getByTestId('open-match-broadcast');
      await opener.click();
      const intro = page.getByTestId('match-broadcast-intro'); await intro.waitFor();
      const dialog = page.getByRole('dialog', { name: 'Maç Önü Yayını' });
      const sceneText = await intro.locator('.match-broadcast__scene').innerText();
      check(`${profile.name}: gerçek iki kulüp ve ev sahibi stadı, seçili plan; maç başlamaz`,
        sceneText.includes(facts.home.name) && sceneText.includes(facts.away.name) && sceneText.includes(facts.home.stadium)
        && (await intro.innerText()).includes(facts.planName) && (await intro.innerText()).includes(facts.formation)
        && await page.getByRole('timer').count() === 0 && !await page.evaluate(() => window.__liveStore.snapshot().liveMatchCheckpoint));
      const layout = await inViewport(page, ['[data-testid="broadcast-skip"]', '[data-testid="broadcast-lineup-open"]']);
      check(`${profile.name}: iki eylem ve yayın yatay/dikey taşmadan erişilebilir`, layout.noOverflow && layout.rects.every((r) => r.inside), JSON.stringify(layout));
      const animation = await intro.locator('.match-broadcast__scenery').evaluate((el) => getComputedStyle(el).animationName);
      check(`${profile.name}: hareket tercihi yayına uygulanır`, profile.reduce ? animation === 'none' && await page.getByTestId('cinematic-overlay').getAttribute('data-motion') === 'reduced' : animation === 'match-broadcast-drift', animation);
      await screenshot(page, `broadcast-${profile.name}`);
      await page.getByTestId('broadcast-lineup-open').dispatchEvent('click', { detail: 2 });
      check(`${profile.name}: önceki çift tıklama kadro aşamasına yanlışlıkla ilerlemez`, await intro.getAttribute('data-stage') === 'fixture');
      await page.getByTestId('broadcast-lineup-open').click();
      const shown = await page.getByTestId('broadcast-player').evaluateAll((nodes) => nodes.map((node) => ({ id: node.dataset.playerId, group: node.dataset.slotGroup, name: node.querySelector('strong')?.textContent })));
      check(`${profile.name}: 11 oyuncu kimliği, sırası ve mevkisi gerçek motorla aynı`, JSON.stringify(shown) === JSON.stringify(facts.slots.map(({ id, group, shirt, name }) => ({ id, group, name: shirt ? `#${shirt} · ${name}` : name }))) && shown.length === 11, JSON.stringify(shown));
      const lineupLayout = await inViewport(page, ['[data-testid="broadcast-back"]', '[data-testid="broadcast-start"]']);
      check(`${profile.name}: kadro listesi kendi panelinde kaydırılır, eylemler erişilebilir`, lineupLayout.noOverflow && lineupLayout.rects.every((r) => r.inside)
        && await page.getByTestId('broadcast-lineup').getAttribute('aria-label') === `${facts.side === 'home' ? facts.home.name : facts.away.name} seçili ilk 11`, JSON.stringify(lineupLayout));
      await page.getByTestId('broadcast-player').last().scrollIntoViewIfNeeded();
      await screenshot(page, `broadcast-lineup-${profile.name}`);
      await page.getByTestId('broadcast-back').press('Enter');
      await page.waitForFunction(() => document.querySelector('[data-testid="cinematic-decisions"]')?.scrollTop === 0);
      check(`${profile.name}: kadrodan yayına dönüşte panel en baştan açılır`, await intro.getAttribute('data-stage') === 'fixture'
        && await page.getByTestId('cinematic-decisions').evaluate((el) => el.scrollTop) === 0);
      await page.getByTestId('broadcast-lineup-open').press('Enter');
      await page.keyboard.press('Tab');
      let focusInside = true;
      for (let i = 0; i < 9; i++) {
        await page.keyboard.press('Tab');
        focusInside &&= await dialog.evaluate((node) => node.contains(document.activeElement));
      }
      check(`${profile.name}: klavye odağı açık diyalog içinde kalır`, focusInside);
      await page.keyboard.press('Escape');
      await intro.waitFor({ state: 'detached' });
      await page.waitForFunction(() => document.activeElement?.getAttribute('data-testid') === 'open-match-broadcast');
      check(`${profile.name}: Escape hazırlığa ve açan düğmeye döner; kariyer değişmez`,
        before === await page.evaluate(() => JSON.stringify(window.__liveStore.snapshot()))
        && !(await page.evaluate(() => window.__liveStore.introAudio().active)) && await opener.evaluate((node) => node === document.activeElement));
      check(`${profile.name}: yakalanmamış uygulama hatası yok`, errors.length === 0, errors.join(' | '));
    } catch (error) { failed++; console.error(`❌ ${profile.name} akışı kesildi:`, error?.stack ?? error); }
    finally { await context.close(); await browser.close(); }
  }

  // Crowd controls use the actual audio engine; inspection checks source
  // lifecycle, not whether the sound is audible on any physical hardware.
  {
    const browser = await launch();
    const context = await browser.newContext({ viewport: { width: 320, height: 720 }, locale: 'tr-TR' });
    try {
      const { page } = await initial(context);
      await page.evaluate(() => window.__liveStore.setIntroAudio({ master: 1, crowd: 1, fx: 0 }));
      await page.getByTestId('open-match-broadcast').click();
      await page.waitForFunction(() => window.__liveStore.introAudio().active);
      check('FX kapalı, tribün açıkken yayın gerçek tribün kaynağını başlatır', (await page.evaluate(() => window.__liveStore.introAudio())).active);
      await page.getByRole('button', { name: /Tribünü sustur/ }).click();
      await page.waitForFunction(() => !window.__liveStore.introAudio().active);
      check('Yayın içi ses kontrolü tribün kaynağını kapatır', !(await page.evaluate(() => window.__liveStore.introAudio().active)));
      await page.getByRole('button', { name: /Tribünü aç/ }).click();
      await page.waitForFunction(() => window.__liveStore.introAudio().active);
      await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, value: true }); document.dispatchEvent(new Event('visibilitychange')); });
      await page.waitForFunction(() => !window.__liveStore.introAudio().active);
      await page.evaluate(() => { delete document.hidden; document.dispatchEvent(new Event('visibilitychange')); });
      check('Arka plana geçince tribün durur ve görünür olunca kendiliğinden başlamaz', !(await page.evaluate(() => window.__liveStore.introAudio().active)) && await page.getByRole('button', { name: /Tribünü aç/ }).isVisible());
      await page.keyboard.press('Escape');
      await page.evaluate(() => window.__liveStore.setIntroAudio({ master: 0, crowd: 1 }));
      await page.getByTestId('open-match-broadcast').click();
      check('Ana ses sıfırken sahne sessiz ve kontrol açıklamalıdır', !(await page.evaluate(() => window.__liveStore.introAudio().active))
        && await page.getByRole('button', { name: 'Ses ayarlardan kapalı' }).isDisabled());
      await page.keyboard.press('Escape');
      await page.evaluate(() => window.__liveStore.setIntroAudio({ master: 1, crowd: 0 }));
      await page.getByTestId('open-match-broadcast').click();
      check('Tribün kanalı sıfırken sahne sessizdir', !(await page.evaluate(() => window.__liveStore.introAudio().active))
        && await page.getByRole('button', { name: 'Ses ayarlardan kapalı' }).isDisabled());
    } catch (error) { failed++; console.error('❌ Yayın ses akışı kesildi:', error?.stack ?? error); }
    finally { await context.close(); await browser.close(); }
  }

  for (const path of ['skip', 'arrival', 'direct', 'resume', 'quick']) {
    const browser = await launch();
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'tr-TR' });
    try {
      const { page, errors } = await initial(context);
      if (path === 'skip') {
        await page.getByTestId('open-match-broadcast').click();
        await page.getByTestId('broadcast-skip').click();
        await page.getByRole('timer').waitFor();
        check('Atlama gerçek canlı maçı başlatır; yayın kapanır', await page.getByRole('timer').isVisible() && await page.getByTestId('match-broadcast-intro').count() === 0);
      } else if (path === 'arrival') {
        await page.getByTestId('open-arrival').click();
        await page.getByTestId('arrival-open-broadcast').click();
        check('Gelişten yayına geçişte tek etkin diyalog vardır', await page.getByRole('dialog', { name: 'Maç Önü Yayını' }).isVisible()
          && await page.getByRole('dialog', { name: 'Stadyuma Geliş' }).count() === 0 && await page.getByRole('timer').count() === 0);
        await page.getByTestId('broadcast-lineup-open').click();
        await page.getByTestId('broadcast-start').press('Enter');
        await page.getByRole('timer').waitFor();
        check('Yayındaki manuel maç düğmesi canlı maçı başlatır', await page.getByTestId('match-broadcast-intro').count() === 0 && await page.getByRole('timer').isVisible());
      } else if (path === 'direct') {
        await page.getByRole('button', { name: 'Maça Başla', exact: true }).click();
        await page.getByRole('timer').waitFor();
        check('Hazırlıktaki mevcut doğrudan maç seçeneği korunur', await page.getByTestId('match-broadcast-intro').count() === 0 && await page.getByRole('timer').isVisible());
      } else if (path === 'resume') {
        await page.evaluate(() => window.__liveStore.seedView({ paused: true }));
        await page.getByRole('button', { name: 'Maça Devam Et', exact: true }).click();
        await page.getByRole('timer').waitFor();
        check('Kayıtlı maç yayını yeniden göstermeden devam eder', await page.getByTestId('match-broadcast-intro').count() === 0 && await page.getByRole('timer').isVisible());
      } else {
        await page.getByRole('button', { name: 'Simüle Et (hızlı sonuç)' }).click();
        check('Hızlı simülasyon açılışı göstermeden sonucu sunar', await page.getByRole('dialog', { name: 'Hızlı Simülasyon Sonucu' }).isVisible()
          && await page.getByTestId('match-broadcast-intro').count() === 0);
      }
      check(`${path}: yakalanmamış uygulama hatası yok`, errors.length === 0, errors.join(' | '));
    } catch (error) { failed++; console.error(`❌ ${path} entegrasyonu kesildi:`, error?.stack ?? error); }
    finally { await context.close(); await browser.close(); }
  }
} finally { await server.close(); }
console.log(`\nMAÇ ÖNÜ YAYINI CHROMIUM: ${passed}/${passed + failed}`);
if (failed) process.exitCode = 1;
