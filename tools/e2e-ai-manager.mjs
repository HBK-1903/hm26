// Focused decision-support checks using the real React UI, IndexedDB and
// replayable engine sessions. Chromium iPhone emulation is not iOS Safari.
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
async function openDesk(page) {
  await page.getByRole('tab', { name: 'Oyuncu Değişikliği' }).tap();
  const drawer = page.getByRole('dialog', { name: 'Oyuncu Değişikliği' });
  await drawer.waitFor(); return drawer;
}
// Scroll each bench option into the usable part of the drawer, then use the
// same touch action as a player. Sticky controls must not cover the last row.
async function selectEntireBench(drawer, safe) {
  const options = drawer.locator('[data-sub-in-id]');
  const count = await options.count();
  const failures = [];
  for (let i = 0; i < count; i++) {
    const option = options.nth(i);
    const id = await option.getAttribute('data-sub-in-id');
    await option.evaluate((node) => node.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' }));
    const hit = await option.evaluate((node) => {
      const r = node.getBoundingClientRect();
      const target = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2);
      return { receivesTouch: !!target && (target === node || node.contains(target)), x: r.x, y: r.y, width: r.width, height: r.height };
    });
    try {
      await option.tap({ timeout: 3000 });
      if (!hit.receivesTouch || await option.getAttribute('aria-pressed') !== 'true') failures.push({ id, ...hit });
    } catch (error) { failures.push({ id, ...hit, error: String(error).split('\n')[0] }); }
  }
  const action = await safeAction(drawer.getByRole('button', { name: 'Onayla', exact: true }), safe);
  return { count, failures, action };
}
async function model(page) {
  return page.evaluate(async () => {
    const { restoreLiveCheckpoint } = await import('/src/engine/liveCheckpoint.ts');
    const checkpoint = window.__liveStore.snapshot().liveMatchCheckpoint;
    const side = checkpoint.input.userSide;
    const clubId = side === 'home' ? checkpoint.fixture.homeId : checkpoint.fixture.awayId;
    const session = restoreLiveCheckpoint(checkpoint, checkpoint.seasonNo, clubId, checkpoint.fixture.day);
    return { minute: session.getMinute(), step: session.getStepCount(), subs: session.subsLeft(side), windows: session.windowsLeft(side),
      slots: session.getSlots(side).map((slot) => slot.player.id), coreEvents: session.getCoreEvents().filter((event) => event.type === 'SUBSTITUTION' && event.side === side) };
  });
}
async function progressOne(page, step) {
  await page.getByRole('button', { name: '1 kat hız' }).tap();
  await page.getByRole('button', { name: 'Maça devam et', exact: true }).tap();
  await page.waitForFunction((previous) => window.__liveStore.snapshot().liveMatchCheckpoint?.step > previous, step, { timeout: 12000, polling: 50 });
  const stopped = () => page.waitForFunction(() => window.__liveStore.snapshot().liveMatchCheckpoint?.view.paused || !!document.querySelector('.live-finish button'), null, { timeout: 5000 });
  const pause = page.getByRole('button', { name: 'Maçı duraklat', exact: true });
  if (await pause.count()) {
    // A real card, injury, or the final whistle can arrive between the
    // snapshot and the tap, already stopping the match for the manager.
    try { await pause.tap({ timeout: 1500 }); } catch { await stopped(); }
  }
  await stopped();
  return acknowledged(page);
}

