// Production opening, real IndexedDB and Service Worker checks.
// Phone sizes/safe insets are Chromium emulation, not physical iOS or Safari.
import { chromium, devices } from 'playwright';
import { createServer as createNetServer } from 'node:net';
import { preview } from 'vite';
import { mkdirSync } from 'node:fs';
import { readCareerSave, waitForCareerSave } from './qa-browser-save.mjs';

const probe = createNetServer();
await new Promise((resolve, reject) => { probe.once('error', reject); probe.listen(0, '127.0.0.1', resolve); });
const port = probe.address().port;
await new Promise((resolve) => probe.close(resolve));
const server = await preview({ preview: { host: '127.0.0.1', port, strictPort: true }, logLevel: 'silent' });
const base = `http://127.0.0.1:${port}`;
const browser = await chromium.launch({ ...(process.env.HM26_CHROMIUM ? { executablePath: process.env.HM26_CHROMIUM } : {}), headless: true, args: ['--no-sandbox'] });
const { defaultBrowserType: _defaultBrowserType, ...iphone } = devices['iPhone 13'];
const shots = process.env.HM26_SCREENSHOTS;
if (shots) mkdirSync(shots, { recursive: true });
let passed = 0, failed = 0;
const check = (label, ok, detail = '') => { ok ? passed++ : failed++; console.log(`${ok ? '✅' : '❌'} ${label}${detail ? ` | ${detail}` : ''}`); };
const setInsets = (page, values) => page.evaluate((safe) => {
  for (const [side, value] of Object.entries(safe)) document.documentElement.style.setProperty(`--m26-safe-${side}`, `${value}px`);
}, values);
const safeButtons = (page, safe) => page.locator('.m26-splash__button').evaluateAll((nodes, insets) => nodes.map((node) => {
  const r = node.getBoundingClientRect();
  return { text: node.textContent.trim(), ok: r.height >= 43.5 && r.width >= 43.5 && r.top >= insets.top - 1 && r.bottom <= innerHeight - insets.bottom + 1 && r.left >= insets.left - 1 && r.right <= innerWidth - insets.right + 1, x: r.x, y: r.y, width: r.width, height: r.height };
}), safe);
const layout = (page, safe) => page.getByTestId('splash-screen').evaluate((root, insets) => {
  const rect = (selector) => {
    const node = root.querySelector(selector);
    if (!node) return null;
    const r = node.getBoundingClientRect();
    return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, width: r.width, height: r.height };
  };
  const logo = rect('.m26-splash__logo');
  const tagline = rect('.m26-splash__tagline');
  const career = rect('.m26-splash__career');
  const button = rect('.m26-splash__button');
  return {
    logo, tagline, career, button,
    noHorizontalOverflow: root.scrollWidth <= root.clientWidth + 1 && document.documentElement.scrollWidth <= innerWidth + 1,
    ordered: !!logo && !!tagline && !!button && logo.top >= insets.top - 1 && tagline.bottom <= (career?.top ?? button.top) + 1 && (!career || career.bottom <= button.top + 1),
    scrollHeight: root.scrollHeight, clientHeight: root.clientHeight, scrollTop: root.scrollTop,
  };
}, safe);
const waitForLogo = (page) => page.waitForFunction(() => {
  const logo = document.querySelector('.m26-splash__logo');
  return logo instanceof HTMLImageElement && logo.complete && logo.naturalWidth > 0;
});
const readMeta = (page) => page.evaluate(async () => {
  const db = await new Promise((resolve, reject) => { const r = indexedDB.open('manager26', 1); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
  try {
    const record = await new Promise((resolve, reject) => { const r = db.transaction('saves').objectStore('saves').get(1); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
    if (!record?.meta) throw new Error('Test kariyerinin metaverisi bulunamadı');
    return record.meta;
  } finally { db.close(); }
});
const setMetaName = (page, name) => page.evaluate(async (clubName) => {
  const db = await new Promise((resolve, reject) => { const r = indexedDB.open('manager26', 1); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
  try {
    await new Promise((resolve, reject) => {
      const tx = db.transaction('saves', 'readwrite');
      const store = tx.objectStore('saves');
      const get = store.get(1);
      get.onsuccess = () => { if (!get.result?.meta) { tx.abort(); return; } get.result.meta.clubName = clubName; store.put(get.result); };
      tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error ?? new Error('Test metaverisi güncellenemedi'));
    });
  } finally { db.close(); }
}, name);

try {
  const context = await browser.newContext({ ...iphone, viewport: { width: 390, height: 844 }, screen: { width: 390, height: 844 }, locale: 'tr', reducedMotion: 'no-preference' });
  const page = await context.newPage(); page.setDefaultTimeout(15000);
  const errors = []; page.on('pageerror', (error) => errors.push(error.message));
  const portrait = { top: 47, right: 6, bottom: 34, left: 6 };
  const landscape = { top: 8, right: 47, bottom: 21, left: 47 };
  const smallSafe = { top: 20, right: 0, bottom: 0, left: 0 };
  try {
    // A clean install has the real brand, a single immediate action and no stale footer.
    await page.goto(base, { waitUntil: 'domcontentloaded' });
    await page.getByTestId('splash-screen').waitFor();
    await waitForLogo(page);
    await setInsets(page, portrait);
    const brand = await page.evaluate(() => {
      const root = document.querySelector('[data-testid="splash-screen"]');
      const logo = root.querySelector('.m26-splash__logo');
      const ornament = root.querySelector('.m26-splash__ornament');
      const frame = root.closest('.m26-splash-frame');
      return { src: new URL(logo.currentSrc).pathname, loaded: logo.naturalWidth > 0, ornamentsHidden: ornament.getAttribute('aria-hidden') === 'true', pointerEvents: getComputedStyle(ornament).pointerEvents, moving: root.getAnimations({ subtree: true }).some((animation) => animation.playState === 'running'), frame: !!frame && getComputedStyle(frame).backgroundImage.includes('rgb(4, 7, 11)'), text: root.innerText };
    });
    check('Üretim açılışı yerel HM26 logosu, erişilebilir başlık ve statik süslerle açılır', brand.loaded && brand.src === '/assets/brand/HM26_Seffaf.webp' && brand.ornamentsHidden && brand.pointerEvents === 'none' && brand.frame && !brand.moving && await page.getByRole('heading', { name: /HM26.*Türk Futbol Menajerlik Oyunu/i }).isVisible(), JSON.stringify(brand));
    check('Sürüm, kulüp/lig sayısı ve çevrimdışı alt satırı gösterilmez', !/v\d+\.\d+|\d+ kulüp|\d+ lig|çevrimdışı/i.test(brand.text) && !(await page.locator('.m26-splash__career').count()));
    const cleanPortrait = await safeButtons(page, portrait), cleanLayout = await layout(page, portrait);
    check('Kayıtsız iPhone açılışında Başla güvenli ve marka ile çakışmaz', cleanPortrait.length === 1 && cleanPortrait.every((item) => item.ok) && cleanLayout.ordered && cleanLayout.noHorizontalOverflow, JSON.stringify({ buttons: cleanPortrait, layout: cleanLayout }));
    if (shots) await page.screenshot({ path: `${shots}/clean-portrait.png`, animations: 'disabled' });
    await page.getByRole('button', { name: 'Başla', exact: true }).tap();
    await page.getByText('Yeni Kariyer — Yuva 1').waitFor();
    check('Başla beklemeden gerçek kariyer yuvalarını açar ve açılış arka planı kaldırılır', await page.getByText('Yeni Kariyer — Yuva 1').isVisible() && !(await page.locator('.m26-splash-frame').count()));
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.getByText('Yeni Kariyer — Yuva 1').first().tap();
    await page.locator('input').first().fill('Açılış Testi');
    await page.getByText('Eski Futbolcu').first().tap();
    for (let i = 0; i < 6 && !(await page.getByText('Denizli Yeşilova').count()); i++) await page.getByRole('button', { name: 'Devam', exact: true }).first().tap();
    await page.getByText('Denizli Yeşilova').first().tap();
    await page.getByRole('button', { name: /Kulüp Brifingine Git/ }).tap();
    await page.getByRole('button', { name: /Kariyeri Başlat/ }).tap();
    const notice = page.getByRole('button', { name: 'Anladım', exact: true });
    if (await notice.count()) await notice.tap();
    const saved = await waitForCareerSave(page, 'Açılış Testi');
    const meta = await readMeta(page);
    const expectedLabel = `${meta.clubName?.trim() || 'Kulüp'} · Gün ${meta.day}`;
    check('Yeni kariyer gerçek IndexedDB yuvasına kaydedilir', saved.manager.name === 'Açılış Testi');

    await page.reload({ waitUntil: 'domcontentloaded' });
    const quick = page.getByRole('button', { name: `Devam Et — ${expectedLabel}`, exact: true });
    const slots = page.getByRole('button', { name: 'Kayıt Yuvaları', exact: true });
    await quick.waitFor();
    await waitForLogo(page);
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    await setInsets(page, portrait);
    check('Kariyer satırı ve erişilebilir devam adı gerçek kayıt metaverisiyle eşleşir', (await page.locator('.m26-splash__career-name').innerText()) === expectedLabel && await quick.isVisible() && await slots.isVisible(), expectedLabel);
    const quickPortrait = await safeButtons(page, portrait), quickLayout = await layout(page, portrait);
    check('Kayıtlı iPhone açılışında iki eylem, metin ve logo güvenli alanda sıralıdır', quickPortrait.length === 2 && quickPortrait.every((item) => item.ok) && quickLayout.ordered && quickLayout.noHorizontalOverflow, JSON.stringify({ buttons: quickPortrait, layout: quickLayout }));
    if (shots) await page.screenshot({ path: `${shots}/quick-portrait.png`, animations: 'disabled' });

    await page.keyboard.press('Tab');
    const focusedQuick = await quick.evaluate((node) => node === document.activeElement && getComputedStyle(node).outlineStyle !== 'none');
    await page.keyboard.press('Tab');
    const focusedSlots = await slots.evaluate((node) => node === document.activeElement && getComputedStyle(node).outlineStyle !== 'none');
    check('Klavye sırası ve görünür odak Devam Et → Kayıt Yuvaları', focusedQuick && focusedSlots);
    await slots.focus(); await page.keyboard.press('Enter');
    await page.getByRole('button', { name: 'Yuva 1 yönet menüsü' }).waitFor();
    check('Klavye ile Kayıt Yuvaları gerçek yuvayı açar', await page.getByRole('button', { name: 'Yuva 1 yönet menüsü' }).isVisible());
    await page.getByRole('button', { name: '←', exact: true }).tap();
    await quick.waitFor();

    for (const size of [
      { name: '844×390 yatay', slug: 'landscape', viewport: { width: 844, height: 390 }, safe: landscape },
      { name: '320×568 dar', slug: 'small', viewport: { width: 320, height: 568 }, safe: smallSafe },
    ]) {
      await page.setViewportSize(size.viewport); await setInsets(page, size.safe);
      const buttons = await safeButtons(page, size.safe), fit = await layout(page, size.safe);
      check(`${size.name} kayıtlı açılışta marka ve iki eylem güvenli/çakışmasız`, buttons.length === 2 && buttons.every((item) => item.ok) && fit.ordered && fit.noHorizontalOverflow, JSON.stringify({ buttons, layout: fit }));
      if (shots) await page.screenshot({ path: `${shots}/quick-${size.slug}.png`, animations: 'disabled' });
    }

    // Imported or old metadata can contain long labels. It must wrap and, if
    // necessary, scroll without losing either action or truncating the label.
    const longName = 'Uluslararası Çok Uzun Kulüp Yönetimi ve Futbol Spor Kulübü';
    await setMetaName(page, longName);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction((name) => document.querySelector('.m26-splash__career-name')?.textContent?.startsWith(name), longName);
    await setInsets(page, smallSafe);
    await page.evaluate(() => { document.documentElement.dataset.textSize = 'buyuk'; });
    const longFit = await layout(page, smallSafe), longButtons = await safeButtons(page, smallSafe);
    check('320×568 büyük metinde uzun kayıt adı tam ve eylemlerle çakışmadan görünür', (await page.locator('.m26-splash__career-name').innerText()).startsWith(longName) && longFit.ordered && longFit.noHorizontalOverflow && longButtons.every((item) => item.ok), JSON.stringify({ layout: longFit, buttons: longButtons }));
    if (shots) await page.screenshot({ path: `${shots}/quick-long-large.png`, animations: 'disabled' });
    const extremeName = 'Uzun'.repeat(65);
    await setMetaName(page, extremeName);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction((name) => document.querySelector('.m26-splash__career-name')?.textContent?.startsWith(name), extremeName);
    await setInsets(page, smallSafe);
    await page.evaluate(() => { document.documentElement.dataset.textSize = 'buyuk'; });
    const extremeQuick = page.getByRole('button', { name: /Devam Et —/ });
    await extremeQuick.focus();
    const focusedQuickButton = await extremeQuick.boundingBox();
    await page.getByRole('button', { name: 'Kayıt Yuvaları', exact: true }).focus();
    const extremeFit = await layout(page, smallSafe), focusedButton = await page.getByRole('button', { name: 'Kayıt Yuvaları', exact: true }).boundingBox();
    const visibleWhenFocused = (box) => !!box && box.y >= smallSafe.top && box.y + box.height <= 568 - smallSafe.bottom + 1;
    check('Aşırı uzun etiket kırılır; iki eyleme odakla kaydırılarak ulaşılır', extremeFit.noHorizontalOverflow && extremeFit.tagline.bottom <= extremeFit.career.top + 1 && extremeFit.career.bottom <= extremeFit.button.top + 1 && extremeFit.scrollHeight > extremeFit.clientHeight && extremeFit.scrollTop > 0 && visibleWhenFocused(focusedQuickButton) && visibleWhenFocused(focusedButton), JSON.stringify({ layout: extremeFit, quick: focusedQuickButton, slots: focusedButton }));
    await setMetaName(page, meta.clubName);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await quick.waitFor(); await setInsets(page, portrait);
    check('Geçici uzun etiket testinden sonra gerçek kayıt bilgisi geri gelir', (await page.locator('.m26-splash__career-name').innerText()) === expectedLabel);

    await page.emulateMedia({ reducedMotion: 'reduce' });
    const motion = await page.getByTestId('splash-screen').evaluate((root) => root.getAnimations({ subtree: true }).filter((animation) => animation.playState === 'running').length);
    check('Azaltılmış hareket seçiminde açılışta çalışan animasyon yoktur', motion === 0);
    const cacheBeforeOffline = await page.evaluate(async () => !!(await caches.match('/assets/brand/HM26_Seffaf.webp'))?.ok);
    await context.setOffline(true);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await quick.waitFor(); await waitForLogo(page);
    const cached = await page.evaluate(async () => {
      const logo = document.querySelector('.m26-splash__logo');
      const response = await caches.match('/assets/brand/HM26_Seffaf.webp');
      return { offline: !navigator.onLine, controlled: !!navigator.serviceWorker.controller, loaded: logo.complete && logo.naturalWidth > 0, src: new URL(logo.currentSrc).pathname, cached: !!response?.ok };
    });
    check('Önceden yüklenmiş üretim uygulaması ve yerel logo çevrimdışı açılır', cacheBeforeOffline && cached.offline && cached.controlled && cached.loaded && cached.cached && cached.src === '/assets/brand/HM26_Seffaf.webp', JSON.stringify(cached));
    await slots.tap();
    const slotMenu = page.getByRole('button', { name: 'Yuva 1 yönet menüsü' });
    await slotMenu.waitFor();
    const slotText = await slotMenu.locator('..').innerText();
    check('Çevrimdışı kayıt yuvası ve kulüp bilgisi görülebilir', /Denizli Yeşilova/.test(slotText), slotText.replace(/\s+/g, ' ').trim());
    await page.getByRole('button', { name: '←', exact: true }).tap();
    await quick.waitFor(); await quick.tap();
    await page.getByRole('navigation', { name: 'Ana gezinme' }).waitFor();
    const reopened = await readCareerSave(page);
    check('Çevrimdışı hızlı devam aynı yerel kariyeri açar', reopened?.manager?.name === 'Açılış Testi' && await page.evaluate(() => !navigator.onLine));
    check('Üretim açılış ve çevrimdışı akışında tarayıcı hatası yok', errors.length === 0, errors.join(' | '));
  } catch (error) { failed++; console.error(`❌ Üretim açılışı: ${error?.stack ?? error}`); }
  await context.close();

  // Stored preferences apply before the splash is first inserted, including
  // reduced motion even if the OS itself permits animation.
  {
    const local = await browser.newContext({ ...iphone, viewport: { width: 390, height: 844 }, locale: 'tr', reducedMotion: 'no-preference' });
    await local.addInitScript(() => {
      localStorage.setItem('manager26-comfort', JSON.stringify({ textSize: 'buyuk', highContrast: true, reduceMotion: true }));
      const observer = new MutationObserver(() => {
        const root = document.querySelector('[data-testid="splash-screen"]');
        if (!root) return;
        window.__firstSplash = { motion: document.documentElement.classList.contains('m26-rm'), contrast: document.documentElement.classList.contains('m26-hc'), textSize: document.documentElement.dataset.textSize, animations: root.getAnimations({ subtree: true }).filter((animation) => animation.playState === 'running').length };
        observer.disconnect();
      });
      observer.observe(document, { childList: true, subtree: true });
    });
    const p = await local.newPage();
    try {
      await p.goto(base, { waitUntil: 'domcontentloaded' });
      await p.waitForFunction(() => !!window.__firstSplash);
      const first = await p.evaluate(() => window.__firstSplash);
      const font = await p.getByRole('button', { name: 'Başla', exact: true }).evaluate((node) => parseFloat(getComputedStyle(node).fontSize));
      check('Kaydedilmiş büyük yazı, yüksek kontrast ve hareket tercihi ilk açılışta uygulanır', first.motion && first.contrast && first.textSize === 'buyuk' && first.animations === 0 && font > 15, JSON.stringify({ first, font }));
    } catch (error) { failed++; console.error(`❌ Kayıtlı erişilebilirlik tercihi: ${error?.stack ?? error}`); }
    await local.close();
  }
  // Both saved themes keep the approved dark opening; short and desktop
  // viewports also exercise a fresh install with no career.
  let themeBackground, frameBackground;
  for (const size of [
    { name: '320×568 açık tema', slug: 'small', viewport: { width: 320, height: 568 }, safe: smallSafe, mobile: true, theme: 'light' },
    { name: '844×390 koyu tema', slug: 'landscape', viewport: { width: 844, height: 390 }, safe: landscape, mobile: true, theme: 'dark' },
    { name: '1440×900 masaüstü', slug: 'desktop', viewport: { width: 1440, height: 900 }, safe: { top: 0, right: 0, bottom: 0, left: 0 }, mobile: false, theme: 'light' },
  ]) {
    const clean = await browser.newContext({ ...(size.mobile ? iphone : {}), viewport: size.viewport, locale: 'tr', reducedMotion: 'reduce' });
    await clean.addInitScript((theme) => localStorage.setItem('manager26-theme', theme), size.theme);
    const p = await clean.newPage();
    try {
      await p.goto(base, { waitUntil: 'domcontentloaded' });
      await p.getByRole('button', { name: 'Başla', exact: true }).waitFor(); await waitForLogo(p);
      await setInsets(p, size.safe);
      const buttons = await safeButtons(p, size.safe), fit = await layout(p, size.safe);
      const background = await p.getByTestId('splash-screen').evaluate((node) => getComputedStyle(node).backgroundImage);
      const frame = await p.locator('.m26-splash-frame').evaluate((node) => getComputedStyle(node).backgroundImage);
      if (!themeBackground) { themeBackground = background; frameBackground = frame; }
      check(`${size.name} kayıtsız açılışta marka ve Başla görünür`, buttons.length === 1 && buttons[0].ok && fit.ordered && fit.noHorizontalOverflow && background === themeBackground && frame === frameBackground && frame.includes('rgb(4, 7, 11)'), JSON.stringify({ buttons, layout: fit }));
      if (shots) await p.screenshot({ path: `${shots}/clean-${size.slug}.png`, animations: 'disabled' });
    } catch (error) { failed++; console.error(`❌ ${size.name} açılış: ${error?.stack ?? error}`); }
    await clean.close();
  }
  // If the preferred local image fails to load, the already-shipped SVG keeps
  // the logo visible; block workers so the network-fault injection is real.
  {
    const fallback = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'tr', serviceWorkers: 'block' });
    await fallback.route('**/assets/brand/HM26_Seffaf.webp', (route) => route.abort('failed'));
    const p = await fallback.newPage();
    try {
      await p.goto(base, { waitUntil: 'domcontentloaded' }); await waitForLogo(p);
      const src = await p.locator('.m26-splash__logo').evaluate((image) => new URL(image.currentSrc).pathname);
      check('Yerel WebP yüklenemezse mevcut SVG logosu görünür ve Başla çalışır', src === '/icon-transparent.svg' && await p.getByRole('button', { name: 'Başla', exact: true }).isVisible(), src);
      await p.getByRole('button', { name: 'Başla', exact: true }).click();
      await p.getByText('Yeni Kariyer — Yuva 1').waitFor();
      check('Logo yedeği kariyer yuvalarını açmayı engellemez', await p.getByText('Yeni Kariyer — Yuva 1').isVisible());
    } catch (error) { failed++; console.error(`❌ Logo yedeği: ${error?.stack ?? error}`); }
    await fallback.close();
  }
} finally {
  await browser.close();
  await new Promise((resolve, reject) => server.httpServer.close((error) => error ? reject(error) : resolve()));
}
console.log(`\n${passed}/${passed + failed} açılış ve çevrimdışı Chromium kontrolü geçti.`);
if (failed) process.exitCode = 1;
