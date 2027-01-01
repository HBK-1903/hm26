// Real React UI + IndexedDB + deterministic production match replay.
// Chromium mobile-size emulation is not a physical iOS/Safari test.
import { chromium } from 'playwright';
import { createServer as createNetServer } from 'node:net';
import { createServer as createViteServer } from 'vite';

const probe = createNetServer();
await new Promise((resolve, reject) => { probe.once('error', reject); probe.listen(0, '127.0.0.1', resolve); });
const port = probe.address().port;
await new Promise((resolve) => probe.close(resolve));
const server = await createViteServer({ server: { host: '127.0.0.1', port, strictPort: true }, logLevel: 'silent' });
await server.listen();
const base = `http://127.0.0.1:${port}`;
const browser = await chromium.launch({ ...(process.env.HM26_CHROMIUM ? { executablePath: process.env.HM26_CHROMIUM } : {}), headless: true, args: ['--no-sandbox'] });
let passed = 0, failed = 0;
const check = (name, ok, detail = '') => { ok ? passed++ : failed++; console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ` | ${detail}` : ''}`); };
const commands = (cp, type) => cp.commands.filter((command) => command.type === type);
async function setup() {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'tr', reducedMotion: 'reduce' });
  const page = await context.newPage(); page.setDefaultTimeout(12000); page.setDefaultNavigationTimeout(45000);
  const errors = []; page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(`${base}/tools/live-resume-fixture.html`);
  await page.waitForFunction(() => !!window.__liveStore);
  const notice = page.getByRole('button', { name: 'Anladım', exact: true });
  if (await notice.count()) await notice.click();
  return { context, page, errors };
}
async function acknowledged(page) {
  const deadline = Date.now() + 15000;
  let detail;
  while (Date.now() < deadline) {
    const result = await page.evaluate(async () => {
      const before = window.__liveStore?.snapshot().liveMatchCheckpoint;
      const saved = await window.__liveStore?.read();
      const after = window.__liveStore?.snapshot().liveMatchCheckpoint;
      const status = document.querySelector('[data-testid="live-checkpoint-status"]')?.textContent ?? '';
      return { checkpoint: before && after && before.checksum === after.checksum && saved?.blob?.liveMatchCheckpoint?.checksum === after.checksum && status.includes('kaydedildi') ? after : null,
        detail: { before: before?.checksum, after: after?.checksum, saved: saved?.blob?.liveMatchCheckpoint?.checksum, status } };
    });
    if (result.checkpoint) return result.checkpoint;
    detail = result.detail;
    await page.waitForTimeout(50);
  }
  throw new Error(`Canlı kayıt onaylanmadı: ${JSON.stringify(detail)}`);
}
async function resume(page) {
  await page.getByRole('button', { name: 'Maça Devam Et', exact: true }).click();
  await page.getByRole('timer').waitFor();
  return acknowledged(page);
}
async function reloadResume(page) {
  await page.reload(); await page.waitForFunction(() => !!window.__liveStore); return resume(page);
}
async function openDesk(page) {
  await page.getByRole('tab', { name: 'Oyuncu Değişikliği' }).click();
  const dialog = page.getByRole('dialog', { name: 'Oyuncu Değişikliği' }); await dialog.waitFor(); return dialog;
}
const injury = (page) => page.getByRole('dialog', { name: 'Sakatlık Kararı' });
async function pickerFromInjury(page) {
  await injury(page).getByRole('button', { name: /Oyuncuyu hemen değiştir/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Oyuncu Değişikliği' }); await dialog.waitFor(); return dialog;
}
async function model(page) {
  return page.evaluate(async () => {
    const cp = window.__liveStore.snapshot().liveMatchCheckpoint;
    const { restoreLiveCheckpoint } = await import('/src/engine/liveCheckpoint.ts');
    const side = cp.input.userSide, club = side === 'home' ? cp.fixture.homeId : cp.fixture.awayId;
    const session = restoreLiveCheckpoint(cp, cp.seasonNo, club, cp.fixture.day);
    return { step: session.getStepCount(), subs: session.subsLeft(side), windows: session.windowsLeft(side), pending: session.getPendingSubstitutions(side),
      awaiting: session.getInjuriesAwaitingDecision(side), slots: session.getSlots(side).map((slot) => ({ id: slot.player.id, injured: !!slot.injured, fitness: slot.liveFitness })),
      events: session.getCoreEvents().filter((event) => event.type === 'SUBSTITUTION' && event.side === side) };
  });
}
async function advanceOne(page, step) {
  await page.getByRole('button', { name: '1 kat hız' }).click();
  await page.getByRole('button', { name: 'Maça devam et', exact: true }).click();
  await page.waitForFunction((previous) => window.__liveStore.snapshot().liveMatchCheckpoint?.step > previous, step, { timeout: 15000, polling: 50 });
  const pause = page.getByRole('button', { name: 'Maçı duraklat', exact: true });
  if (await pause.count()) {
    try { await pause.click({ timeout: 1500 }); } catch { /* another real decision may already have paused */ }
  }
  return acknowledged(page);
}
// Tur 151: the injury decision sheet (treatment / substitution desk inside the injury sheet) was removed.
// The engine default (wait) answers injuries now; these scenarios exercised the removed sheet and are retired.
const RETIRED = [
  /^Sakatlık iptali/, /^Farklı oyuncu değişikliği$/, /^Sakat oyuncunun değişmesi$/, /^Eski kayıp sakatlık/,
  /^Birden fazla eski sakatlık/, /^Eski sakatlık başka/, /^Eski karar ve tamamlanmış/, /^Eski oyuncu kimliği eksik/,
];
async function scenario(name, fn) {
  if (process.env.HM26_SUB_SCENARIO && !name.includes(process.env.HM26_SUB_SCENARIO)) return;
  if (RETIRED.some((pattern) => pattern.test(name))) { console.log(`⏭ EMEKLİ (Tur 151): ${name}`); return; }
  const setupResult = await setup();
  try { await fn(setupResult.page); check(`${name}: yakalanmamış tarayıcı hatası yok`, setupResult.errors.length === 0, setupResult.errors.join(' | ')); }
  catch (error) { failed++; console.error(`❌ ${name}: ${error?.stack ?? error}`); }
  finally { await setupResult.context.close(); }
}

try {
  await scenario('Sakatlık iptali ve yeniden yükleme', async (page) => {
    const seeded = await page.evaluate(() => window.__liveStore.seedDecision('injury'));
    await resume(page); await injury(page).waitFor();
    let drawer = await pickerFromInjury(page);
    const nested = await acknowledged(page);
    check('Sakatlık kararı, açık iç seçimle birlikte IndexedDB’ye yazılır', nested.view.showSubPicker && nested.view.decision?.playerId === seeded.decision.playerId && nested.view.paused && commands(nested, 'SUB_REQUEST').length === 0);
    await reloadResume(page); drawer = page.getByRole('dialog', { name: 'Oyuncu Değişikliği' }); await drawer.waitFor();
    check('Yenileme iç seçim ekranını ve arkasındaki kararı korur', (await acknowledged(page)).view.decision?.playerId === seeded.decision.playerId && !(await injury(page).count()));
    await drawer.getByRole('button', { name: 'İptal', exact: true }).click();
    await injury(page).waitFor(); const cancelled = await acknowledged(page);
    await page.waitForTimeout(400); const stationary = await acknowledged(page);
    check('İptal ana sakatlık kararına döner; maç ilerlemez ve komut verilmez', stationary.step === cancelled.step && cancelled.view.paused && cancelled.view.decision?.playerId === seeded.decision.playerId && commands(cancelled, 'SUB_REQUEST').length === 0 && commands(cancelled, 'WAIT_INJURED').length === 0);
    await page.keyboard.press('Escape'); await page.mouse.click(5, 5);
    const notDismissed = await acknowledged(page);
    check('Escape, arka plan ve genel kapatma tedavi seçimi yapmaz; karar açık kalır', await injury(page).isVisible() && await injury(page).getByRole('button', { name: 'Kapat', exact: true }).count() === 0 && notDismissed.step === cancelled.step && notDismissed.view.decision?.playerId === seeded.decision.playerId && commands(notDismissed, 'WAIT_INJURED').length === 0);
    await reloadResume(page); await injury(page).waitFor();
    // Exercise a transient engine rejection: the UI must report it without
    // pretending a treatment decision succeeded or erasing the prompt.
    await page.evaluate(async () => {
      const { MatchSession } = await import('/src/engine/session.ts');
      const original = MatchSession.prototype.waitForInjuredPlayer;
      MatchSession.prototype.waitForInjuredPlayer = function (...args) { MatchSession.prototype.waitForInjuredPlayer = original; return false; };
    });
    await injury(page).getByRole('button', { name: /Dönüşünü bekle/ }).click();
    const rejected = await acknowledged(page);
    check('Tedavi reddi açıklanır; karar ve duraklama korunur, komut yazılmaz', /Tedavi kararı alınamadı/.test(await injury(page).getByRole('alert').innerText()) && rejected.view.paused && rejected.view.decision?.playerId === seeded.decision.playerId && commands(rejected, 'WAIT_INJURED').length === 0);
    await reloadResume(page); await injury(page).waitFor();
    await injury(page).getByRole('button', { name: /Dönüşünü bekle/ }).click();
    const waited = await acknowledged(page);
    check('Kullanıcının tedavi seçimi tam bir kez komut olarak kaydedilir', commands(waited, 'WAIT_INJURED').length === 1 && commands(waited, 'WAIT_INJURED')[0].payload.playerId === seeded.decision.playerId && !waited.view.decision);
    await reloadResume(page);
    check('Tedavi seçimi yenilemede tekrar sorulmaz ve bekleyen sakatlık sayılmaz', !(await injury(page).count()) && !(await model(page)).awaiting.includes(seeded.decision.playerId));
  });

  await scenario('Farklı oyuncu değişikliği', async (page) => {
    const seeded = await page.evaluate(() => window.__liveStore.seedDecision('injury'));
    await resume(page); const drawer = await pickerFromInjury(page);
    const other = drawer.locator(`[data-sub-out-id]:not([data-sub-out-id="${seeded.decision.playerId}"])`).first();
    const otherId = await other.getAttribute('data-sub-out-id');
    await other.click(); await drawer.locator('[data-sub-in-id]').first().click(); await drawer.getByRole('button', { name: 'Onayla', exact: true }).click();
    await injury(page).waitFor(); const saved = await acknowledged(page);
    check('Başka oyuncunun onayı kabul edilir ama sakatlık kararı çözülmez', commands(saved, 'SUB_REQUEST').length === 1 && commands(saved, 'SUB_REQUEST')[0].payload.outId === otherId && saved.view.decision?.playerId === seeded.decision.playerId && saved.view.paused);
    await reloadResume(page); await injury(page).waitFor();
    await injury(page).getByRole('button', { name: /Dönüşünü bekle/ }).click();
    const decided = await acknowledged(page);
    check('İlgisiz değişiklikten sonra kullanıcı ayrıca tedaviyi seçebilir', commands(decided, 'SUB_REQUEST').length === 1 && commands(decided, 'WAIT_INJURED').length === 1 && commands(decided, 'WAIT_INJURED')[0].payload.playerId === seeded.decision.playerId);
  });

  await scenario('Sakat oyuncunun değişmesi', async (page) => {
    const seeded = await page.evaluate(() => window.__liveStore.seedDecision('injury'));
    await resume(page); const drawer = await pickerFromInjury(page);
    await drawer.locator(`[data-sub-out-id="${seeded.decision.playerId}"]`).click();
    const incoming = drawer.locator('[data-sub-in-id]:not([disabled])').first();
    const inId = await incoming.getAttribute('data-sub-in-id');
    await incoming.click(); await drawer.getByRole('button', { name: 'Onayla', exact: true }).click();
    const queued = await acknowledged(page);
    check('Sakat oyuncunun kabul edilen değişikliği yalnız o kararı çözer', !queued.view.decision && commands(queued, 'SUB_REQUEST').length === 1 && commands(queued, 'SUB_REQUEST')[0].payload.outId === seeded.decision.playerId && commands(queued, 'SUB_REQUEST')[0].payload.inId === inId && commands(queued, 'WAIT_INJURED').length === 0 && !(await model(page)).awaiting.includes(seeded.decision.playerId));
    await reloadResume(page); const restored = await acknowledged(page);
    await advanceOne(page, restored.step); const after = await model(page);
    check('Onaylı sakat değişikliği yeniden yükleme ve sonraki sınırda uygulanır', !restored.view.decision && after.events.some((event) => event.playerOutId === seeded.decision.playerId && event.playerInId === inId) && !after.slots.some((slot) => slot.id === seeded.decision.playerId));
  });

  await scenario('Eski kayıp sakatlık kararı', async (page) => {
    const seed = await page.evaluate(async () => {
      const found = await window.__liveStore.seedDecision('injury', { decision: null, paused: false, lastDecisionShown: '' });
      const blob = window.__liveStore.snapshot(), cp = blob.liveMatchCheckpoint;
      const { MatchSession } = await import('/src/engine/session.ts');
      const { makeLiveCheckpoint } = await import('/src/engine/liveCheckpoint.ts');
      const session = MatchSession.restore({ ...cp.input, ruleset: 'match-flow-v7' }, cp.commands, cp.step);
      blob.liveMatchCheckpoint = makeLiveCheckpoint(session, cp.fixture, cp.seasonNo, cp.tacticIdx, cp.view);
      if (!await window.__liveStore.restore(blob)) throw new Error('Eski kayıt yazılamadı');
      return found;
    });
    await page.reload(); await page.waitForFunction(() => !!window.__liveStore); await resume(page);
    await injury(page).waitFor(); const recovered = await acknowledged(page);
    check('Kararı kaybolmuş gerçek v7 sakatlığı eski kayıttan güvenle geri getirilir', recovered.input.ruleset === 'match-flow-v7' && recovered.view.paused && recovered.view.decision?.playerId === seed.decision.playerId && commands(recovered, 'WAIT_INJURED').length === 0);
    await injury(page).getByRole('button', { name: /Dönüşünü bekle/ }).click();
    check('Eski kayıtta geri getirilen karar tedaviyle çözülebilir', commands(await acknowledged(page), 'WAIT_INJURED').length === 1);
  });

  for (const ruleset of ['match-flow-v7', 'match-flow-v8']) {
    await scenario(`Birden fazla eski sakatlık · ${ruleset}`, async (page) => {
      const seed = await page.evaluate((value) => window.__liveStore.seedMultipleInjuries(value), ruleset);
      await resume(page); await injury(page).waitFor();
      const first = await acknowledged(page);
      check(`${ruleset}: kayıp kararlardan son gösterilmiş sakatlık duraklayarak açılır`, seed.awaiting.length === 2
        && first.input.ruleset === ruleset && first.view.paused && first.view.decision?.playerId === seed.latest
        && first.step === seed.step && first.stateHash === seed.stateHash && commands(first, 'WAIT_INJURED').length === 0);
      await injury(page).getByRole('button', { name: /Dönüşünü bekle/ }).click();
      await page.waitForFunction((id) => {
        const cp = window.__liveStore.snapshot().liveMatchCheckpoint;
        return cp?.view.decision?.playerId && cp.view.decision.playerId !== id && cp.commands.filter((command) => command.type === 'WAIT_INJURED').length === 1;
      }, seed.latest);
      const second = await acknowledged(page), remaining = second.view.decision?.playerId;
      check(`${ruleset}: ilk tedaviden sonra diğer karar açık ve maç aynı adımda duraklı kalır`, !!remaining && seed.awaiting.includes(remaining)
        && remaining !== seed.latest && second.view.paused && second.step === seed.step
        && commands(second, 'WAIT_INJURED')[0].payload.playerId === seed.latest && await injury(page).isVisible());
      await reloadResume(page); const restored = await acknowledged(page);
      check(`${ruleset}: ikinci karar ve ilk tedavi IndexedDB yenilemesinde korunur`, restored.view.decision?.playerId === remaining
        && restored.view.paused && restored.step === seed.step && commands(restored, 'WAIT_INJURED').length === 1 && await injury(page).isVisible());
      if (ruleset === 'match-flow-v7') {
        const drawer = await pickerFromInjury(page);
        await drawer.locator(`[data-sub-out-id="${remaining}"]`).click();
        const incoming = drawer.locator('[data-sub-in-id]:not([disabled])').first();
        const inId = await incoming.getAttribute('data-sub-in-id');
        await incoming.click(); await drawer.getByRole('button', { name: 'Onayla', exact: true }).click();
        const queued = await acknowledged(page);
        check(`${ruleset}: ikinci sakat oyuncunun değişikliği yalnız o kararı çözer`, !queued.view.decision && queued.view.paused
          && commands(queued, 'WAIT_INJURED').length === 1 && commands(queued, 'SUB_REQUEST').some((command) => command.payload.outId === remaining && command.payload.inId === inId)
          && !(await model(page)).awaiting.includes(remaining));
        await reloadResume(page); const reloaded = await acknowledged(page);
        await advanceOne(page, reloaded.step); const after = await model(page);
        check(`${ruleset}: bekleyen ikinci değişiklik yeniden yükleme ve sonraki motor sınırında uygulanır`, after.events.some((event) => event.playerOutId === remaining && event.playerInId === inId));
      } else {
        await injury(page).getByRole('button', { name: /Dönüşünü bekle/ }).click();
        const treated = await acknowledged(page);
        check(`${ruleset}: iki açık tedavi seçimi ayrı komutlarla kaydedilir`, !treated.view.decision && treated.view.paused
          && commands(treated, 'WAIT_INJURED').length === 2 && new Set(commands(treated, 'WAIT_INJURED').map((command) => command.payload.playerId)).size === 2
          && (await model(page)).awaiting.length === 0);
        await reloadResume(page);
        check(`${ruleset}: iki tedaviden sonra karar yeniden açılmaz`, !(await injury(page).count()) && commands(await acknowledged(page), 'WAIT_INJURED').length === 2);
      }
    });
  }

  for (const overlay of ['card', 'half']) {
    await scenario(`Eski sakatlık başka kararın ardından · ${overlay}`, async (page) => {
      const seed = await page.evaluate((value) => window.__liveStore.seedMultipleInjuries('match-flow-v8', value), overlay);
      await resume(page);
      if (overlay === 'card') {
        const card = page.getByRole('dialog', { name: 'Karar Anı' }); await card.waitFor();
        await card.getByRole('button', { name: 'Devam Et', exact: true }).click();
      } else {
        const half = page.getByRole('dialog', { name: /Devre Arası/ }); await half.waitFor();
        await half.getByRole('button', { name: /Sessiz kal/ }).click();
      }
      await injury(page).waitFor(); const saved = await acknowledged(page);
      check(`${overlay}: diğer karar tamamlanınca bilinen sakatlık sorulur, maç ilerlemez`, saved.view.paused
        && saved.view.decision?.playerId === seed.latest && saved.step === seed.step
        && commands(saved, 'WAIT_INJURED').length === 0 && commands(saved, 'TEAM_TALK').length === (overlay === 'half' ? 1 : 0));
    });
  }

  await scenario('Eski karar ve tamamlanmış tedavi', async (page) => {
    await page.evaluate(async () => {
      const seeded = await window.__liveStore.seedDecision('injury');
      const blob = window.__liveStore.snapshot(), cp = blob.liveMatchCheckpoint;
      const { restoreLiveCheckpoint, makeLiveCheckpoint } = await import('/src/engine/liveCheckpoint.ts');
      const club = cp.input.userSide === 'home' ? cp.fixture.homeId : cp.fixture.awayId;
      const session = restoreLiveCheckpoint(cp, cp.seasonNo, club, cp.fixture.day);
      if (!session.waitForInjuredPlayer(seeded.decision.playerId)) throw new Error('Tedavi hazırlığı başarısız');
      blob.liveMatchCheckpoint = makeLiveCheckpoint(session, cp.fixture, cp.seasonNo, cp.tacticIdx, cp.view);
      if (!await window.__liveStore.restore(blob)) throw new Error('Eski karar kaydedilemedi');
    });
    await page.reload(); await page.waitForFunction(() => !!window.__liveStore); await resume(page);
    await injury(page).getByRole('button', { name: /Dönüşünü bekle/ }).click();
    check('Daha önce işlenmiş tedavinin eski bildirimi sessizce kapatılmaz ve tekrar komut verilmez', /bekleyen bir tedavi kararı bulunamadı/.test(await injury(page).getByRole('alert').innerText()) && commands(await acknowledged(page), 'WAIT_INJURED').length === 1);
    await injury(page).getByRole('button', { name: /Bildirimi kapat · komut verme/ }).click();
    check('Eski bildirim açık kullanıcı onayıyla, ikinci tedavi vermeden kapatılır', !(await injury(page).count()) && !(await acknowledged(page)).view.decision && commands(await acknowledged(page), 'WAIT_INJURED').length === 1);
  });

  await scenario('Eski oyuncu kimliği eksik karar', async (page) => {
    await page.evaluate(async () => {
      await window.__liveStore.seedDecision('injury');
      const blob = window.__liveStore.snapshot(), cp = blob.liveMatchCheckpoint;
      const { restoreLiveCheckpoint, makeLiveCheckpoint } = await import('/src/engine/liveCheckpoint.ts');
      const club = cp.input.userSide === 'home' ? cp.fixture.homeId : cp.fixture.awayId;
      const session = restoreLiveCheckpoint(cp, cp.seasonNo, club, cp.fixture.day);
      const view = { ...cp.view, decision: { ...cp.view.decision } }; delete view.decision.playerId;
      blob.liveMatchCheckpoint = makeLiveCheckpoint(session, cp.fixture, cp.seasonNo, cp.tacticIdx, view);
      if (!await window.__liveStore.restore(blob)) throw new Error('Eski bildirim kaydedilemedi');
    });
    await page.reload(); await page.waitForFunction(() => !!window.__liveStore); await resume(page);
    check('Kimliği eksik eski kararda tedavi uydurulmaz; açıklamalı çıkış vardır', /oyuncu bilgisi yok/.test(await injury(page).getByRole('alert').innerText()) && await injury(page).getByRole('button', { name: /Dönüşünü bekle/ }).isDisabled());
    await injury(page).getByRole('button', { name: /Bildirimi kapat · komut verme/ }).click();
    check('Kimliği eksik bildirim yalnız açık seçimle komutsuz kapatılır', !(await injury(page).count()) && commands(await acknowledged(page), 'WAIT_INJURED').length === 0);
  });

  await scenario('Eski maçta son düdük güvenliği', async (page) => {
    const seeded = await page.evaluate(async () => {
      await window.__liveStore.seedView({ paused: true });
      const blob = window.__liveStore.snapshot(), cp = blob.liveMatchCheckpoint;
      const { MatchSession } = await import('/src/engine/session.ts');
      const { makeLiveCheckpoint } = await import('/src/engine/liveCheckpoint.ts');
      const input = { ...cp.input, ruleset: 'match-flow-v7' };
      const dry = new MatchSession(input); dry.finishNow();
      const fullTime = dry.getCoreEvents().find((event) => event.type === 'FULL_TIME')?.second;
      if (fullTime === undefined) throw new Error('Son düdük bulunamadı');
      const session = new MatchSession(input), side = input.userSide;
      while (!session.done && fullTime - session.getElapsedSeconds() > 127) session.step();
      for (const playerId of session.getInjuriesAwaitingDecision(side)) session.waitForInjuredPlayer(playerId);
      if (session.done || !session.canQueueSub(side) || session.canOfferSubstitution(side)) throw new Error('Eski maç için güvensiz son sınır kurulamadı');
      blob.liveMatchCheckpoint = makeLiveCheckpoint(session, cp.fixture, cp.seasonNo, cp.tacticIdx, { ...cp.view, paused: true, decision: null, showSubPicker: false });
      if (!await window.__liveStore.restore(blob)) throw new Error('Eski maç kaydedilemedi');
      return { step: session.getStepCount(), remaining: fullTime - session.getElapsedSeconds() };
    });
    await page.reload(); await page.waitForFunction(() => !!window.__liveStore); await resume(page);
    const drawer = await openDesk(page), saved = await acknowledged(page);
    check('Eski maçta son düdük yakınındaki güvensiz onay açıklamayla kapatılır', seeded.remaining <= 127 && saved.input.ruleset === 'match-flow-v7' && saved.step === seeded.step && /Eski maç kuralları korunuyor/.test(await drawer.getByRole('status').innerText()) && await drawer.getByRole('button', { name: 'Onayla', exact: true }).isDisabled() && commands(saved, 'SUB_REQUEST').length === 0);
  });

  await scenario('Bekleyen beş değişiklik', async (page) => {
    await page.evaluate(() => window.__liveStore.seedView({ paused: true })); await resume(page);
    let drawer = await openDesk(page);
    const firstOut = drawer.locator('[data-sub-out-id]').nth(1), firstIn = drawer.locator('[data-sub-in-id]').first();
    const outId = await firstOut.getAttribute('data-sub-out-id'), inId = await firstIn.getAttribute('data-sub-in-id');
    await firstOut.click(); await firstIn.click();
    // Inject a one-shot rejection to exercise the error path the UI normally prevents.
    await page.evaluate(async () => {
      const { MatchSession } = await import('/src/engine/session.ts');
      const original = MatchSession.prototype.queueSub;
      MatchSession.prototype.queueSub = function (...args) { MatchSession.prototype.queueSub = original; return false; };
    });
    await drawer.getByRole('button', { name: 'Onayla', exact: true }).click();
    check('Motor reddi açık seçicide erişilebilir hata gösterir; seçim kaybolmaz', /Değişiklik alınamadı/.test(await drawer.getByRole('alert').innerText()) && await drawer.isVisible() && commands(await acknowledged(page), 'SUB_REQUEST').length === 0);
    await drawer.getByRole('button', { name: 'Onayla', exact: true }).click(); await acknowledged(page);
    drawer = await openDesk(page);
    check('Sıradaki çıkan ve giren oyuncular yeniden seçilemez; hak sayacı 4 gösterir', await drawer.locator(`[data-sub-out-id="${outId}"]`).isDisabled() && await drawer.locator(`[data-sub-in-id="${inId}"]`).isDisabled() && /4\s*Hak/.test(await drawer.getByTestId('sub-availability').innerText()) && /1\s*Sırada/.test(await drawer.getByTestId('sub-availability').innerText()));
    await drawer.getByRole('button', { name: 'İptal', exact: true }).click();
    for (let i = 1; i < 5; i++) {
      drawer = await openDesk(page);
      const outgoing = drawer.locator('[data-sub-out-id]:not([disabled]):not([aria-label*=" GK,"])').first();
      const incoming = drawer.locator('[data-sub-in-id]:not([disabled])').first();
      await outgoing.click(); await incoming.click(); await drawer.getByRole('button', { name: 'Onayla', exact: true }).click(); await acknowledged(page);
    }
    const queued = await acknowledged(page);
    await reloadResume(page); const restored = await acknowledged(page); drawer = await openDesk(page);
    check('Beş farklı istek IndexedDB yenilemesinden sonra korunur; kullanılabilir hak sıfırdır', commands(restored, 'SUB_REQUEST').length === 5 && restored.commandHash === queued.commandHash && (await model(page)).pending.length === 5 && /0\s*Hak/.test(await drawer.getByTestId('sub-availability').innerText()) && await drawer.locator('[data-sub-out-id][disabled]').count() === 5 && await drawer.locator('[data-sub-in-id][disabled]').count() === 5 && await drawer.getByRole('button', { name: 'Onayla', exact: true }).isDisabled());
    await drawer.getByRole('button', { name: 'İptal', exact: true }).click();
    const advanced = await advanceOne(page, restored.step), after = await model(page);
    check('Devamda beş istek tek durakta uygulanır ve motor hakkı sıfır olur', advanced.step > restored.step && after.subs === 0 && after.windows === 2 && after.pending.length === 0 && after.events.length === 5);
  });

  await scenario('Gerçek risk onayı ve sakat yedek', async (page) => {
    const seeded = await page.evaluate(async () => {
      await window.__liveStore.seedView({ paused: true });
      const blob = window.__liveStore.snapshot(), cp = blob.liveMatchCheckpoint;
      const { restoreLiveCheckpoint } = await import('/src/engine/liveCheckpoint.ts');
      const side = cp.input.userSide, club = side === 'home' ? cp.fixture.homeId : cp.fixture.awayId;
      const session = restoreLiveCheckpoint(cp, cp.seasonNo, club, cp.fixture.day);
      const bench = session.getBench(side).find((player) => player.group !== 'GK');
      if (!bench) throw new Error('Yedek bulunamadı');
      delete blob.liveMatchCheckpoint;
      blob.playerPatch[bench.id] = { ...blob.playerPatch[bench.id], fitness: 98, injuredDays: 8, injury: { type: 'adale_gerilmesi', name: 'Adale gerilmesi', daysRemaining: 8, severity: 'hafif', canPlayWithRisk: true } };
      blob.riskPlayIds = [];
      if (!await window.__liveStore.restore(blob)) throw new Error('Sakat oyuncu kaydı yazılamadı');
      return { id: bench.id, name: bench.name };
    });
    await page.goto(`${base}/tools/live-resume-fixture.html?risk=squad#squad`); await page.waitForFunction(() => !!window.__liveStore);
    await page.locator(`[data-squad-player-id="${seeded.id}"]`).click();
    await page.getByRole('button', { name: 'Tam Profili Aç', exact: true }).click();
    const profile = page.getByRole('dialog', { name: `${seeded.name} tam profili` });
    await profile.getByRole('button', { name: /İğneyle Oynatmayı Onayla/ }).click();
    await page.waitForFunction((id) => window.__liveStore.snapshot().riskPlayIds?.includes(id), seeded.id);
    if (!await page.evaluate(() => window.__liveStore.save())) throw new Error('Onay kaydedilemedi');
    const stored = await page.evaluate(() => window.__liveStore.read());
    check('Sakat oyuncu için kullanıcı gerçek profilden risk onayı verir ve onay IndexedDB’ye yazılır', stored.blob.riskPlayIds.includes(seeded.id));
    await page.goto(`${base}/tools/live-resume-fixture.html?risk=match#matchPrep`); await page.waitForFunction(() => !!window.__liveStore);
    await page.evaluate(() => window.__liveStore.seedView({ paused: true })); await resume(page);
    let drawer = await openDesk(page); const incoming = drawer.locator(`[data-sub-in-id="${seeded.id}"]`);
    const label = await incoming.getAttribute('aria-label');
    check('Gerçek seçim ekranı riskli yedeğin giriş kondisyonunu %50 olarak açıklar', /yüzde 50/.test(label ?? '') && /sakatlık riski/.test(label ?? '') && /en fazla %50/.test(await drawer.innerText()));
    const outgoing = drawer.locator('[data-sub-out-id]').nth(1); const outId = await outgoing.getAttribute('data-sub-out-id');
    await outgoing.click(); await incoming.click(); await drawer.getByRole('button', { name: 'Onayla', exact: true }).click();
    const queued = await acknowledged(page); await reloadResume(page);
    check('Riskli yedek onayı ve değişiklik komutu yeniden yüklenir', commands(await acknowledged(page), 'SUB_REQUEST').some((command) => command.payload.inId === seeded.id && command.payload.outId === outId));
    await advanceOne(page, queued.step); const after = await model(page); const player = after.slots.find((slot) => slot.id === seeded.id);
    check('Onaylı sakat yedek gerçekten en fazla %50 kondisyonla sahaya girer', !!player && player.fitness <= 50 && after.events.some((event) => event.playerInId === seeded.id));
  });
} finally { await browser.close(); await server.close(); }
console.log(`\nDEĞİŞİKLİK TARAYICI SÜREKLİLİĞİ: ${passed}/${passed + failed}`);
if (failed) process.exitCode = 1;
