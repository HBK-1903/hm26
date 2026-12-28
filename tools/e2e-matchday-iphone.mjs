// Responsive match-day regression with simulated safe insets and Playwright's
// iPhone 13 device settings. Chromium emulation is not real iOS Safari.
import { chromium, webkit, devices } from 'playwright';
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
const engine = process.env.HM26_BROWSER === 'webkit' ? webkit : chromium;
const launchOptions = engine === chromium
  ? { headless: true, args: ['--no-sandbox'], ...(process.env.HM26_CHROMIUM ? { executablePath: process.env.HM26_CHROMIUM } : {}) }
  : { headless: true };
const browser = await engine.launch(launchOptions);
const { defaultBrowserType: _defaultBrowserType, ...iphone } = devices['iPhone 13'];
const shotDir = process.env.HM26_SCREENSHOTS;
if (shotDir) mkdirSync(shotDir, { recursive: true });
let passed = 0, failed = 0;
const check = (label, ok, detail = '') => {
  ok ? passed++ : failed++;
  console.log(`${ok ? '✅' : '❌'} ${label}${detail ? ` | ${detail}` : ''}`);
};
const profiles = [
  { name: 'iphone13-portrait-light', viewport: { width: 390, height: 844 }, insets: { top: 47, right: 6, bottom: 34, left: 6 }, theme: 'light', size: 'normal', hc: false, reduced: false },
  { name: 'iphone13-browser-dark-large', viewport: { width: 390, height: 664 }, insets: { top: 47, right: 6, bottom: 34, left: 6 }, theme: 'dark', size: 'buyuk', hc: true, reduced: true },
  { name: 'iphone13-landscape-light-large', viewport: { width: 844, height: 390 }, insets: { top: 8, right: 47, bottom: 21, left: 47 }, theme: 'light', size: 'buyuk', hc: false, reduced: false },
  { name: 'iphone13-landscape-browser-dark', viewport: { width: 750, height: 342 }, insets: { top: 8, right: 47, bottom: 21, left: 47 }, theme: 'dark', size: 'normal', hc: true, reduced: true },
  { name: '320-small', viewport: { width: 320, height: 720 }, insets: { top: 8, right: 5, bottom: 10, left: 5 }, theme: 'light', size: 'kucuk', hc: false, reduced: true },
  { name: 'desktop-dark', viewport: { width: 1440, height: 900 }, insets: { top: 0, right: 0, bottom: 0, left: 0 }, theme: 'dark', size: 'normal', hc: false, reduced: false, desktop: true },
];
const applyInsets = (page, insets) => page.evaluate((values) => {
  for (const [side, amount] of Object.entries(values)) document.documentElement.style.setProperty(`--m26-safe-${side}`, `${amount}px`);
}, insets);
const insideSafe = (locator, insets) => locator.evaluate((node, safe) => {
  const r = node.getBoundingClientRect();
  const values = { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height), right: Math.round(r.right), bottom: Math.round(r.bottom) };
  return { ...values, ok: r.width > 0 && r.height > 0 && r.left >= safe.left - 1 && r.right <= innerWidth - safe.right + 1 && r.top >= safe.top - 1 && r.bottom <= innerHeight - safe.bottom + 1 };
}, insets);
const noPageOverflow = (page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
const action = (locator, profile) => profile.desktop ? locator.click() : locator.tap();
const screenshot = async (page, name) => { if (shotDir) await page.screenshot({ path: `${shotDir}/${name}.png`, timeout: 30000 }); };
const settle = async (page) => {
  await page.getByTestId('live-checkpoint-status').getByText('Maç ilerlemesi kaydedildi.').waitFor({ timeout: 15000 });
  await page.waitForFunction(() => !!window.__liveStore?.snapshot().liveMatchCheckpoint);
};

try {
  // Actual application startup, save slots and wizard (not just a component).
  {
    const profile = profiles[0];
    const context = await browser.newContext({ ...iphone, viewport: profile.viewport, screen: profile.viewport, locale: 'tr' });
    const page = await context.newPage();
    const errors = []; page.on('pageerror', (error) => errors.push(error.message));
    try {
      await page.goto(base); await applyInsets(page, profile.insets);
      const start = page.getByRole('button', { name: 'Başla', exact: true });
      const startBox = await insideSafe(start, profile.insets);
      const viewportMeta = await page.locator('meta[name="viewport"]').getAttribute('content');
      check('iPhone açılış düğmesi simüle edilen dört güvenli kenarın içinde', startBox.ok && startBox.height >= 44, JSON.stringify(startBox));
      check('Viewport pinch zoomu kapatmaz ve viewport-fit=cover kullanır', /viewport-fit=cover/.test(viewportMeta) && !/user-scalable\s*=\s*no|maximum-scale/i.test(viewportMeta));
      await action(start, profile);
      check('Kayıt yuvaları iPhone Safari/Ana Ekran taşıma uyarısını gösterir', await page.getByText(/Safari ve Ana Ekran’a eklenen oyun ayrı kayıtlar kullanabilir/).count() === 1);
      await action(page.getByText('Yeni Kariyer — Yuva 1').first(), profile);
      const input = page.getByLabel('Menajer Adı');
      const fonts = [];
      for (const size of ['kucuk', 'normal', 'buyuk']) {
        await page.evaluate((value) => { document.documentElement.dataset.textSize = value; }, size);
        fonts.push(await input.evaluate((node) => parseFloat(getComputedStyle(node).fontSize)));
      }
      await input.fill('iPhone Testi');
      check('Dokunmatik metin alanı üç konfor boyutunda en az 16px ve düzenlenebilir', fonts.every((n) => n >= 16) && fonts[2] >= 18 && await input.inputValue() === 'iPhone Testi', fonts.join('/'));
      await page.setViewportSize({ width: 390, height: 500 }); // reduced viewport, not an emulated iOS keyboard
      check('Kısalan görünümde etkin metin alanı ve sayfa erişilebilir kalır', await input.isVisible() && await noPageOverflow(page));
      check('Gerçek açılış/sihirbaz akışında yakalanmamış hata yok', errors.length === 0, errors.join(' | '));
    } catch (error) { failed++; console.error(`❌ iPhone açılış/sihirbaz: ${error?.stack ?? error}`); }
    await context.close();
  }

  for (const profile of profiles.filter((item) => !process.env.HM26_PROFILE || item.name === process.env.HM26_PROFILE)) {
    const context = await browser.newContext(profile.desktop
      ? { viewport: profile.viewport, locale: 'tr', reducedMotion: profile.reduced ? 'reduce' : 'no-preference' }
      : { ...iphone, viewport: profile.viewport, screen: profile.viewport, locale: 'tr', reducedMotion: profile.reduced ? 'reduce' : 'no-preference' });
    // Model an iOS-like browser without the Vibration API. Preference must not
    // be overwritten simply because the current browser cannot vibrate.
    await context.addInitScript(() => {
      Object.defineProperty(navigator, 'vibrate', { configurable: true, writable: true, value: undefined });
      localStorage.setItem('m26_match_haptics', 'off');
      window.__matchdayClicks = [];
      document.addEventListener('click', (event) => {
        const button = event.target.closest('button');
        if (button) window.__matchdayClicks.push({ name: button.dataset.testid || button.getAttribute('aria-label') || button.textContent.trim(), detail: event.detail, time: Math.round(performance.now()) });
      }, true);
    });
    const page = await context.newPage(); page.setDefaultTimeout(15000);
    const errors = []; page.on('pageerror', (error) => errors.push(error.message));
    page.on('dialog', (dialog) => dialog.accept());
    try {
      await page.goto(`${base}/tools/live-resume-fixture.html`);
      await page.waitForFunction(() => !!window.__liveStore);
      await page.getByTestId('matchday-prep').waitFor();
      await applyInsets(page, profile.insets);
      const notice = page.getByRole('button', { name: 'Anladım', exact: true });
      if (await notice.count()) await action(notice.first(), profile);
      await page.evaluate(({ theme, size, hc, reduced }) => window.__liveStore.setAppearance(theme, { textSize: size, highContrast: hc, reduceMotion: reduced }), profile);
      await page.waitForFunction((size) => window.__liveStore.snapshot().career.settings.textSize === size, profile.size);
      const prepStart = page.getByRole('button', { name: 'Maça Başla', exact: true });
      const prepBox = await insideSafe(prepStart, profile.insets);
      const prepBack = await insideSafe(page.getByRole('button', { name: 'Ana Merkez’e dön' }), profile.insets);
      check(`${profile.name}: hazırlık üst/alt kontrolleri güvenli alanda`, prepBox.ok && prepBox.height >= 44 && prepBack.ok && prepBack.height >= 44 && await noPageOverflow(page), JSON.stringify({ prepBox, prepBack }));
      const quickNote = page.locator('.matchday-prep__footer-copy span');
      const quickNoteBox = await insideSafe(quickNote, profile.insets);
      check(`${profile.name}: hızlı simülasyonun iki takımı da yönettiği açıklanır`, await quickNote.isVisible() && /iki takımı motor yönetir/i.test(await quickNote.innerText()) && quickNoteBox.ok, JSON.stringify(quickNoteBox));
      const planWordLines = await page.locator('.matchday-plan__slots button').nth(2).locator('b').evaluate((node) => {
        const text = node.firstChild;
        if (!text?.textContent?.startsWith('Savunma')) return 0;
        const range = document.createRange(); range.setStart(text, 0); range.setEnd(text, 'Savunma'.length);
        return range.getClientRects().length;
      });
      check(`${profile.name}: plan adı kelime ortasında kırılmaz`, planWordLines === 1, `satır=${planWordLines}`);
      await screenshot(page, `${profile.name}-prep`);

      // Exercise real plan editing once, including the nested legacy sheet.
      let boardIds = null;
      if (profile.name === 'iphone13-portrait-light') {
        const planButton = page.getByRole('group', { name: 'Maç planı seçimi' }).getByRole('button').nth(1);
        await action(planButton, profile);
        await action(page.getByRole('button', { name: /İlk 11 & Taktiği Düzenle/ }), profile);
        const tactics = page.getByRole('dialog', { name: 'İlk 11 & Taktik' });
        check('Seçilen ikinci plan taktik masasında da seçili açılır', await tactics.locator('[aria-label="Taktik planları"] button[aria-pressed="true"]').innerText() === (await planButton.innerText()).replace(/^\s*02\s*/, '').trim());
        await action(tactics.getByRole('button', { name: '4-2-3-1', exact: true }), profile);
        const slots = tactics.locator('[data-slot-index]');
        const before = await slots.evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-lineup-id')));
        await action(slots.nth(1), profile); await action(slots.nth(2), profile);
        boardIds = await slots.evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-lineup-id')));
        check('Dokunarak ilk 11 pozisyonları gerçekten yer değiştirir', boardIds.length === 11 && before[1] === boardIds[2] && before[2] === boardIds[1] && boardIds.every(Boolean));
        await action(tactics.getByRole('button', { name: 'Duran Toplar & Görevler' }), profile);
        const nested = page.getByRole('dialog', { name: 'Duran Toplar' });
        const nestedBox = await insideSafe(nested.locator('.m26-sheet > div').first(), profile.insets);
        check('İç içe duran top penceresi güvenli alanda açılır', await nested.isVisible() && nestedBox.ok, JSON.stringify(nestedBox));
        await page.keyboard.press('Escape');
        check('Escape yalnız içteki pencereyi kapatır', await nested.count() === 0 && await tactics.isVisible());
        await page.keyboard.press('Escape');
        check('İkinci Escape taktik masasını kapatır', await tactics.count() === 0);
      }

      await action(prepStart, profile);
      await page.getByRole('timer').waitFor();
      await action(page.getByRole('button', { name: 'Maçı duraklat' }), profile);
      await settle(page);
      await page.locator('canvas[aria-label*="Canlı futbol sahası"]').waitFor({ timeout: 30000 });
      const scoreControls = await page.locator('.live-score button').evaluateAll((nodes, safe) => nodes.map((node) => {
        const r = node.getBoundingClientRect();
        return { label: node.getAttribute('aria-label'), w: r.width, h: r.height, ok: r.width >= 43.5 && r.height >= 43.5 && r.left >= safe.left - 1 && r.right <= innerWidth - safe.right + 1 && r.top >= safe.top - 1 };
      }), profile.insets);
      const navControls = await page.locator('.live-console button').evaluateAll((nodes, safe) => nodes.map((node) => {
        const r = node.getBoundingClientRect();
        return { label: node.getAttribute('aria-label'), w: r.width, h: r.height, ok: r.width >= 43.5 && r.height >= 43.5 && r.left >= safe.left - 1 && r.right <= innerWidth - safe.right + 1 && r.bottom <= innerHeight - safe.bottom + 1 };
      }), profile.insets);
      const pitchBox = await page.getByTestId('matchday-pitch-frame').boundingBox();
      check(`${profile.name}: skorbord ve konsol dokunma hedefleri güvenli ve en az 44px`, scoreControls.length === 5 && navControls.length === 7 && [...scoreControls, ...navControls].every((item) => item.ok), JSON.stringify([...scoreControls, ...navControls].filter((item) => !item.ok)));
      check(`${profile.name}: kalıcı Phaser sahası ve sayaçlar görünür, yatay taşma yok`, !!pitchBox && pitchBox.width >= 80 && pitchBox.height >= 100 && await page.getByRole('timer').isVisible() && await page.getByLabel('Canlı maç istatistikleri').isVisible() && await noPageOverflow(page), JSON.stringify(pitchBox));
      await screenshot(page, `${profile.name}-live`);

      await action(page.getByRole('tab', { name: 'Reytingler ve Karne' }), profile);
      const ratings = page.getByRole('dialog', { name: 'Reytingler ve Karne' });
      const drawerClose = await insideSafe(ratings.getByRole('button', { name: 'Kapat', exact: true }), profile.insets);
      check(`${profile.name}: reyting masası güvenli alanda açılır ve 22 gerçek oyuncuyu gösterir`, drawerClose.ok && await ratings.locator('[data-live-player-id]').count() === 22, JSON.stringify(drawerClose));
      if (boardIds) {
        const snapshot = await page.evaluate(() => window.__liveStore.snapshot().liveMatchCheckpoint);
        const side = snapshot.input.userSide;
        const tactic = side === 'home' ? snapshot.input.homeTactic : snapshot.input.awayTactic;
        const liveIds = await ratings.locator(`[data-live-side="${side}"] [data-live-player-id]`).evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-live-player-id')));
        const expected = [0, 1, 2, 3, 4, 5, 6, 7, 9, 8, 10].map((index) => boardIds[index]);
        check('Seçili plan, diziliş ve düzenlenen ilk 11 gerçek motor girdisine ve canlı karnesine geçer', snapshot.tacticIdx === 1 && tactic.formation === '4-2-3-1' && JSON.stringify(tactic.customLineup) === JSON.stringify(boardIds) && JSON.stringify(liveIds) === JSON.stringify(expected));
      }
      await action(ratings.getByRole('button', { name: 'Analiz', exact: true }), profile);
      const analysis = page.getByRole('dialog', { name: 'Analiz ve Şut Haritası' });
      const select = analysis.getByLabel('Isı haritası takım filtresi');
      if (!profile.desktop) {
        const fontSize = await select.evaluate((node) => parseFloat(getComputedStyle(node).fontSize));
        check(`${profile.name}: analiz seçicisi iOS otomatik yakınlaştırma eşiğinin altında değil`, fontSize >= 16, `${fontSize}px`);
      }
      const panelScroll = await analysis.locator('.live-drawer-panel').evaluate((node) => {
        node.scrollTop = node.scrollHeight;
        return { height: node.clientHeight, scroll: node.scrollHeight, top: node.scrollTop };
      });
      check(`${profile.name}: analiz masası içeride kaydırılabilir`, panelScroll.height > 0 && panelScroll.scroll > panelScroll.height && panelScroll.top > 0, JSON.stringify(panelScroll));
      await screenshot(page, `${profile.name}-analysis`);
      await page.keyboard.press('Escape');
      check(`${profile.name}: Escape masayı kapatır; duraklama korunur`, await analysis.count() === 0 && await page.getByRole('button', { name: 'Maça devam et' }).isVisible());

      if (profile.name === 'iphone13-portrait-light') {
        await action(page.getByRole('button', { name: 'Kenar Talimatı' }), profile);
        const touchline = page.getByRole('dialog', { name: 'Kenar Talimatı' });
        const haptics = touchline.getByRole('switch', { name: 'Maç haptikleri' });
        check('Titreşim API’siz ortamda anahtar devre dışı ve önceki tercih korunur', await haptics.isDisabled() && /desteklenmiyor/.test(await haptics.innerText()) && await page.evaluate(() => localStorage.getItem('m26_match_haptics')) === 'off');
        await touchline.getByRole('button', { name: 'Kapat', exact: true }).first().click();
        // Rotate the same live session by changing the viewport and simulated insets.
        const canvasBefore = await page.locator('canvas[aria-label*="Canlı futbol sahası"]').evaluate((node) => { window.__originalPitch = node; return [node.clientWidth, node.clientHeight]; });
        await page.setViewportSize({ width: 844, height: 390 });
        const rotated = { top: 8, right: 47, bottom: 21, left: 47 };
        await applyInsets(page, rotated);
        // Wait for the resize itself: the pre-rotation canvas can already be under 350 px tall.
        await page.waitForFunction((before) => {
          const node = document.querySelector('canvas[aria-label*="Canlı futbol sahası"]');
          return node && node.clientHeight > 0 && node.clientHeight !== before;
        }, canvasBefore[1], { timeout: 30000 });
        const canvasAfter = await page.locator('canvas[aria-label*="Canlı futbol sahası"]').evaluate((node) => ({ same: node === window.__originalPitch, width: node.clientWidth, height: node.clientHeight }));
        const pauseBox = await insideSafe(page.getByRole('button', { name: 'Maça devam et' }), rotated);
        check('Aynı duraklatılmış maç, döndürme simülasyonunda sahayı yeniden boyutlandırır', canvasAfter.same && canvasAfter.width > 0 && canvasAfter.height > 0 && canvasAfter.height !== canvasBefore[1] && pauseBox.ok && await noPageOverflow(page), JSON.stringify({ canvasBefore, canvasAfter, pauseBox }));
        await page.setViewportSize(profile.viewport); await applyInsets(page, profile.insets);
      }

      // Replace the isolated fixture checkpoint with a real finished match and
      // open the interview and report through their production controls.
      await action(page.getByRole('button', { name: 'Maçtan ayrıl' }), profile);
      await page.getByRole('button', { name: 'Maça Devam Et', exact: true }).waitFor();
      // Do not replace another match ID: use the real, confirmed discard first.
      await action(page.getByRole('button', { name: 'Maç kaydını sil ve hazırlığa dön' }), profile);
      await page.getByRole('button', { name: 'Maça Başla', exact: true }).waitFor();
      // Inspect a real card decision at each viewport, not just the empty pitch.
      await page.evaluate(() => window.__liveStore.seedDecision('card'));
      await action(page.getByRole('button', { name: 'Maça Devam Et', exact: true }), profile);
      const card = page.getByRole('dialog', { name: 'Karar Anı' });
      await card.waitFor();
      const cardContinue = card.getByRole('button', { name: 'Devam Et', exact: true });
      await cardContinue.scrollIntoViewIfNeeded();
      const cardContinueBox = await insideSafe(cardContinue, profile.insets);
      const cardCloseBox = await insideSafe(card.getByRole('button', { name: 'Kapat', exact: true }), profile.insets);
      check(`${profile.name}: gerçek kart kararının kontrolleri güvenli alanda`, cardContinueBox.ok && cardContinueBox.height >= 44 && cardCloseBox.ok && cardCloseBox.height >= 44 && await noPageOverflow(page), JSON.stringify({ cardContinueBox, cardCloseBox }));
      await action(cardContinue, profile);
      await card.waitFor({ state: 'hidden' });
      await action(page.getByRole('button', { name: 'Maçtan ayrıl' }), profile);
      await page.getByRole('button', { name: 'Maça Devam Et', exact: true }).waitFor();
      await action(page.getByRole('button', { name: 'Maç kaydını sil ve hazırlığa dön' }), profile);
      await page.getByRole('button', { name: 'Maça Başla', exact: true }).waitFor();
      await page.evaluate(() => window.__liveStore.seedFinishedHealth('card', 'live'));
      await action(page.getByRole('button', { name: 'Maça Devam Et', exact: true }), profile);
      const finish = page.getByRole('button', { name: /Maç Sonu Röportajına Geç/ });
      await finish.waitFor(); await settle(page);
      const finishBox = await insideSafe(finish, profile.insets);
      check(`${profile.name}: son düdük otomatik ilerlemez; röportaj düğmesi erişilebilir`, finishBox.ok && await page.getByTestId('post-match-interview').count() === 0, JSON.stringify(finishBox));
      await action(finish, profile);
      const interview = page.getByTestId('post-match-interview'); await interview.waitFor();
      const cameraBox = await insideSafe(page.getByTestId('cinematic-camera-toggle'), profile.insets);
      const decisions = page.getByTestId('cinematic-decisions');
      const decisionSize = await decisions.boundingBox();
      const decisionScroll = await decisions.evaluate((node) => {
        const { clientHeight: height, scrollHeight: scroll } = node;
        node.scrollTop = scroll;
        const top = node.scrollTop;
        node.scrollTop = 0;
        return { height, scroll, top };
      });
      const minDecisionHeight = profile.viewport.width >= 600 && profile.viewport.height <= 560 ? 150 : 50;
      check(`${profile.name}: röportaj tam alanda ve karar bölümü kaydırılabilir`, cameraBox.ok && !!decisionSize && decisionSize.height >= minDecisionHeight && (decisionScroll.scroll <= decisionScroll.height + 1 || decisionScroll.top > 0) && await noPageOverflow(page), JSON.stringify({ cameraBox, decisionSize, decisionScroll }));
      await screenshot(page, `${profile.name}-interview`);
      const decline = page.getByTestId('decline');
      await decline.scrollIntoViewIfNeeded();
      const declineBox = await insideSafe(decline, profile.insets);
      const option = page.getByTestId('interview-option-0');
      await option.scrollIntoViewIfNeeded();
      const optionBox = await insideSafe(option, profile.insets);
      const reservedFooter = await page.locator('.cinematic-layout__footer').boundingBox();
      check(`${profile.name}: röportaj seçim ve geçiş seçenekleri güvenli alana kaydırılabilir`, declineBox.ok && declineBox.height >= 44 && optionBox.ok && optionBox.height >= 44, JSON.stringify({ declineBox, optionBox }));
      check(`${profile.name}: cevap seçenekleri ayrılmış onay alanına taşmaz`, !!reservedFooter && optionBox.bottom <= reservedFooter.y + 1, JSON.stringify({ optionBox, reservedFooter }));
      // Two real taps/clicks at exactly the same screen location must not also
      // activate the next stage; this is distinct from an intentional tap on
      // the separate footer below. Keyboard-repeat protection is tested in the
      // cinematic suite.
      const optionHit = await option.boundingBox();
      const x = optionHit.x + optionHit.width / 2, y = optionHit.y + optionHit.height / 2;
      if (profile.desktop) await page.mouse.dblclick(x, y);
      else { await page.touchscreen.tap(x, y); await page.touchscreen.tap(x, y); }
      check(`${profile.name}: aynı noktaya çift dokunma röportajı otomatik ilerletmez`, await page.getByTestId('interview-answer').isVisible() && await interview.getAttribute('data-stage') === 'answer' && await page.getByTestId('matchday-report').count() === 0);
      if (profile.name === 'iphone13-portrait-light') {
        // At this size the second answer can occupy the subsequent "change"
        // button's coordinates; a repeated tap must not silently undo it.
        for (const index of [1, 2]) {
          await page.getByTestId('interview-change').focus(); await page.keyboard.press('Enter');
          const other = page.getByTestId(`interview-option-${index}`);
          await other.scrollIntoViewIfNeeded();
          const box = await other.boundingBox();
          const ox = box.x + box.width / 2, oy = box.y + box.height / 2;
          await page.touchscreen.tap(ox, oy); await page.touchscreen.tap(ox, oy);
          check(`Röportajın ${index + 1}. cevabında çift dokunma seçimi geri almaz`, await interview.getAttribute('data-stage') === 'answer' && await page.getByTestId('interview-answer').isVisible());
        }
      }
      const interviewContinue = page.getByTestId('interview-continue');
      await interviewContinue.scrollIntoViewIfNeeded();
      const continueBox = await insideSafe(interviewContinue, profile.insets);
      check(`${profile.name}: röportaj devam düğmesi güvenli alanda ve dokunulabilir`, continueBox.ok && continueBox.height >= 44, JSON.stringify(continueBox));
      // Go to the distinct footer immediately, then repeat the same gesture.
      // The second tap may land on a report save button after the DOM changes;
      // neither the score nor the day may be committed by that repeat.
      const reportsBefore = await page.evaluate(() => window.__liveStore.snapshot().matchReports.length);
      const dayBefore = await page.evaluate(() => window.__liveStore.snapshot().career.day);
      const hit = await interviewContinue.boundingBox();
      const cx = hit.x + hit.width / 2, cy = hit.y + hit.height / 2;
      if (profile.desktop) await page.mouse.dblclick(cx, cy, { delay: 120 });
      else { await page.touchscreen.tap(cx, cy); await page.waitForTimeout(120); await page.touchscreen.tap(cx, cy); }
      await page.getByTestId('matchday-report').waitFor();
      await settle(page);
      const afterRepeat = await page.evaluate(() => ({ reports: window.__liveStore.snapshot().matchReports.length, day: window.__liveStore.snapshot().career.day }));
      check(`${profile.name}: röportajdaki çift dokunma sonucu kaydetmez veya günü ilerletmez`, afterRepeat.reports === reportsBefore && afterRepeat.day === dayBefore, JSON.stringify(afterRepeat));
      const save = page.getByRole('button', { name: 'Sonucu Kaydet — Ana Merkez' });
      const saveBox = await insideSafe(save, profile.insets);
      check(`${profile.name}: sonuç raporu ve kayıt düğmesi güvenli alanda`, saveBox.ok && saveBox.height >= 44 && await noPageOverflow(page), JSON.stringify(saveBox));
      await screenshot(page, `${profile.name}-report`);
      const reportScroll = await page.locator('.matchday-report__scroll').evaluate((node) => {
        node.scrollTop = node.scrollHeight;
        return { height: node.clientHeight, scroll: node.scrollHeight, top: node.scrollTop };
      });
      check(`${profile.name}: rapor içeriğinin sonuna kaydırılabilir`, reportScroll.height > 0 && reportScroll.scroll > reportScroll.height && reportScroll.top > 0, JSON.stringify(reportScroll));
      if (profile.name === 'iphone13-browser-dark-large') {
        // Re-enter the interview, skip it at the right-hand save/day location,
        // and verify that a repeated touch cannot trigger that different action.
        await action(page.getByRole('button', { name: 'Maç ekranına dön' }), profile);
        await action(page.getByRole('button', { name: /Maç Sonu Röportajına Geç/ }), profile);
        const skip = page.getByTestId('decline');
        const skipHit = await skip.boundingBox();
        const sx = skipHit.x + skipHit.width - 30, sy = skipHit.y + skipHit.height / 2;
        await page.touchscreen.tap(sx, sy); await page.waitForTimeout(120); await page.touchscreen.tap(sx, sy);
        await page.getByTestId('matchday-report').waitFor(); await settle(page);
        const afterSkip = await page.evaluate(() => ({ reports: window.__liveStore.snapshot().matchReports.length, day: window.__liveStore.snapshot().career.day, choice: window.__liveStore.snapshot().liveMatchCheckpoint?.view.interviewChoice }));
        check('Röportaj reddindeki çift dokunma da kaydet ve günü bitir eylemine dönüşmez', afterSkip.reports === reportsBefore && afterSkip.day === dayBefore && afterSkip.choice === null, JSON.stringify(afterSkip));
        const freshSave = page.getByRole('button', { name: 'Sonucu Kaydet — Ana Merkez' });
        await freshSave.focus(); await page.keyboard.press('Enter');
        await page.waitForFunction((n) => window.__liveStore.snapshot().matchReports.length === n + 1, reportsBefore);
        const saved = await page.evaluate(() => ({ reports: window.__liveStore.snapshot().matchReports.length, day: window.__liveStore.snapshot().career.day }));
        check('Ayrı ve yeni klavye onayı sonucu bir kez kaydeder; günü ilerletmez', saved.reports === reportsBefore + 1 && saved.day === dayBefore, JSON.stringify(saved));
      }
      check(`${profile.name}: yakalanmamış tarayıcı hatası yok`, errors.length === 0, errors.join(' | '));
    } catch (error) {
      failed++; console.error(`❌ ${profile.name}: ${error?.stack ?? error}`);
      console.error('Son tıklamalar ve ekran:', await page.evaluate(() => ({ clicks: window.__matchdayClicks?.slice(-8), stage: document.querySelector('[data-testid="post-match-interview"]')?.getAttribute('data-stage'), url: location.href, session: { ...sessionStorage }, text: document.body.innerText.slice(0, 1400) })));
    }
    await context.close();
  }

  // Web Audio behavior is tested with a controllable stub; hardware sound and
  // OS-level interruptions still need verification on an actual iPhone.
  {
    const context = await browser.newContext({ ...iphone, viewport: profiles[0].viewport, screen: profiles[0].viewport, locale: 'tr' });
    await context.addInitScript(() => {
      window.__fakeAudio = { created: 0, resumes: 0, last: null, rejectNext: false };
      class FakeAudioContext {
        constructor() { this.state = 'running'; this.currentTime = 0; this.destination = {}; window.__fakeAudio.created++; window.__fakeAudio.last = this; }
        createGain() { return { gain: { value: 0 }, connect() {} }; }
        resume() { window.__fakeAudio.resumes++; if (window.__fakeAudio.rejectNext) { window.__fakeAudio.rejectNext = false; return Promise.reject(new Error('simulated interruption')); } this.state = 'running'; return Promise.resolve(); }
      }
      window.AudioContext = FakeAudioContext;
      window.webkitAudioContext = FakeAudioContext;
    });
    const page = await context.newPage();
    const errors = []; page.on('pageerror', (error) => errors.push(error.message));
    try {
      await page.goto(`${base}/tools/live-resume-fixture.html`); await page.waitForFunction(() => !!window.__liveStore);
      const notice = page.getByRole('button', { name: 'Anladım', exact: true });
      if (await notice.count()) await notice.tap();
      const open = page.getByRole('button', { name: /İlk 11 & Taktiği Düzenle/ });
      await open.tap();
      const first = await page.evaluate(() => ({ created: window.__fakeAudio.created, resumes: window.__fakeAudio.resumes }));
      await page.getByRole('dialog', { name: 'İlk 11 & Taktik' }).getByRole('button', { name: 'Kapat', exact: true }).tap();
      await page.evaluate(() => { window.__fakeAudio.last.state = 'interrupted'; window.__fakeAudio.rejectNext = true; });
      await open.tap();
      await page.getByRole('dialog', { name: 'İlk 11 & Taktik' }).getByRole('button', { name: 'Kapat', exact: true }).tap();
      await open.tap();
      const after = await page.evaluate(() => ({ created: window.__fakeAudio.created, resumes: window.__fakeAudio.resumes, state: window.__fakeAudio.last.state }));
      check('Kesilen Web Audio sonraki dokunuşlarda aynı context ile yeniden denenir', first.created === 1 && after.created === 1 && after.resumes >= 2 && after.state === 'running' && errors.length === 0, JSON.stringify({ first, after, errors }));
    } catch (error) { failed++; console.error(`❌ Web Audio kesilme simülasyonu: ${error?.stack ?? error}`); }
    await context.close();
  }
} finally {
  await browser.close();
  await server.close();
}
console.log(`\n${passed}/${passed + failed} maç günü cihaz-emülasyonu kontrolü geçti (${process.env.HM26_BROWSER === 'webkit' ? 'Playwright WebKit' : 'Chromium'}; fiziksel iOS testi değil).`);
if (failed) process.exitCode = 1;
