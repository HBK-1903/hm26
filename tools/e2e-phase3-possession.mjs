// Real current-rule sessions and IndexedDB through the actual app shell; no engine fact is injected.
import { chromium } from 'playwright';
import { createServer as createViteServer } from 'vite';

let server, browser, passed = 0, failed = 0;
const errors = [];
const check = (name, ok, detail = '') => {
  ok ? passed++ : failed++;
  console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ` | ${detail}` : ''}`);
};
const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
try {
  server = await createViteServer({ server: { host: '0.0.0.0', port: 0, allowedHosts: true }, logLevel: 'silent' });
  await server.listen();
  const port = server.httpServer.address().port;
  browser = await chromium.launch({ ...(process.env.HM26_CHROMIUM ? { executablePath: process.env.HM26_CHROMIUM } : {}), args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const open = async (width, reduced = true) => {
    const context = await browser.newContext({ viewport: { width, height: width === 320 ? 720 : 844 }, locale: 'tr', reducedMotion: reduced ? 'reduce' : 'no-preference' });
    const page = await context.newPage();
    page.setDefaultTimeout(20000);
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('dialog', (dialog) => dialog.accept());
    await page.goto(`http://127.0.0.1:${port}/tools/live-resume-fixture.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!window.__liveStore);
    const notice = page.getByRole('button', { name: 'Anladım' });
    if (await notice.count()) await notice.first().click();
    if (!reduced) {
      await page.evaluate(() => window.__liveStore.setAppearance('dark', { reduceMotion: false }));
      await page.waitForFunction(() => window.__liveStore.snapshot().career.settings.reduceMotion === false);
    }
    return { page, context };
  };
  const cp = (page) => page.evaluate(() => window.__liveStore.snapshot().liveMatchCheckpoint);
  const inspect = (page) => page.evaluate(() => window.__liveStore.inspectPossessionPhase3());
  const durableArchive = async (page, count) => {
    const end = Date.now() + 20000;
    while (Date.now() < end) {
      const saved = await page.evaluate(async () => {
        const snapshot = window.__liveStore.snapshot(), entry = await window.__liveStore.read();
        return snapshot.matchReports.length === entry?.blob?.matchReports?.length && !snapshot.liveMatchCheckpoint
          && !entry?.blob?.liveMatchCheckpoint ? entry.blob : null;
      });
      if (saved?.matchReports?.length === count) return saved;
      await page.waitForTimeout(50);
    }
    throw new Error('Maçın gerçek IndexedDB arşiv kaydı zamanında oluşmadı');
  };
  const acknowledged = async (page) => {
    const end = Date.now() + 20000;
    while (Date.now() < end) {
      const value = await page.evaluate(async () => {
        const before = window.__liveStore.snapshot().liveMatchCheckpoint;
        const saved = await window.__liveStore.read();
        const after = window.__liveStore.snapshot().liveMatchCheckpoint;
        return before && after && before.checksum === after.checksum && saved?.blob?.liveMatchCheckpoint?.checksum === after.checksum
          && document.querySelector('[data-testid="live-checkpoint-status"]')?.textContent?.includes('kaydedildi') ? after : null;
      });
      if (value) return value;
      await page.waitForTimeout(50);
    }
    throw new Error('Onaylanmış maç kaydı zamanında oluşmadı');
  };
  const resume = async (page) => {
    await page.getByRole('button', { name: 'Maça Devam Et', exact: true }).click();
    await page.getByTestId('matchday-live').waitFor();
    await page.locator('[data-testid="live-phaser"] canvas').waitFor({ timeout: 30000 });
    await acknowledged(page);
  };
  const reloadResume = async (page) => {
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!window.__liveStore);
    await page.evaluate(() => window.__liveStore.observeBroadcastAudio());
    await resume(page);
  };

  for (const [kind, width] of [['press', 320], ['backpass', 390]]) {
    const { page, context } = await open(width);
    try {
      const sample = await page.evaluate((kind) => window.__liveStore.seedPossessionPhase3(kind), kind);
      await page.evaluate(() => window.__liveStore.observeBroadcastAudio());
      await resume(page);
      const saved = await acknowledged(page), state = await inspect(page);
      const current = page.getByLabel('Son maç gelişmesi');
      const canvas = page.locator('[data-testid="live-phaser"] canvas');
      const fact = state.facts.find((event) => event.id === sample.fact.id);
      check(`${width}px ${kind}: gerçek v8 olgusu ve iki gerçek oyuncunun anlatımı canlı ekranda aynı`,
        saved.input.ruleset === 'match-flow-v8' && saved.stateHash === sample.stateHash && equal(fact, sample.fact)
        && (await current.innerText()).includes(sample.display.text) && saved.view.events.at(-1).text === sample.event.text
        && sample.participants.length === 2 && sample.participants.every((name) => name && sample.display.text.includes(name)),
        `seed=${sample.seed}, ${sample.event.minute}′`);
      check(`${width}px ${kind}: gerçek rota ve aktörler dışında saha ayrıntısı uydurulmaz`,
        !!fact && equal(saved.view.events.at(-1).path, sample.event.path) && equal(saved.view.events.at(-1).anim?.actors, sample.event.anim?.actors)
        && await page.getByTestId('live-phaser').getAttribute('data-event-action') === 'routine'
        && await page.getByTestId('live-phaser').getAttribute('data-event-signal') === kind
        && (await canvas.getAttribute('aria-label')).includes('şematiktir') && await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      if (kind === 'press') {
        check('Pres kazanıcısı, takım sayacı ve canlı top aynı çekirdek olayına bağlı', fact?.type === 'PRESS_RECOVERY'
          && state.ball.owner === fact.side && state.ball.ownerId === fact.playerId && state.ball.zone === fact.zone
          && (fact.side === 'home' ? state.stats.pressWinsH : state.stats.pressWinsA) > 0);
      } else {
        check('Geri pas anlatımı gerçek pasör, alıcı ve iki kayıtlı bölgeyle eşleşir', fact?.type === 'BACKPASS_COMPLETED'
          && sample.event.playerId === fact.passerId && sample.event.anim.actors.includes(fact.receiverId)
          && equal(sample.event.path, [fact.fromZone, fact.toZone]));
      }
      await page.getByRole('button', { name: 'Maç günlüğünü aç' }).click();
      check(`${kind}: maç günlüğü aynı gerçek olayın gösterilen anlatımını içerir`, (await page.getByRole('log', { name: 'Maç olay akışı' }).innerText()).includes(sample.display.text));
      await page.getByRole('dialog', { name: 'Spiker ve Maç Günlüğü' }).getByRole('button', { name: 'Kapat' }).click();
      await acknowledged(page);
      await reloadResume(page);
      const restored = await acknowledged(page), after = await inspect(page);
      check(`${kind}: IndexedDB yenilemesi hash, oyuncu, olay ve duraklamayı korur; eski sesi tekrar etmez`,
        restored.stateHash === sample.stateHash && after.stateHash === sample.stateHash && equal(after.facts.find((event) => event.id === sample.fact.id), sample.fact)
        && (await current.innerText()).includes(sample.display.text) && restored.view.events.at(-1).text === sample.event.text
        && await page.getByRole('button', { name: 'Maça devam et', exact: true }).isVisible()
        && (await page.evaluate(() => window.__liveStore.broadcastSounds())).length === 0);
      if (kind === 'press') {
        await page.getByRole('button', { name: 'Maça devam et', exact: true }).click();
        await page.waitForFunction((step) => window.__liveStore.snapshot().liveMatchCheckpoint?.step > step, sample.step, { timeout: 20000 });
        await page.getByRole('button', { name: 'Maçı duraklat', exact: true }).click();
        await acknowledged(page);
        const next = await inspect(page);
        const continuation = next.facts.find((event) => event.type === 'POSSESSION_ENDED' && event.recoveryEventId === sample.fact.id);
        check('Yenilenen pres, sonraki motor zincirini gerçek kazanıcı taraf ve bölgeden başlatır',
          !!continuation && continuation.side === sample.fact.side && continuation.startZone === sample.fact.zone && next.step > sample.step);
      }
    } finally { await context.close(); }
  }

  // Unlike the restore-only checks above, these checkpoints stop immediately
  // before the matching step. The actual UI advances the engine and delivers
  // each genuine current-rule cue to the live narration and the real Phaser instance.
  for (const [kind, width] of [['press', 320], ['backpass', 390]]) {
    const { page, context } = await open(width);
    try {
      const sample = await page.evaluate((kind) => window.__liveStore.seedPossessionPhase3(kind, true), kind);
      await resume(page);
      await page.getByRole('button', { name: 'Maça devam et', exact: true }).click();
      await page.waitForFunction(({ step, text }) => {
        const live = document.querySelector('[data-testid="matchday-live"]');
        const stage = document.querySelector('[aria-label="Son maç gelişmesi"]');
        const pitch = document.querySelector('[data-testid="live-phaser"]');
        return Number(live?.getAttribute('data-engine-step')) === step && stage?.querySelector('p')?.textContent === text
          && Number(stage.getAttribute('data-broadcast-sequence')) > 0
          && pitch?.getAttribute('data-presented-sequence') === stage.getAttribute('data-broadcast-sequence');
      }, { step: sample.step, text: sample.display.text }, { timeout: 20000 });
      await page.getByRole('button', { name: 'Maçı duraklat', exact: true }).click();
      const saved = await acknowledged(page), state = await inspect(page);
      const sequence = await page.getByLabel('Son maç gelişmesi').getAttribute('data-broadcast-sequence');
      check(`${width}px ${kind}: motorun yeni gerçek olayı anlatıma ve Phaser'a aynı sırada gönderilir`,
        sample.savedStep + 1 === sample.step && saved.step === sample.step && saved.stateHash === sample.afterHash
        && equal(state.facts.find((event) => event.id === sample.fact.id), sample.fact)
        && saved.view.events.at(-1).text === sample.event.text && sequence !== '0'
        && await page.getByTestId('live-phaser').getAttribute('data-presented-sequence') === sequence
        && await page.getByTestId('live-phaser').getAttribute('data-presented-kind') === 'info'
        && await page.getByTestId('live-phaser').getAttribute('data-presented-action') === 'routine'
        && await page.getByTestId('live-phaser').getAttribute('data-presented-signal') === kind, `seed=${sample.seed}`);
      check(`${kind}: oynatılan gerçek saha işaretinde kayıtlı rota ve oyuncular korunur`,
        equal(saved.view.events.at(-1).path, sample.event.path) && equal(saved.view.events.at(-1).anim?.actors, sample.event.anim?.actors));
    } finally { await context.close(); }
  }

  // Full motion in the real app at each user-selected speed. The observer
  // presses the normal pause control as soon as the actual cue is delivered,
  // so even the short 4× cue can be inspected without fabricating a step.
  for (const [kind, width, speed] of [['press', 320, 1], ['backpass', 390, 2], ['backpass', 320, 4]]) {
    const { page, context } = await open(width, false);
    try {
      const sample = await page.evaluate((kind) => window.__liveStore.seedPossessionPhase3(kind, true), kind);
      await resume(page);
      await page.getByRole('button', { name: `${speed} kat hız` }).click();
      await acknowledged(page);
      await page.evaluate((kind) => {
        window.__phase3MotionSeen = null;
        const observer = new MutationObserver(() => {
          const pitch = document.querySelector('[data-testid="live-phaser"]');
          const button = document.querySelector('button[aria-label="Maçı duraklat"]');
          if (pitch?.getAttribute('data-presented-signal') !== kind || !button) return;
          window.__phase3MotionSeen = { sequence: pitch.getAttribute('data-presented-sequence'), reduced: pitch.getAttribute('data-reduced-motion') };
          observer.disconnect(); button.click();
        });
        observer.observe(document.body, { attributes: true, subtree: true });
      }, kind);
      await page.getByRole('button', { name: 'Maça devam et', exact: true }).click();
      await page.waitForFunction(() => window.__phase3MotionSeen !== null, null, { timeout: 20000 });
      await page.getByRole('button', { name: 'Maça devam et', exact: true }).waitFor();
      const saved = await acknowledged(page), seen = await page.evaluate(() => window.__phase3MotionSeen);
      check(`${width}px ${speed}×: gerçek ${kind} normal harekette Phaser'a ulaşır, duraklatılır ve hash değişmez`,
        seen.reduced === 'false' && Number(seen.sequence) > 0 && saved.stateHash === sample.afterHash && saved.step === sample.step
        && saved.view.speed === `x${speed}` && saved.view.paused && await page.getByTestId('live-phaser').getAttribute('data-paused') === 'true'
        && await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `seed=${sample.seed}`);
    } finally { await context.close(); }
  }

  for (const historical of [true, false]) {
    const { page, context } = await open(historical ? 320 : 390);
    try {
      const sample = await page.evaluate((historical) => window.__liveStore.seedNeutralPhase3(historical), historical);
      await page.evaluate(() => window.__liveStore.observeBroadcastAudio());
      await resume(page);
      const saved = await acknowledged(page), state = await inspect(page);
      const note = saved.view.events.find((event) => event.side === 'neutral' && event.text === sample.event.text);
      await page.getByRole('button', { name: 'Maç günlüğünü aç' }).click();
      check(`${historical ? 'Eski v3' : 'Eski v5'} gerçek ikinci sarı sonrası nötr not maçı kilitlemeden açılır`, !!note
        && saved.input.ruleset === sample.ruleset && state.stateHash === sample.stateHash
        && state.facts.some((event) => event.type === 'RED_CARD' && event.side === 'away' && event.reason === 'second_yellow')
        && (await page.getByRole('log', { name: 'Maç olay akışı' }).innerText()).includes(sample.event.text), `seed=${sample.seed}`);
      await page.getByRole('dialog', { name: 'Spiker ve Maç Günlüğü' }).getByRole('button', { name: 'Kapat' }).click();
      await acknowledged(page); await reloadResume(page);
      const restored = await acknowledged(page);
      check(`${historical ? 'Eski v3' : 'Eski v5'} nötr not ve motor hash'i gerçek IndexedDB yenilemesinde korunur`, restored.stateHash === sample.stateHash
        && restored.view.events.some((event) => event.side === 'neutral' && event.text === sample.event.text)
        && (await page.evaluate(() => window.__liveStore.broadcastSounds())).length === 0);
    } finally { await context.close(); }
  }

  // The observation panel is read-only and derives its short-window counts
  // from the same real saved session, including the advice preference.
  for (const [width, suggestions, theme] of [[320, true, 'dark'], [390, false, 'light']]) {
    const { page, context } = await open(width);
    try {
      await page.evaluate(({ suggestions, theme }) => window.__liveStore.setAppearance(theme, { suggestions }), { suggestions, theme });
      await page.waitForFunction((wanted) => window.__liveStore.snapshot().career.settings.suggestions === wanted, suggestions);
      const sample = await page.evaluate(() => window.__liveStore.seedLiveAnalysis());
      await resume(page);
      const before = await acknowledged(page), state = await inspect(page);
      const recent = state.facts.filter((event) => event.second >= Math.max(0, state.second - 900) && event.second <= state.second);
      const shots = recent.filter((event) => event.type === 'SHOT');
      const own = shots.filter((event) => event.side === sample.side).length, opponent = shots.length - own;
      const press = recent.filter((event) => event.type === 'PRESS_RECOVERY' && event.side === sample.side).length;
      await page.getByRole('tab', { name: 'Analiz ve Şut Haritası' }).click();
      const panel = page.getByTestId('live-match-observations');
      await panel.waitFor();
      const text = await panel.innerText(), saved = await acknowledged(page);
      const factual = text.includes(`Son 15 dakika: takımın ${own}, rakip ${opponent} şut denemesi yaptı.`)
        && (press ? text.includes(`takımın ${press} kez presle top kazandı`) : !text.includes('kez presle top kazandı'));
      const preference = suggestions ? text.includes('Savunma çizgini ve pres tercihini gözden geçirebilirsin.')
        : !/gözden geçirebilirsin|değerlendirebilirsin/.test(text);
      check(`${width}px ${theme}: canlı gözlem gerçek şut/pres sayıları ve öneri ayarıyla eşleşir`,
        factual && preference && own === sample.own && opponent === sample.opponent && state.second === sample.second
        && before.stateHash === sample.stateHash && saved.stateHash === sample.stateHash && saved.commandHash === before.commandHash,
        `seed=${sample.seed}, şut ${own}/${opponent}, pres ${press}, öneri ${suggestions}`);
      check(`${width}px analiz paneli dar ekrana sığar ve maç duraklamasını değiştirmez`, saved.view.paused
        && await page.getByRole('button', { name: 'Maça devam et', exact: true }).isVisible()
        && await panel.evaluate((node) => node.scrollWidth <= node.clientWidth + 1)
        && await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      await page.waitForFunction(async (wanted) => (await window.__liveStore.read())?.blob?.career?.settings?.suggestions === wanted, suggestions);
      await reloadResume(page);
      if (!await panel.isVisible()) await page.getByRole('tab', { name: 'Analiz ve Şut Haritası' }).click();
      await panel.waitFor();
      const restored = await acknowledged(page);
      check(`${width}px analiz: IndexedDB yenilemesi gözlemleri, tercihi ve motor hash'ini korur`,
        (await panel.innerText()) === text && restored.stateHash === sample.stateHash && restored.commandHash === before.commandHash
        && (await page.evaluate(() => window.__liveStore.snapshot().career.settings.suggestions)) === suggestions);
    } finally { await context.close(); }
  }

  {
    const { page, context } = await open(320);
    try {
      const expected = await page.evaluate(() => window.__liveStore.expectedQuickPhase3());
      const before = (await page.evaluate(() => window.__liveStore.snapshot())).matchReports.length;
      await page.getByRole('button', { name: 'Simüle Et (hızlı sonuç)' }).click();
      const quick = page.getByRole('dialog', { name: 'Hızlı Simülasyon Sonucu' });
      await quick.waitFor();
      const score = (await quick.locator('.matchday-result-score__score').innerText()).replace(/\s/g, '');
      const persisted = await durableArchive(page, before + 1);
      const archive = persisted.matchReports[0];
      check('Gerçek hızlı maç v8 çekirdek skorunu gösterir ve aynı pres/geri pas olgularıyla sonuçlanır',
        expected.ruleset === 'match-flow-v8' && expected.pressFacts === expected.stats.pressWinsH + expected.stats.pressWinsA
        && expected.pressFacts > 0 && expected.backpassFacts > 0 && score === `${expected.stats.hg}:${expected.stats.ag}`
        && (await quick.innerText()).includes(`xG ${expected.stats.xgH.toFixed(2)} – ${expected.stats.xgA.toFixed(2)}`),
        `skor ${score}, pres ${expected.pressFacts}, geri pas ${expected.backpassFacts}`);
      check('Hızlı maçın arşivi, motor istatistikleri ve sıkıştırılmış gerçek olaylarla eşleşir',
        archive.hg === expected.stats.hg && archive.ag === expected.stats.ag && archive.pressH === expected.stats.pressWinsH && archive.pressA === expected.stats.pressWinsA
        && archive.shotsH === expected.stats.shotsH && archive.shotsA === expected.stats.shotsA && equal(archive.events, expected.compact));
      await quick.getByTestId('quick-open-highlights').click();
      check('Hızlı maç özeti gerçek olayla açılır ve kullanıcı oynatmadan bekler', expected.reel.moments.length > 0
        && (await page.getByTestId('highlight-event').innerText()).includes(expected.reel.moments[0].text)
        && await page.getByTestId('match-highlights').getAttribute('data-playing') === 'false');
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => !!window.__liveStore);
      const reopened = await page.evaluate(() => window.__liveStore.snapshot());
      check('Hızlı maç sonucu yenilemeden sonra yinelenmeden korunur', reopened.matchReports.length === before + 1
        && reopened.matchReports[0].pressH === archive.pressH && reopened.matchReports[0].pressA === archive.pressA);
    } finally { await context.close(); }
  }

  {
    const { page, context } = await open(390);
    try {
      const sample = await page.evaluate(() => window.__liveStore.seedPossessionPhase3('finished'));
      const before = (await page.evaluate(() => window.__liveStore.snapshot())).matchReports.length;
      await resume(page);
      const state = await inspect(page);
      const facts = state.facts.filter((event) => event.type === 'PRESS_RECOVERY');
      const finish = page.getByRole('button', { name: /Maç Sonu Röportajına Geç/ });
      await page.waitForTimeout(350);
      check('Gerçek presli maçta son düdük, otomatik rapor oluşturmadan oyuncuyu bekler', await finish.isVisible()
        && (await page.evaluate(() => window.__liveStore.snapshot())).matchReports.length === before && facts.length === sample.stats.pressWinsH + sample.stats.pressWinsA);
      await finish.click();
      await page.getByTestId('interview-option-0').click();
      await page.getByTestId('interview-continue').click();
      await page.getByTestId('matchday-report').waitFor();
      await page.getByRole('group', { name: 'Maç raporu sekmeleri' }).getByRole('button', { name: 'İstatistik', exact: true }).click();
      const values = await page.getByText('Presle Kazanım', { exact: true }).locator('..').locator('span').allTextContents();
      const mine = sample.side === 'home' ? sample.stats.pressWinsH : sample.stats.pressWinsA;
      const other = sample.side === 'home' ? sample.stats.pressWinsA : sample.stats.pressWinsH;
      check('Maç raporundaki pres sayaçları gerçek çekirdek olayları ve takım sırasıyla eşleşir', equal(values, [String(mine), 'Presle Kazanım', String(other)]), values.join(' / '));
      check('Sonuç, açık kaydetme kararından önce hâlâ arşive yazılmaz', (await page.evaluate(() => window.__liveStore.snapshot())).matchReports.length === before);
      await page.getByRole('button', { name: 'Sonucu Kaydet — Ana Merkez' }).click();
      await page.waitForFunction((before) => {
        const snap = window.__liveStore.snapshot();
        return !snap.liveMatchCheckpoint && snap.matchReports.length === before + 1;
      }, before);
      const saved = await durableArchive(page, before + 1);
      const archive = saved.matchReports[0];
      check('Oyuncu kaydedince mevcut arşiv pres sayaçlarını bir kez saklar; yeni rota alanı eklenmez', archive.pressH === sample.stats.pressWinsH
        && archive.pressA === sample.stats.pressWinsA && Array.isArray(archive.events) && archive.events.every((event) => Array.isArray(event) && event.length <= 4)
        && saved.matchReports.length <= 256);
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => !!window.__liveStore);
      const reopened = await page.evaluate(() => window.__liveStore.snapshot());
      check('Arşiv yenilemeden sonra çoğalmadan ve aynı pres değerleriyle açılır', reopened.matchReports.length === before + 1
        && reopened.matchReports[0].pressH === archive.pressH && reopened.matchReports[0].pressA === archive.pressA && !reopened.liveMatchCheckpoint);
    } finally { await context.close(); }
  }
  check('Tarayıcı akışlarında yakalanmamış uygulama hatası yok', errors.length === 0, errors.join(' | '));
} catch (error) {
  failed++;
  console.error('❌ Aşama 3 tarayıcı:', error?.stack ?? error);
} finally {
  await browser?.close();
  await server?.close();
}
console.log(`\nAŞAMA 3 TARAYICI: ${passed}/${passed + failed}`);
if (failed) process.exitCode = 1;
