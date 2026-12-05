// Real resumed reports, rapid taps across the report -> hub transition, and
// IndexedDB durability. iPhone settings run in Chromium emulation, not iOS.
import { chromium, webkit, devices } from 'playwright';
import { createServer as createNetServer } from 'node:net';
import { createServer as createViteServer } from 'vite';

const socket = createNetServer();
await new Promise((resolve, reject) => { socket.once('error', reject); socket.listen(0, '127.0.0.1', resolve); });
const port = socket.address().port;
await new Promise((resolve) => socket.close(resolve));
const server = await createViteServer({ server: { host: '127.0.0.1', port, strictPort: true }, logLevel: 'silent' });
await server.listen();
const base = `http://127.0.0.1:${port}`;
const engine = process.env.HM26_BROWSER === 'webkit' ? webkit : chromium;
const browser = await engine.launch(engine === chromium
  ? { headless: true, args: ['--no-sandbox'], ...(process.env.HM26_CHROMIUM ? { executablePath: process.env.HM26_CHROMIUM } : {}) }
  : { headless: true });
const { defaultBrowserType: _defaultBrowserType, ...iphone } = devices['iPhone 13'];
const viewport = { width: 390, height: 664 };
const insets = { top: 47, right: 6, bottom: 34, left: 6 };
const mainSave = 'Sonucu Kaydet — Ana Merkez';
const daySave = 'Kaydet ve Günü Bitir →';
const reactStrict = process.env.HM26_REACT_STRICT === '1';
// Test the retry path deliberately without changing the production guard or
// counting the expired tap as evidence of rapid-tap protection.
const forceExpiredSample = process.env.HM26_TEST_EXPIRED_SAMPLE === '1';
let passed = 0, failed = 0;
const check = (name, ok, detail = '') => {
  ok ? passed++ : failed++;
  console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ` | ${detail}` : ''}`);
};
const applyInsets = (page) => page.evaluate((values) => {
  for (const [side, amount] of Object.entries(values)) document.documentElement.style.setProperty(`--m26-safe-${side}`, `${amount}px`);
}, insets);
const waitForHub = (page) => page.locator('nav[aria-label="Ana gezinme"]').waitFor({ timeout: 15000 });
const current = (page) => page.evaluate(() => {
  const save = window.__liveStore.snapshot();
  return { day: save.career.day, reports: save.matchReports.length, checkpoint: !!save.liveMatchCheckpoint, hash: location.hash };
});
const readDurable = async (page, expectedDay, expectedReports) => {
  const deadline = Date.now() + 15000;
  let value;
  do {
    // Wait for the actual async IndexedDB read, not a Promise returned inside
    // waitForFunction (which some Playwright versions treat as merely truthy).
    value = await page.evaluate(async () => {
      const saved = await window.__liveStore.read();
      return saved?.blob ? {
        day: saved.blob.career.day, reports: saved.blob.matchReports.length,
        checkpoint: !!saved.blob.liveMatchCheckpoint,
        playerStats: JSON.stringify(saved.blob.playerStats),
        matchReports: JSON.stringify(saved.blob.matchReports),
      } : null;
    });
    if (value && value.day === expectedDay && value.reports === expectedReports && !value.checkpoint) return value;
    await page.waitForTimeout(80);
  } while (Date.now() < deadline);
  return value;
};
// Expired timing samples are retried only after checking the committed career,
// including its player/report contents, both on disk and after a real reload.
const inspectCommittedSave = async (page, expectedDay, expectedReports, errors) => {
  const snapshot = () => page.evaluate(() => {
    const s = window.__liveStore.snapshot();
    return { day: s.career.day, reports: s.matchReports.length, checkpoint: !!s.liveMatchCheckpoint,
      playerStats: JSON.stringify(s.playerStats), matchReports: JSON.stringify(s.matchReports) };
  });
  const memory = await snapshot();
  const durable = await readDurable(page, expectedDay, expectedReports);
  await page.reload(); await page.waitForFunction(() => !!window.__liveStore);
  const reopened = await snapshot();
  const intact = !!durable && [memory, durable, reopened].every((s) => s.day === expectedDay && s.reports === expectedReports && !s.checkpoint
    && s.playerStats === durable.playerStats && s.matchReports === durable.matchReports) && errors.length === 0;
  const compact = (s) => s && ({ day: s.day, reports: s.reports, checkpoint: s.checkpoint });
  return { intact, memory: compact(memory), durable: compact(durable), reopened: compact(reopened) };
};
const prepare = async () => {
  const context = await browser.newContext({ ...iphone, viewport, screen: viewport, locale: 'tr', reducedMotion: 'reduce' });
  await context.addInitScript(() => {
    Object.defineProperty(navigator, 'vibrate', { configurable: true, writable: true, value: undefined });
    window.__transitionEvents = [];
    document.addEventListener('click', (event) => {
      const button = event.target instanceof Element ? event.target.closest('button') : null;
      const surface = document.querySelector('[data-testid="matchday-report"]') ? 'report'
        : document.querySelector('[data-testid="matchday-finalizing"]') ? 'finalizing'
        : document.querySelector('[data-testid="matchday-prep"]') ? 'prep'
        : document.querySelector('nav[aria-label="Ana gezinme"]') ? 'hub' : 'other';
      const entry = { target: button?.dataset.testid || button?.textContent?.trim().slice(0, 45) || event.target?.textContent?.trim().slice(0, 25),
        surface, detail: event.detail, x: event.clientX, y: event.clientY, time: event.timeStamp, hash: location.hash, prevented: false, settled: false };
      window.__transitionEvents.push(entry);
      // A microtask queued at document capture can run before React's capture
      // handler; inspect cancellation only after the entire dispatch completes.
      setTimeout(() => { entry.prevented = event.defaultPrevented; entry.settled = true; }, 0);
    }, true);
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('dialog', (dialog) => dialog.accept());
  page.setDefaultTimeout(15000);
  await page.goto(`${base}/tools/live-resume-fixture.html${reactStrict ? '?strict=1' : ''}`);
  await page.waitForFunction(() => !!window.__liveStore);
  await applyInsets(page);
  const note = page.getByRole('button', { name: 'Anladım', exact: true });
  if (await note.count()) await note.tap();
  await page.evaluate(() => window.__liveStore.setAppearance('dark', { textSize: 'buyuk', highContrast: true, reduceMotion: true }));
  await page.evaluate(() => window.__liveStore.seedFinishedHealth('card', 'report'));
  const seeded = await page.evaluate(() => window.__liveStore.read());
  if (seeded?.blob?.liveMatchCheckpoint?.view?.phase !== 'report') throw new Error('The report checkpoint was not written to IndexedDB');
  // Reload from the real saved checkpoint, not a fabricated report component.
  await page.reload();
  await page.waitForFunction(() => !!window.__liveStore);
  await applyInsets(page);
  const again = page.getByRole('button', { name: 'Anladım', exact: true });
  if (await again.count()) await again.tap();
  const before = await current(page);
  await page.getByRole('button', { name: 'Maça Devam Et', exact: true }).tap();
  await page.getByTestId('live-checkpoint-status').getByText('Maç ilerlemesi kaydedildi.').waitFor();
  await page.getByTestId('matchday-report').waitFor();
  return { context, page, errors, before };
};
const readyButton = async (page, label) => {
  const button = page.getByRole('button', { name: label, exact: true });
  // Trial action waits for visibility, enabled state and a stable bounding box.
  // Measuring before this was a false zero-delay pass at a transient position.
  await button.tap({ trial: true });
  const box = await button.boundingBox();
  if (!box) throw new Error(`No stable box for ${label}`);
  return { button, x: box.x + box.width / 2, y: box.y + box.height / 2 };
};
const clearEvents = (page) => page.evaluate(() => { window.__transitionEvents = []; });
const events = async (page) => {
  await page.waitForFunction(() => window.__transitionEvents.every((entry) => entry.settled));
  return page.evaluate(() => window.__transitionEvents);
};

try {
  for (const label of [mainSave, daySave]) {
    for (const delay of [0, 150, 380]) {
      // The zero-delay end-day path once advanced twice even with the second
      // touch cancelled. Exercise it repeatedly from independent saved games.
      const repetitions = label === daySave && delay === 0 ? 5 : 1;
      for (let repetition = 1; repetition <= repetitions; repetition++) {
        if (repetitions > 1) console.log(`\n${label}, ${delay} ms: bağımsız kayıt ${repetition}/${repetitions}`);
        // A cold dev-server compile or a stalled browser may deliver the second
        // physical tap after the 600 ms guard has already expired. That is not a
        // valid rapid-tap sample: retry from a clean save, and fail if no valid
        // sample can be obtained rather than claiming the guard was exercised.
        for (let attempt = 1; attempt <= 3; attempt++) {
          let fixture;
          try {
            fixture = await prepare();
            const { page, before, errors } = fixture;
            const { x, y } = await readyButton(page, label);
            await clearEvents(page);
            await page.touchscreen.tap(x, y);
            const first = (await events(page))[0];
            if (!first) throw new Error('The first save tap did not dispatch a click');
            if (forceExpiredSample && label === mainSave && delay === 0 && attempt === 1) {
              // Exercise a genuine expired tap after the result has reached
              // the new screen, then verify the actual saved career below.
              await waitForHub(page);
              await page.waitForTimeout(650);
            }
            if (delay) {
              // Exercise the actual hub/sheet under the second touch rather than a
              // still-disabled report. If the save is slow, report its true timing.
              await waitForHub(page);
              // Rutin maç günü Gün Sonu Özeti açmaz (P1.1); gün sonucu kısa bildirimle görünür.
              if (label === daySave) await page.getByRole('status').filter({ hasText: 'Gün ilerledi' }).waitFor();
              const elapsed = await page.evaluate((at) => performance.now() - at, first.time);
              if (elapsed < delay) await page.waitForTimeout(delay - elapsed);
            }
            await page.touchscreen.tap(x, y);
            await waitForHub(page);
            const expectedDay = before.day + (label === daySave ? 1 : 0);
            await page.waitForFunction(({ reports, day }) => {
              const state = window.__liveStore.snapshot();
              return state.matchReports.length >= reports && state.career.day >= day && !state.liveMatchCheckpoint;
            }, { reports: before.reports + 1, day: expectedDay });
            // Also observe after React's transition effects have had a chance
            // to settle; an extra day must not arrive just after the first save.
            if (label === daySave) await page.waitForTimeout(250);
            const state = await current(page);
            const log = await events(page);
            const second = log[1];
            const elapsed = second && Math.round(second.time - first.time);
            const summaryVisible = await page.getByRole('dialog', { name: 'Gün Sonu Özeti' }).isVisible();
            if (!second || elapsed < 0 || elapsed >= 600) {
              const detail = { elapsed, second, attempt, state, summaryVisible, errors };
              // The expired second touch may deliberately navigate or close a
              // sheet. Retry only if the day/result/checkpoint are correct in
              // memory, IndexedDB, and after a reload; never hide corruption.
              const stateIntact = state.reports === before.reports + 1 && state.day === expectedDay && !state.checkpoint && errors.length === 0;
              if (attempt < 3 && stateIntact) {
                const saved = await inspectCommittedSave(page, expectedDay, before.reports + 1, errors);
                if (forceExpiredSample && label === mainSave && delay === 0 && attempt === 1) {
                  const negativeControl = await inspectCommittedSave(page, expectedDay + 1, before.reports + 1, errors);
                  check('Süre-dışı örnekte yanlış gün beklentisi reddedilir', !negativeControl.intact, JSON.stringify(negativeControl));
                }
                if (saved.intact) {
                  console.warn(`⚠️ ${label}, ${delay} ms: gerçek dokunuş koruma süresi dışında kaldı; IndexedDB ve yeniden açma sağlam, temiz fikstürle yeniden deneniyor | ${JSON.stringify(detail)}`);
                  continue;
                }
                throw new Error(`Geçersiz zamanlamalı denemenin kayıt bütünlüğü bozuldu: ${JSON.stringify({ ...detail, saved })}`);
              }
              throw new Error(`Geçersiz dokunuş zamanlaması veya sonuç durumu: ${JSON.stringify(detail)}`);
            }
            check(`${label}, ${delay} ms: sonuç bir kez işlenir, doğru gün ve Merkez korunur`,
              state.hash === '#hub' && state.reports === before.reports + 1 && state.day === expectedDay && !state.checkpoint && summaryVisible === false,
              JSON.stringify({ state, summaryVisible, elapsed, second }));
            if (delay) check(`${label}, ${delay} ms: ikinci dokunuş yeni ekranda yakalanır`,
              !!second && second.hash === '#hub' && second.prevented && elapsed >= 0 && elapsed < 600,
              JSON.stringify({ elapsed, second }));
            else check(`${label}, sıfır aralık: ara aşamada hazırlık eylemi açılmaz`,
              !!second && second.surface !== 'prep' && (second.surface === 'report' || second.prevented), JSON.stringify(second));
            const durable = await readDurable(page, expectedDay, before.reports + 1);
            check(`${label}, ${delay} ms: sonuç ve gün gerçek IndexedDB yuvasında kalıcı`,
              !!durable && durable.day === expectedDay && durable.reports === before.reports + 1 && !durable.checkpoint,
              JSON.stringify(durable && { day: durable.day, reports: durable.reports, checkpoint: durable.checkpoint }));

            if (label === mainSave && delay === 380 && state.hash === '#hub') {
              const since = await page.evaluate((at) => performance.now() - at, first.time);
              if (since < 700) await page.waitForTimeout(700 - since);
              await page.touchscreen.tap(x, y);
              await page.waitForFunction(() => location.hash === '#squad');
              const last = (await events(page)).at(-1);
              check('Aynı konuma 600 ms sonrasındaki bilinçli dokunuş Kadro’yu açar', last && last.time - first.time >= 600 && locationHash(last) === '#hub' && (await current(page)).hash === '#squad');
            }
            await page.reload(); await page.waitForFunction(() => !!window.__liveStore);
            const after = await page.evaluate(() => {
              const s = window.__liveStore.snapshot();
              return { day: s.career.day, reports: s.matchReports.length, checkpoint: !!s.liveMatchCheckpoint, playerStats: JSON.stringify(s.playerStats), matchReports: JSON.stringify(s.matchReports) };
            });
            check(`${label}, ${delay} ms: yeniden açmada maç ve oyuncu istatistikleri yinelenmez`,
              !!durable && after.day === expectedDay && after.reports === before.reports + 1 && !after.checkpoint && after.playerStats === durable.playerStats && after.matchReports === durable.matchReports && errors.length === 0,
              JSON.stringify({ day: after.day, reports: after.reports, errors }));
            break;
          } catch (error) { failed++; console.error(`❌ Kayıt geçişi (${label}, ${delay} ms): ${error?.stack ?? error}`); break; }
          finally { await fixture?.context.close(); }
        }
      }
    }
  }

  // A different target remains available immediately; do not turn protection
  // into an indiscriminate timeout over the whole interface.
  for (let attempt = 1; attempt <= 3; attempt++) {
    let fixture;
    try {
      fixture = await prepare(); const { page, before, errors } = fixture;
      const save = await readyButton(page, mainSave); await clearEvents(page);
      await page.touchscreen.tap(save.x, save.y); await waitForHub(page);
      await page.getByRole('button', { name: 'Piyasa', exact: true }).tap();
      await page.waitForFunction(() => location.hash === '#market');
      const log = await events(page), state = await current(page);
      const delta = log[1]?.time - log[0]?.time;
      const correct = state.hash === '#market' && state.day === before.day && state.reports === before.reports + 1 && errors.length === 0;
      if (correct && delta >= 600 && attempt < 3) {
        console.warn(`⚠️ Farklı konum: ${delta.toFixed(1)} ms koruma penceresi dışında; temiz kayıtla tekrar ${attempt}/3`);
        continue;
      }
      check('Farklı konumdaki bilinçli dokunuş beklemeden Piyasa’yı açar', delta >= 0 && delta < 600 && correct, JSON.stringify({ delta, log, state, errors }));
      break;
    } catch (error) { failed++; console.error(`❌ Farklı konum: ${error?.stack ?? error}`); break; }
    finally { await fixture?.context.close(); }
  }

  // A coordinate-free keyboard action must not be mistaken for a repeat of a
  // pointer. Test it before the 600 ms pointer window expires.
  for (let attempt = 1; attempt <= 3; attempt++) {
    let fixture;
    try {
      fixture = await prepare(); const { page, before, errors } = fixture;
      const save = await readyButton(page, mainSave); await clearEvents(page);
      await page.touchscreen.tap(save.x, save.y); await waitForHub(page);
      await page.getByRole('button', { name: 'Kadro', exact: true }).focus();
      await page.keyboard.press('Enter');
      await page.waitForFunction(() => location.hash === '#squad');
      const log = await events(page), state = await current(page);
      const delta = log[1]?.time - log[0]?.time;
      const correct = log[1]?.detail === 0 && state.hash === '#squad' && state.day === before.day && errors.length === 0;
      if (correct && delta >= 600 && attempt < 3) {
        console.warn(`⚠️ Dokunma → klavye: ${delta.toFixed(1)} ms koruma penceresi dışında; temiz kayıtla tekrar ${attempt}/3`);
        continue;
      }
      check('Dokunmayla kayıttan sonraki yeni klavye onayı anında çalışır', delta >= 0 && delta < 600 && correct, JSON.stringify({ delta, log, state, errors }));
      break;
    } catch (error) { failed++; console.error(`❌ Dokunma → klavye: ${error?.stack ?? error}`); break; }
    finally { await fixture?.context.close(); }
  }

  // Browser Back is itself a deliberate new navigation. Give a subsequent
  // synthetic click a controlled timestamp within the old pointer window so
  // this proves the old guard was cleared rather than merely timing out.
  {
    let fixture;
    try {
      fixture = await prepare(); const { page, before, errors } = fixture;
      const save = await readyButton(page, mainSave); await clearEvents(page);
      await page.touchscreen.tap(save.x, save.y); await waitForHub(page);
      const first = (await events(page))[0];
      await page.goBack();
      await page.getByTestId('matchday-prep').waitFor();
      const prevented = await page.getByTestId('matchday-prep').evaluate((node, data) => {
        const event = new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1, clientX: data.x, clientY: data.y });
        Object.defineProperty(event, 'timeStamp', { value: data.at + 100 });
        node.dispatchEvent(event); return event.defaultPrevented;
      }, { x: save.x, y: save.y, at: first.time });
      const state = await current(page);
      check('Tarayıcı geri işlemi eski dokunma korumasını temizler', !prevented && state.hash === '#matchPrep' && state.day === before.day && state.reports === before.reports + 1 && errors.length === 0, JSON.stringify({ prevented, state, errors }));
    } catch (error) { failed++; console.error(`❌ Tarayıcı geri: ${error?.stack ?? error}`); }
    finally { await fixture?.context.close(); }
  }

  for (const label of [mainSave, daySave]) {
    let fixture;
    try {
      fixture = await prepare(); const { page, before, errors } = fixture;
      const { button } = await readyButton(page, label); await clearEvents(page);
      const freshKey = label === daySave ? 'Space' : 'Enter';
      await button.focus(); await page.keyboard.press(freshKey); await waitForHub(page);
      // Olaysız gün modal açmaz (P1.1): özet varsa onun Tamam düğmesi, yoksa ana ekranın düğmesi korunur.
      const summaryOk = page.getByRole('dialog', { name: 'Gün Sonu Özeti' }).getByRole('button', { name: 'Tamam', exact: true });
      const hasSummary = label === daySave && await summaryOk.waitFor({ state: 'visible', timeout: 1500 }).then(() => true, () => false);
      const target = hasSummary ? summaryOk : page.getByRole('button', { name: 'Kadro', exact: true });
      await target.focus();
      const heldBlocked = await target.evaluate((node) => ['Enter', ' '].every((key) => {
        const event = new KeyboardEvent('keydown', { key, repeat: true, bubbles: true, cancelable: true });
        node.dispatchEvent(event); return event.defaultPrevented;
      }));
      const beforeFresh = await current(page);
      await page.keyboard.press(freshKey);
      if (hasSummary) await page.getByRole('dialog', { name: 'Gün Sonu Özeti' }).waitFor({ state: 'hidden' });
      else await page.waitForFunction(() => location.hash === '#squad');
      const state = await current(page), log = await events(page);
      const expectedDay = before.day + (label === daySave ? 1 : 0);
      check(`${label}: basılı Enter/Boşluk engellenir, yeni tuş gecikmeden çalışır`, heldBlocked && beforeFresh.hash === '#hub' && state.day === expectedDay && state.reports === before.reports + 1 && (hasSummary ? state.hash === '#hub' : state.hash === '#squad') && log[0]?.detail === 0 && errors.length === 0, JSON.stringify({ heldBlocked, freshKey, state, log, errors }));
    } catch (error) { failed++; console.error(`❌ Klavye (${label}): ${error?.stack ?? error}`); }
    finally { await fixture?.context.close(); }
  }
} finally {
  await browser.close();
  await server.close();
}
console.log(`\n${passed}/${passed + failed} maç raporu geçişi kontrolü geçti (${engine === webkit ? 'Playwright WebKit' : 'Chromium'}${reactStrict ? ', React StrictMode' : ''}; fiziksel iOS testi değil).`);
if (failed) process.exitCode = 1;

function locationHash(entry) { return entry?.hash; }