try {
  // A real injury asks for a decision; selecting advice never executes it.
  {
    const { context, page, errors } = await setup();
    try {
      const seed = await page.evaluate(() => window.__liveStore.seedDecision('injury'));
      await resume(page);
      const injury = page.getByRole('dialog', { name: 'Sakatlık Kararı' });
      await injury.getByRole('button', { name: /Oyuncuyu hemen değiştir/ }).tap();
      let drawer = page.getByRole('dialog', { name: 'Oyuncu Değişikliği' });
      await drawer.waitFor();
      let suggestion = drawer.getByTestId('sub-ai-suggestion');
      await suggestion.waitFor();
      const recommendation = { out: await suggestion.getAttribute('data-out-player-id'), incoming: await suggestion.getAttribute('data-in-player-id'), text: await suggestion.innerText() };
      check('Gerçek sakatlıkta öneri neden ve profil farklarıyla açıklanır', recommendation.out === seed.decision.playerId && /Sakatlık/.test(recommendation.text) && /hücum/i.test(recommendation.text) && /savunma/i.test(recommendation.text));
      const confirm = drawer.getByRole('button', { name: 'Onayla', exact: true });
      check('Seçim yapılmadan onay devre dışıdır', await confirm.isDisabled());
      const portraitSafe = { top: 47, bottom: 34, left: 6, right: 6 };
      const portraitAction = await safeAction(confirm, portraitSafe);
      check('iPhone dikey görünümünde onay kaydırmadan güvenli alandadır', portraitAction.ok, JSON.stringify(portraitAction));
      if (shots) await page.screenshot({ path: `${shots}/injury-suggestion.png` });
      const portraitBench = await selectEntireBench(drawer, portraitSafe);
      check('Dikey görünümde tüm yedekler kaydırılarak tek tek seçilir; onay erişilebilir kalır', portraitBench.count > 0 && portraitBench.failures.length === 0 && portraitBench.action.ok && subCommands(await cp(page)).length === 0, JSON.stringify(portraitBench));
      await page.setViewportSize({ width: 844, height: 390 });
      await page.evaluate(() => {
        document.documentElement.style.setProperty('--m26-safe-top', '8px'); document.documentElement.style.setProperty('--m26-safe-bottom', '21px');
        document.documentElement.style.setProperty('--m26-safe-left', '47px'); document.documentElement.style.setProperty('--m26-safe-right', '47px');
      });
      await drawer.locator('.match-drawer__content').evaluate((node) => { node.scrollTop = 0; });
      const landscapeSafe = { top: 8, bottom: 21, left: 47, right: 47 };
      const landscapeAction = await safeAction(confirm, landscapeSafe);
      check('iPhone yatay görünümünde de onay güvenli alanda kalır', landscapeAction.ok && await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), JSON.stringify(landscapeAction));
      if (shots) await page.screenshot({ path: `${shots}/injury-suggestion-landscape.png` });
      const landscapeBench = await selectEntireBench(drawer, landscapeSafe);
      check('Yatay görünümde tüm yedekler kaydırılarak tek tek seçilir; onay erişilebilir kalır', landscapeBench.count === portraitBench.count && landscapeBench.count > 0 && landscapeBench.failures.length === 0 && landscapeBench.action.ok && subCommands(await cp(page)).length === 0, JSON.stringify(landscapeBench));
      await page.setViewportSize({ width: 390, height: 844 });
      await page.evaluate(() => {
        document.documentElement.style.setProperty('--m26-safe-top', '47px'); document.documentElement.style.setProperty('--m26-safe-bottom', '34px');
        document.documentElement.style.setProperty('--m26-safe-left', '6px'); document.documentElement.style.setProperty('--m26-safe-right', '6px');
      });
      await suggestion.tap();
      const outButton = drawer.locator(`[data-sub-out-id="${recommendation.out}"]`);
      const inButton = drawer.locator(`[data-sub-in-id="${recommendation.incoming}"]`);
      check('Öneriye dokunmak yalnız doğru iki oyuncuyu seçer', await outButton.getAttribute('aria-pressed') === 'true' && await inButton.getAttribute('aria-pressed') === 'true' && await drawer.getByRole('button', { name: 'Onayla', exact: true }).isEnabled() && subCommands(await cp(page)).length === 0);
      check('Sakat oyuncu ve tam adı erişilebilir seçim etiketinde belirtilir', /sakat/i.test(await outButton.getAttribute('aria-label')) && (await outButton.getAttribute('aria-label')).includes(seed.decision.text.split('Sakatlık: ')[1].split(' oyuna')[0]));
      // Use a selector exclusion instead of relying on abbreviated surnames.
      const others = drawer.locator(`[data-sub-in-id]:not([data-sub-in-id="${recommendation.incoming}"])`);
      const alternateId = await others.first().getAttribute('data-sub-in-id');
      await others.first().tap();
      check('Kullanıcı öneriyi kendi seçimiyle değiştirebilir', !!alternateId && await others.first().getAttribute('aria-pressed') === 'true' && await inButton.getAttribute('aria-pressed') === 'false' && subCommands(await cp(page)).length === 0);
      await drawer.getByRole('button', { name: 'İptal', exact: true }).tap();
      await drawer.waitFor({ state: 'hidden' });
      const cancelled = await acknowledged(page);
      check('İptal komut veya değişiklik hakkı tüketmez; sakatlık kararı duraklı kalır', subCommands(cancelled).length === 0 && cancelled.view.paused && cancelled.view.decision?.playerId === seed.decision.playerId && await injury.isVisible() && (await model(page)).subs === 5);
      await injury.getByRole('button', { name: /Oyuncuyu hemen değiştir/ }).tap();
      drawer = page.getByRole('dialog', { name: 'Oyuncu Değişikliği' }); suggestion = drawer.getByTestId('sub-ai-suggestion'); await suggestion.tap();
      await drawer.getByRole('button', { name: 'Onayla', exact: true }).tap();
      const queued = await acknowledged(page);
      const requests = subCommands(queued);
      check('Açık onay yalnız önerilen çifti bir kez sıraya alır', requests.length === 1 && requests[0].payload.outId === recommendation.out && requests[0].payload.inId === recommendation.incoming && queued.view.paused);
      const beforeModel = await model(page);
      check('Sıradaki değişiklik henüz sahaya uygulanmamıştır', beforeModel.slots.includes(recommendation.out) && !beforeModel.slots.includes(recommendation.incoming) && beforeModel.subs === 5);
      drawer = await openDesk(page);
      const nextSuggestion = drawer.getByTestId('sub-ai-suggestion');
      const nextPair = await nextSuggestion.count() ? [await nextSuggestion.getAttribute('data-out-player-id'), await nextSuggestion.getAttribute('data-in-player-id')] : [];
      check('Bekleyen oyuncular ikinci kez önerilmez', !nextPair.includes(recommendation.out) && !nextPair.includes(recommendation.incoming));
      await drawer.getByRole('button', { name: 'İptal', exact: true }).tap();
      const beforeReload = await acknowledged(page);
      await page.reload(); await page.waitForFunction(() => !!window.__liveStore); await resume(page);
      const restored = await acknowledged(page);
      check('Bekleyen onay ve duraklama yenilemede kaybolmaz', restored.commandHash === beforeReload.commandHash && restored.stateHash === beforeReload.stateHash && restored.view.paused && subCommands(restored).length === 1);
      const advanced = await progressOne(page, restored.step);
      const after = await model(page);
      check('Devam komutundan sonra seçilen oyuncu gerçekten sahaya girer', advanced.step > restored.step && after.slots.includes(recommendation.incoming) && !after.slots.includes(recommendation.out) && after.subs === 4 && after.coreEvents.some((event) => event.playerOutId === recommendation.out && event.playerInId === recommendation.incoming));
      check('Öneri akışında yakalanmamış tarayıcı hatası veya yatay taşma yok', errors.length === 0 && await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), errors.join(' | '));
    } catch (error) { failed++; console.error(`❌ Öneri akışı: ${error?.stack ?? error}`); }
    await context.close();
  }

  // The existing setting disables the card, not manual substitutions.
  {
    const { context, page, errors } = await setup();
    try {
      await page.evaluate(() => window.__liveStore.setAppearance('light', { suggestions: false }));
      await page.waitForFunction(() => window.__liveStore.snapshot().career.settings.suggestions === false);
      await page.evaluate(() => window.__liveStore.seedDecision('injury'));
      await resume(page);
      await page.getByRole('dialog', { name: 'Sakatlık Kararı' }).getByRole('button', { name: /Oyuncuyu hemen değiştir/ }).tap();
      const drawer = page.getByRole('dialog', { name: 'Oyuncu Değişikliği' }); await drawer.waitFor();
      check('Öneri ayarı kapalıyken öneri kartı gösterilmez', await drawer.getByTestId('sub-ai-suggestion').count() === 0 && await drawer.getByText(/belirgin bir uygun öneri yok/).count() === 0);
      await drawer.locator('[data-sub-out-id]').nth(1).tap();
      await drawer.locator('[data-sub-in-id]').first().tap();
      const enabled = await drawer.getByRole('button', { name: 'Onayla', exact: true }).isEnabled();
      await drawer.getByRole('button', { name: 'Onayla', exact: true }).tap();
      check('Öneriler kapalıyken elle seçim ve onay çalışır', enabled && subCommands(await acknowledged(page)).length === 1 && errors.length === 0, errors.join(' | '));
    } catch (error) { failed++; console.error(`❌ Öneri ayarı: ${error?.stack ?? error}`); }
    await context.close();
  }

  // Exercise the real UI at an open last opportunity, an exhausted window,
  // and half-time; the fixtures are built through normal engine commands.
  for (const kind of ['current', 'closed', 'halftime']) {
    const { context, page, errors } = await setup();
    try {
      const seeded = await page.evaluate((value) => window.__liveStore.seedSubWindows(value), kind);
      const initial = await resume(page);
      const initialModel = await model(page);
      const drawer = await openDesk(page);
      check(`${kind}: üç gerçek değişiklikten sonra durak sayısı sıfırdır`, initialModel.subs === 2 && initialModel.windows === 0 && subCommands(initial).length === 3, `tohum=${seeded.seed}, dk=${seeded.minute}`);
      await drawer.locator(`[data-sub-out-id="${seeded.outId}"]`).tap();
      await drawer.locator(`[data-sub-in-id="${seeded.inId}"]`).tap();
      const confirm = drawer.getByRole('button', { name: 'Onayla', exact: true });
      if (kind === 'closed') {
        check('Yeni durak açma hakkı kalmadığında seçilen değişiklik onaylanamaz', await confirm.isDisabled() && await drawer.getByTestId('sub-ai-suggestion').count() === 0 && subCommands(await cp(page)).length === 3);
      } else {
        check(`${kind}: mevcut fırsatta onay erişilebilirdir`, await confirm.isEnabled() && await drawer.getByText(/Bu anda değişiklik yapılabilir/).isVisible());
        await confirm.tap();
        const pending = await acknowledged(page);
        const request = subCommands(pending).at(-1);
        check(`${kind}: doğru oyuncular kullanıcı onayıyla sıraya girer`, subCommands(pending).length === 4 && request.payload.outId === seeded.outId && request.payload.inId === seeded.inId && request.payload.halfTime === (kind === 'halftime'));
        await progressOne(page, pending.step);
        const after = await model(page);
        check(`${kind}: gerçek canlı maçta oyuncu değişir ve yeni durak harcanmaz`, after.minute > seeded.minute && after.slots.includes(seeded.inId) && !after.slots.includes(seeded.outId) && after.subs === 1 && after.windows === 0 && after.coreEvents.some((event) => event.playerOutId === seeded.outId && event.playerInId === seeded.inId));
      }
      check(`${kind}: tarayıcı hatası yok`, errors.length === 0, errors.join(' | '));
    } catch (error) { failed++; console.error(`❌ Değişiklik durağı (${kind}): ${error?.stack ?? error}`); }
    await context.close();
  }
} finally {
  await browser.close();
  await server.close();
}
console.log(`\n${passed}/${passed + failed} AI menajeri Chromium kontrolü geçti.`);
if (failed) process.exitCode = 1;
