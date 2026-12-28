// Real Chromium, Phaser, IndexedDB and genuine deterministic multi-event steps.
// Fault injection is confined to the QA fixture; no production event is invented.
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
  const open = async ({ width = 390, reduced = true, delayPitch = 0, criticalSlowdown = true } = {}) => {
    const context = await browser.newContext({ viewport: { width, height: width === 320 ? 720 : 844 }, locale: 'tr', reducedMotion: reduced ? 'reduce' : 'no-preference' });
    // Critical-moment pacing (x2/x4 → x1 for strikes and saves) is a visual preference with its own
    // tests. Queue-hold scenarios that assert a fixed 4× save dwell switch it off explicitly.
    if (!criticalSlowdown) await context.addInitScript(() => localStorage.setItem('m26_critical_slowdown', 'off'));
    await context.addInitScript(() => {
      window.__phase2Vibrations = [];
      // Phaser normalizes navigator.vibrate during module initialization.
      Object.defineProperty(navigator, 'vibrate', { configurable: true, writable: true, value: (pattern) => { window.__phase2Vibrations.push(pattern); return true; } });
    });
    const page = await context.newPage();
    page.setDefaultTimeout(20000);
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('dialog', (dialog) => dialog.accept());
    if (delayPitch) await page.route('**/src/components/assets/PhaserPitch.tsx*', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, delayPitch));
      await route.continue();
    });
    await page.goto(`http://127.0.0.1:${port}/tools/live-resume-fixture.html${process.env.HM26_REACT_STRICT === '1' ? '?strict=1' : ''}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForFunction(() => !!window.__liveStore);
    const notice = page.getByRole('button', { name: 'Anladım' });
    if (await notice.count()) await notice.first().click();
    if (!reduced) {
      await page.evaluate(() => window.__liveStore.setAppearance('dark', { reduceMotion: false }));
      await page.waitForFunction(() => window.__liveStore.snapshot().career.settings.reduceMotion === false);
    }
    return { page, context };
  };
  // Test-only schedule setup: bring the career's real next league fixture to
  // today and mark only the earlier friendly as played. The engine, squads,
  // table and every match event remain real; no score or player is injected.
  const prepareLeague = async (page) => {
    const prepared = await page.evaluate(async () => {
      const blob = window.__liveStore.snapshot();
      const club = blob.career.clubId, day = blob.career.day, league = blob.leagueOf[club];
      const mine = (fixture) => fixture.homeId === club || fixture.awayId === club;
      const fixture = blob.fixtures.filter((item) => item.comp === 'lig' && item.league === league && mine(item) && !item.played)
        .sort((a, b) => a.day - b.day)[0];
      if (!fixture) throw new Error('QA lig fikstürü bulunamadı');
      fixture.day = day;
      for (const prior of [...blob.friendlies, ...blob.cup.fixtures]) if (mine(prior) && prior.day <= day) prior.played = true;
      if (!await window.__liveStore.restore(blob)) throw new Error('QA lig durumu kaydedilemedi');
      return fixture;
    });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!window.__liveStore);
    return prepared;
  };
  const cp = (page) => page.evaluate(() => window.__liveStore.snapshot().liveMatchCheckpoint);
  const acknowledged = async (page) => {
    const end = Date.now() + 15000;
    while (Date.now() < end) {
      const value = await page.evaluate(async () => {
        const before = window.__liveStore.snapshot().liveMatchCheckpoint;
        const saved = await window.__liveStore.read();
        const after = window.__liveStore.snapshot().liveMatchCheckpoint;
        const status = document.querySelector('[data-testid="live-checkpoint-status"]')?.textContent ?? '';
        return before && after && before.checksum === after.checksum && saved?.blob?.liveMatchCheckpoint?.checksum === after.checksum && status.includes('kaydedildi') ? after : null;
      });
      if (value) return value;
      await page.waitForTimeout(50);
    }
    throw new Error('Onaylanmış yayın kaydı zamanında oluşmadı');
  };
  const observeAudio = (page) => page.evaluate(() => window.__liveStore.observeBroadcastAudio());
  const sounds = (page) => page.evaluate(() => window.__liveStore.broadcastSounds());
  const seed = (page, kind, includeCoach = false, ambiguous = false, historical = false) => page.evaluate(({ kind, includeCoach, ambiguous, historical }) => window.__liveStore.seedBroadcast(kind, includeCoach, ambiguous, historical), { kind, includeCoach, ambiguous, historical });
  const resume = async (page, waitForPitch = true) => {
    await page.getByRole('button', { name: 'Maça Devam Et', exact: true }).click();
    await page.getByTestId('matchday-live').waitFor();
    if (waitForPitch) await page.locator('[data-testid="live-phaser"] canvas').waitFor({ timeout: 30000 });
    await acknowledged(page);
  };
  const reloadResume = async (page) => {
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!window.__liveStore);
    await observeAudio(page);
    await resume(page);
  };
  const watch = (page) => page.evaluate(() => {
    window.__phase2Observed = { stages: [], pitches: [], reactions: [] };
    const seenStage = new Set(), seenPitch = new Set(), seenReaction = new Set();
    const sample = () => {
      const live = document.querySelector('[data-testid="matchday-live"]');
      const step = Number(live?.getAttribute('data-engine-step'));
      const stage = document.querySelector('[aria-label="Son maç gelişmesi"]');
      const sequence = Number(stage?.getAttribute('data-broadcast-sequence'));
      const stageText = stage?.querySelector('p')?.textContent ?? '';
      // An in-flight goal has a neutral placeholder; count the cue only after
      // the route has resolved and the actual recorded narration is revealed.
      if (sequence > 0 && stageText !== 'Atak sonuçlanıyor…' && !seenStage.has(`${step}:${sequence}`)) {
        seenStage.add(`${step}:${sequence}`);
        window.__phase2Observed.stages.push({ step, sequence, kind: stage.getAttribute('data-broadcast-kind'), text: stage.querySelector('p')?.textContent ?? '' });
      }
      const pitch = document.querySelector('[data-testid="live-phaser"]');
      const pitchSeq = Number(pitch?.getAttribute('data-presented-sequence'));
      if (pitchSeq > 0 && !seenPitch.has(`${step}:${pitchSeq}`)) {
        seenPitch.add(`${step}:${pitchSeq}`);
        window.__phase2Observed.pitches.push({ step, sequence: pitchSeq, kind: pitch.getAttribute('data-presented-kind'), action: pitch.getAttribute('data-presented-action') });
      }
      const reaction = document.querySelector('[data-testid="live-atmosphere"]');
      const reactionSeq = Number(reaction?.getAttribute('data-reaction-sequence'));
      if (reactionSeq > 0 && reaction?.getAttribute('data-reaction') !== 'idle' && !seenReaction.has(reactionSeq)) {
        seenReaction.add(reactionSeq);
        window.__phase2Observed.reactions.push({ sequence: reactionSeq, kind: reaction.getAttribute('data-reaction'), side: reaction.getAttribute('data-reaction-side'), text: reaction.querySelector('.live-atmosphere__event')?.textContent ?? '' });
      }
    };
    window.__phase2Observer = new MutationObserver(sample);
    window.__phase2Observer.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
    sample();
  });
  const recorded = (page) => page.evaluate(() => window.__phase2Observed);
  const waitStages = (page, step, count) => page.waitForFunction(({ step, count }) => window.__phase2Observed.stages.filter((entry) => entry.step === step).length >= count, { step, count }, { timeout: 60000 });
  const waitPitches = (page, step, count) => page.waitForFunction(({ step, count }) => window.__phase2Observed.pitches.filter((entry) => entry.step === step).length >= count, { step, count }, { timeout: 60000 });
  const startPlayback = (page) => page.getByRole('button', { name: 'Maça devam et', exact: true }).click();
  const pausePlayback = (page) => page.getByRole('button', { name: 'Maçı duraklat', exact: true }).click();
  // Diagnostic only: report why a real, deliberately slowed cue resolves.
  // Every scenario uses a separate browser context, so the patch is isolated.
  const traceCueLifecycle = (page) => page.evaluate(async () => {
    const { PitchScene } = await import('/src/components/assets/PhaserPitch.tsx');
    const proto = PitchScene.prototype, clear = proto.clearAnimatedCues, resolve = proto.resolveCue;
    window.__cueLifecycle = [];
    proto.clearAnimatedCues = function (...args) {
      if (this.pendingCueSequence !== undefined) window.__cueLifecycle.push({ action: 'clear', sequence: this.pendingCueSequence,
        time: performance.now(), progress: this.trailProgress, size: [this.scale.width, this.scale.height], stack: new Error().stack });
      return clear.apply(this, args);
    };
    proto.resolveCue = function (...args) {
      if (this.pendingCueSequence !== undefined) window.__cueLifecycle.push({ action: 'resolve', sequence: this.pendingCueSequence,
        time: performance.now(), progress: this.trailProgress, size: [this.scale.width, this.scale.height] });
      return resolve.apply(this, args);
    };
  });
  const matchStages = (entries, expected, step) => equal(entries.filter((entry) => entry.step === step).map(({ kind, text }) => ({ kind, text })), expected.map(({ kind, text }) => ({ kind, text })));
  // Pause as soon as the real first cue reaches both the stage and Phaser.
  // Waiting for two Playwright round trips before clicking can let the next
  // cue legitimately advance, especially while another test is using the CPU.
  const pauseAtCue = (page, step, kind) => page.evaluate(({ step, kind }) => {
    window.__firstCueObserver?.disconnect();
    window.__firstCuePaused = false;
    const sample = () => {
      const live = document.querySelector('[data-testid="matchday-live"]');
      const stage = document.querySelector('[aria-label="Son maç gelişmesi"]');
      const pitch = document.querySelector('[data-testid="live-phaser"]');
      const sequence = Number(stage?.getAttribute('data-broadcast-sequence'));
      if (window.__firstCuePaused || Number(live?.getAttribute('data-engine-step')) !== step || sequence <= 0
          || stage?.getAttribute('data-broadcast-kind') !== kind || pitch?.getAttribute('data-presented-kind') !== kind
          || Number(pitch?.getAttribute('data-presented-sequence')) !== sequence) return;
      const button = document.querySelector('button[aria-label="Maçı duraklat"]');
      if (button) { window.__firstCuePaused = true; button.click(); }
    };
    window.__firstCueObserver = new MutationObserver(sample);
    window.__firstCueObserver.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
    sample();
  }, { step, kind });
  // Observe the actual DOM delivery/endpoint, not a timeout estimated from speed.
  // Pausing from the mutation callback captures a real in-flight Phaser route.
  const watchGoal = (page, sample, pauseWhen) => page.evaluate(({ step, beforeScore, afterScore, pauseWhen }) => {
    window.__goalObserver?.disconnect();
    window.__goalTrace = { seen: [], violations: [], target: 0, paused: false };
    const before = `Skor ${beforeScore[0]} - ${beforeScore[1]}`;
    const after = `Skor ${afterScore[0]} - ${afterScore[1]}`;
    let last = '';
    const sampleNow = () => {
      const live = document.querySelector('[data-testid="matchday-live"]');
      if (Number(live?.getAttribute('data-engine-step')) !== step) return;
      const pitch = document.querySelector('[data-testid="live-phaser"]');
      const stage = document.querySelector('[aria-label="Son maç gelişmesi"]');
      const score = document.querySelector('.live-score__numbers')?.getAttribute('aria-label');
      const sequence = Number(pitch?.getAttribute('data-presented-sequence')) || 0;
      const resolved = Number(pitch?.getAttribute('data-resolved-sequence')) || 0;
      const kind = pitch?.getAttribute('data-presented-kind');
      const text = stage?.querySelector('p')?.textContent ?? '';
      if (kind === 'goal' && sequence > 0) window.__goalTrace.target = sequence;
      const target = window.__goalTrace.target;
      const reaction = document.querySelector('[data-testid="live-touchline-line"]')?.textContent ?? '';
      const frame = { score, sequence, resolved, kind, text, reaction, pending: live.getAttribute('data-broadcast-pending') };
      const key = JSON.stringify(frame);
      if (key !== last) { window.__goalTrace.seen.push(frame); last = key; }
      if ((score !== before && score !== after) || (score === after && (!target || resolved < target))) window.__goalTrace.violations.push(frame);
      if (target && resolved < target && (stage?.getAttribute('data-broadcast-kind') === 'goal' || reaction)) window.__goalTrace.violations.push(frame);
      const shouldPause = pauseWhen === 'start' ? target > 0 && resolved < target
        : pauseWhen === 'reveal' ? target > 0 && resolved >= target && score === after : false;
      if (shouldPause && !window.__goalTrace.paused) {
        const button = document.querySelector('button[aria-label="Maçı duraklat"]');
        if (button) { window.__goalTrace.paused = true; button.click(); }
      }
    };
    window.__goalObserver = new MutationObserver(sampleNow);
    window.__goalObserver.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
    sampleNow();
  }, { step: sample.afterStep, beforeScore: sample.beforeScore, afterScore: sample.score, pauseWhen });
  const projectedTableMatches = async (page, sample, score) => {
    if (sample.fixture.comp !== 'lig' || sample.baseTable.length !== 2) {
      console.log('Tablo fikstür/takım kanıtı:', JSON.stringify({ fixture: sample.fixture, baseTable: sample.baseTable }));
      return false;
    }
    for (const side of ['home', 'away']) {
      const id = side === 'home' ? sample.fixture.homeId : sample.fixture.awayId;
      const base = sample.baseTable.find((row) => row.clubId === id);
      const gf = side === 'home' ? score[0] : score[1], ga = side === 'home' ? score[1] : score[0];
      const row = page.locator(`[data-club-id="${id}"]`);
      if (!base || await row.count() !== 1) return false;
      const columns = await row.locator(':scope > span').allTextContents();
      const points = await row.locator(':scope > b').allTextContents();
      if (columns[2] !== `${base.gf + gf}:${base.ga + ga}`
          || Number(points[1]) !== base.pts + (gf > ga ? 3 : gf === ga ? 1 : 0)) {
        console.log('Tablo satırı kanıtı:', JSON.stringify({ id, base, score, columns, points }));
        return false;
      }
    }
    return true;
  };
  const filters = (process.env.HM26_PHASE2_SCENARIO ?? '').split('|').map((value) => value.trim()).filter(Boolean);
  const scenario = async (name, fn) => {
    if (filters.length && !filters.some((filter) => name.includes(filter))) return;
    try { await fn(); }
    catch (error) { failed++; console.error(`❌ ${name}: ${error?.stack ?? error}`); }
  };

  await scenario('Duraklatma, yenileme ve gerçek çok olaylı adım', async () => {
    const { page, context } = await open({ width: 320 });
    try {
      const sample = await seed(page, 'save');
      await observeAudio(page); await resume(page); await watch(page);
      await startPlayback(page); await waitStages(page, sample.afterStep, 1); await waitPitches(page, sample.afterStep, 1);
      await pausePlayback(page);
      const firstCp = await acknowledged(page);
      const first = (await recorded(page)).stages.filter((entry) => entry.step === sample.afterStep);
      check('320 px gerçek adımda ilk kurtarış tek başına sahaya ve anlatıma çıkar', matchStages(first, sample.display.slice(0, 1), sample.afterStep) && firstCp.view.events.length === sample.priorCount + 1 && Number(await page.getByTestId('matchday-live').getAttribute('data-broadcast-pending')) === sample.raw.length - 1, `seed=${sample.seed}, ${sample.raw.map((e) => e.kind).join(' → ')}`);
      const shownScore = [...sample.score];
      for (const event of sample.raw.slice(1)) if (event.kind === 'goal' && event.side === 'home') shownScore[0]--; else if (event.kind === 'goal' && event.side === 'away') shownScore[1]--;
      check('Kuyruk motor hashini/ham kaydı korur, skor ise henüz sunulmayan golleri bekler', firstCp.stateHash === sample.afterHash && firstCp.schema === 'hm26-live-checkpoint-v1' && firstCp.view.events.at(-1).text === sample.raw[0].text && await page.getByLabel(`Skor ${shownScore[0]} - ${shownScore[1]}`).isVisible());
      check('İlk kurtarışın ses/tribün işareti bir kez verilir', (await sounds(page)).filter((entry) => entry.kind === 'pulse:0.6' && entry.sequence === '1').length === 1);
      await page.getByRole('button', { name: '4 kat hız' }).click();
      const seq = await page.getByLabel('Son maç gelişmesi').getAttribute('data-broadcast-sequence');
      await page.waitForTimeout(450);
      check('Duraklatma ve hız değişikliği bekleyen olayı veya motor adımını ilerletmez', seq === await page.getByLabel('Son maç gelişmesi').getAttribute('data-broadcast-sequence') && (await cp(page)).step === sample.afterStep);
      await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, value: true }); document.dispatchEvent(new Event('visibilitychange')); });
      await page.evaluate(() => { delete document.hidden; document.dispatchEvent(new Event('visibilitychange')); });
      await page.waitForTimeout(300);
      check('Arka plandan dönüş otomatik oynatmayı başlatmaz', await page.getByRole('button', { name: 'Maça devam et', exact: true }).isVisible() && seq === await page.getByLabel('Son maç gelişmesi').getAttribute('data-broadcast-sequence'));
      await acknowledged(page);
      await reloadResume(page);
      check('Yenilemede yalnız son adımın eksik kuyruğu kurtarılır; önceki olay yeniden seslenmez', Number(await page.getByTestId('matchday-live').getAttribute('data-broadcast-pending')) === sample.raw.length - 1 && (await page.getByLabel('Son maç gelişmesi').innerText()).includes(sample.display[0].text) && (await sounds(page)).length === 0 && (await cp(page)).stateHash === sample.afterHash);
      await watch(page); await page.waitForTimeout(300);
      check('Yenilenmiş duraklatılmış kuyruk kullanıcı isteğini bekler', (await recorded(page)).stages.length === 0 && await page.getByRole('button', { name: 'Maça devam et', exact: true }).isVisible());
      await startPlayback(page); await waitStages(page, sample.afterStep, sample.raw.length - 1); await waitPitches(page, sample.afterStep, sample.raw.length - 1);
      const observed = await recorded(page);
      check('Kalan gerçek olaylar anlatımda ve Phaser içinde bire bir sırayla sunulur', matchStages(observed.stages, sample.display.slice(1), sample.afterStep) && equal(observed.pitches.filter((entry) => entry.step === sample.afterStep).map((entry) => entry.kind), sample.display.slice(1).map((event) => event.kind)));
      check('Azaltılmış harekette titreşim yoktur ve 320 px ekranda yatay taşma oluşmaz', (await page.evaluate(() => window.__phase2Vibrations)).length === 0 && await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    } finally { await context.close(); }
  });

  await scenario('Belirsiz eski görünüm ve sonuç raporu', async () => {
    const { page, context } = await open();
    try {
      const sample = await seed(page, 'save', false, true);
      await observeAudio(page); await resume(page);
      check('Eksik veya belirsiz eski önek uyarılır, tahmini olay tekrarı yapılmaz', await page.getByRole('status').filter({ hasText: 'yayın sırası kesinleştirilemedi' }).isVisible() && await page.getByTestId('matchday-live').getAttribute('data-broadcast-pending') === '0' && (await cp(page)).stateHash === sample.afterHash && (await sounds(page)).length === 0);
      await page.evaluate(() => window.__liveStore.armBroadcastLoopFailure());
      await startPlayback(page); await page.getByRole('button', { name: 'Maçı Güvenli Bitir' }).waitFor();
      await page.getByRole('button', { name: 'Maçı Güvenli Bitir' }).click();
      await page.getByRole('button', { name: /Maç Sonu Röportajına Geç/ }).click();
      await page.getByTestId('interview-option-0').click(); await page.getByTestId('interview-continue').click();
      await page.getByTestId('matchday-report').waitFor();
      await page.getByRole('group', { name: 'Maç raporu sekmeleri' }).getByRole('button', { name: 'Olaylar', exact: true }).click();
      const texts = await page.getByTestId('match-report-event').evaluateAll((rows) => rows.map((row) => row.querySelectorAll('span')[1]?.textContent));
      const first = texts.indexOf(sample.display[0].text);
      check('Belirsiz canlı görünüm olsa da gerçek ham partinin tüm sunum satırları raporda sırayla bulunur', first >= 0 && equal(texts.slice(first, first + sample.display.length), sample.display.map((event) => event.text)));
    } finally { await page.evaluate(() => window.__liveStore?.releaseBroadcastFailure?.()).catch(() => {}); await context.close(); }
  });

  await scenario('Oynayan yayında arka sekme duraklatması', async () => {
    const { page, context } = await open();
    try {
      const sample = await seed(page, 'save');
      await observeAudio(page); await resume(page); await watch(page); await startPlayback(page);
      await waitStages(page, sample.afterStep, 1); await waitPitches(page, sample.afterStep, 1);
      await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, value: true }); document.dispatchEvent(new Event('visibilitychange')); });
      await page.getByRole('button', { name: 'Maça devam et', exact: true }).waitFor();
      const first = (await recorded(page)).stages.length;
      await page.waitForTimeout(1100);
      check('Oynayan yayın arka sekmeye geçince kalan süre ve motor adımı durur', first === (await recorded(page)).stages.length && (await cp(page)).step === sample.afterStep && await page.getByTestId('live-phaser').getAttribute('data-paused') === 'true');
      await page.evaluate(() => { delete document.hidden; document.dispatchEvent(new Event('visibilitychange')); });
      await page.waitForTimeout(400);
      check('Sekmeye dönmek oynatmayı kendiliğinden başlatmaz', (await recorded(page)).stages.length === first && await page.getByRole('button', { name: 'Maça devam et', exact: true }).isVisible());
      await startPlayback(page); await waitStages(page, sample.afterStep, sample.raw.length);
      check('Açık devam komutu sonrası aynı gerçek parti sırasıyla sürer', matchStages((await recorded(page)).stages, sample.display, sample.afterStep));
    } finally { await context.close(); }
  });

  await scenario('Kenar komutu ve kısmi yayın yenilemesi', async () => {
    const { page, context } = await open();
    try {
      const sample = await seed(page, 'save');
      await observeAudio(page); await resume(page); await watch(page); await startPlayback(page);
      await waitStages(page, sample.afterStep, 1); await pausePlayback(page);
      await page.getByRole('button', { name: 'Kenar Talimatı' }).click();
      const drawer = page.getByRole('dialog', { name: 'Kenar Talimatı' });
      await drawer.getByRole('button', { name: 'Yüksek pres talimatı' }).click();
      const saved = await acknowledged(page);
      check('Kenar komutu etkin maç olayını bölmeden motora ve günlüğe bir kez yazılır', (await page.getByLabel('Son maç gelişmesi').innerText()).includes(sample.display[0].text) && saved.commands.filter((command) => command.type === 'TOUCHLINE_SHOUT').length === 1 && saved.view.events.at(-1).text.includes('Yüklenin') && saved.step === sample.afterStep);
      await drawer.getByRole('button', { name: 'Kapat', exact: true }).first().click();
      const beforeReload = await acknowledged(page);
      await reloadResume(page);
      const restored = await cp(page);
      check('Komuttan sonra yenilemede etkin olay ve kalan sıra korunur; komut tekrarlanmaz', (await page.getByLabel('Son maç gelişmesi').innerText()).includes(sample.display[0].text) && Number(await page.getByTestId('matchday-live').getAttribute('data-broadcast-pending')) === sample.raw.length - 1 && restored.stateHash === beforeReload.stateHash && equal(restored.commands, beforeReload.commands) && (await sounds(page)).length === 0);
      await watch(page); await startPlayback(page); await waitStages(page, sample.afterStep, sample.raw.length - 1);
      check('Komut sonrası kuyruk, kayıtlı motor olaylarının sırasını değiştirmeden boşalır', matchStages((await recorded(page)).stages, sample.display.slice(1), sample.afterStep));
    } finally { await context.close(); }
  });

  await scenario('İki gerçek kurtarış ve tribün tepkisi', async () => {
    const { page, context } = await open({ width: 390, reduced: false });
    try {
      const sample = await seed(page, 'reactions');
      await observeAudio(page); await resume(page); await watch(page);
      await page.getByRole('button', { name: 'Kulübe & Tribün' }).click();
      await page.getByRole('button', { name: 'Atmosfer açıkken maça devam et' }).click();
      await waitStages(page, sample.afterStep, sample.raw.length); await waitPitches(page, sample.afterStep, sample.raw.length);
      await page.waitForFunction(() => window.__phase2Observed.reactions.length >= 2, null, { timeout: 60000 });
      const observed = await recorded(page);
      const cues = (await sounds(page)).filter((entry) => entry.kind === 'pulse:0.6');
      const saves = sample.display.map((event, index) => ({ event, index })).filter(({ event }) => event.kind === 'save');
      // A v4 step can include earlier foul/restart lines. Check the actual
      // positions, not seed-specific sequence numbers from the older engine.
      const keeperSide = (event) => event.anim?.attackingTeamId
        ? event.side === 'home' ? 'away' : event.side === 'away' ? 'home' : null
        : event.playerId && (event.side === 'home' || event.side === 'away') ? event.side : null;
      check('Aynı adımda iki gerçek kurtarış ayrı sahne ve ses tepkisi üretir', saves.length === 2
        && matchStages(observed.stages, sample.display, sample.afterStep)
        && observed.reactions.slice(0, 2).every((entry, i) => entry.kind === 'save' && entry.side === keeperSide(saves[i].event))
        && equal(cues.slice(0, 2).map((entry) => entry.sequence), saves.map(({ index }) => String(index + 1))), `seed=${sample.seed}, ${sample.raw.map((event) => event.kind).join(' → ')}, ${JSON.stringify({ stages: observed.stages, reactions: observed.reactions, cues })}`);
      check('İki gerçek kurtarışta doğru kaleci takımı ve özgün anlatım gösterilir', saves.length === 2
        && observed.reactions.slice(0, 2).every((entry, i) => entry.side === keeperSide(saves[i].event) && entry.text.includes(saves[i].event.text)));
      await page.getByRole('button', { name: 'Atmosfer açıkken maçı duraklat' }).click();
      const prior = await page.getByTestId('live-atmosphere').getAttribute('data-reaction-sequence');
      await page.waitForTimeout(350);
      check('Atmosfer sahnesi duraklatılınca yeni tepkiye veya motor adımına geçmez', await page.getByTestId('live-atmosphere').getAttribute('data-motion') === 'paused' && await page.getByTestId('live-atmosphere').getAttribute('data-reaction-sequence') === prior && (await cp(page)).step === sample.afterStep);
      check('390 px gerçek animasyonda titreşim ve erişilebilir saha açıklaması mevcut', (await page.evaluate(() => window.__phase2Vibrations)).length >= 2 && (await page.locator('[data-testid="live-phaser"] canvas').getAttribute('aria-label')).includes('şematiktir') && await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    } finally { await context.close(); }
  });

  await scenario('Gerçek kart kararı ve yeniden açma', async () => {
    const { page, context } = await open({ width: 320, reduced: false });
    try {
      const sample = await seed(page, 'card');
      await observeAudio(page); await resume(page); await watch(page); await startPlayback(page);
      const dialog = page.getByRole('dialog', { name: 'Karar Anı' });
      await dialog.waitFor({ timeout: 20000 });
      const cardIndex = sample.display.findIndex((event) => event.kind === 'card');
      const cardText = sample.display[cardIndex].text;
      await waitStages(page, sample.afterStep, cardIndex + 1); await waitPitches(page, sample.afterStep, cardIndex + 1);
      const saved = await acknowledged(page);
      check('Adımın ortasındaki gerçek kart kendi sırasında karar penceresi açar', (await dialog.innerText()).includes(cardText)
        && matchStages((await recorded(page)).stages, sample.display.slice(0, cardIndex + 1), sample.afterStep)
        && saved.view.decision?.text === sample.raw[cardIndex].text && saved.view.decision?.text !== cardText
        && saved.view.lastDecisionShown === `${sample.raw[cardIndex].minute}:card:${sample.raw[cardIndex].text}`
        && saved.stateHash === sample.afterHash, `seed=${sample.seed}`);
      check('Kartın sesi ve izinli titreşimi tam bir kez verilir', (await sounds(page)).filter((entry) => entry.kind === 'card').length === 1 && (await page.evaluate(() => window.__phase2Vibrations)).filter((pattern) => pattern === 45).length === 1);
      const clock = await page.getByRole('timer').innerText(), before = await page.getByLabel('Son maç gelişmesi').getAttribute('data-broadcast-sequence');
      await page.waitForTimeout(650);
      check('Karar beklerken sonraki olay, saat ve motor adımı durur', clock === await page.getByRole('timer').innerText() && before === await page.getByLabel('Son maç gelişmesi').getAttribute('data-broadcast-sequence') && (await cp(page)).step === sample.afterStep);
      await reloadResume(page);
      check('Yenilenen kart penceresi ve sunulmamış satırlar korunur; ses tekrarlanmaz', await dialog.isVisible() && Number(await page.getByTestId('matchday-live').getAttribute('data-broadcast-pending')) === sample.raw.length - cardIndex - 1 && (await sounds(page)).length === 0);
      await watch(page); await dialog.getByRole('button', { name: 'Devam Et', exact: true }).click();
      await page.waitForTimeout(400);
      check('Eski duraklatma korunur; pencere kapanınca kuyruk kendiliğinden ilerlemez', (await recorded(page)).stages.length === 0 && await page.getByRole('button', { name: 'Maça devam et', exact: true }).isVisible());
      await startPlayback(page); await waitStages(page, sample.afterStep, sample.raw.length - cardIndex - 1);
      check('Karttan sonraki gerçek olay, açık devam komutuyla sırada gösterilir', matchStages((await recorded(page)).stages, sample.display.slice(cardIndex + 1), sample.afterStep) && (await sounds(page)).filter((entry) => entry.kind === 'card').length === 0);
    } finally { await context.close(); }
  });

  await scenario('Birebir aynı kararların ayrı sunumu', async () => {
    const { page, context } = await open();
    try {
      const sample = await seed(page, 'card');
      await observeAudio(page); await resume(page); await watch(page);
      // Two identical occurrences are injected into the returned UI batch;
      // this isolates sequence handling without changing the real core log.
      await page.evaluate(() => window.__liveStore.armDuplicateCardCue());
      await startPlayback(page);
      const dialog = page.getByRole('dialog', { name: 'Karar Anı' }); await dialog.waitFor();
      const index = sample.display.findIndex((event) => event.kind === 'card');
      const firstSequence = Number(await page.getByLabel('Son maç gelişmesi').getAttribute('data-broadcast-sequence'));
      const firstText = await dialog.innerText();
      const firstSaved = await acknowledged(page);
      await dialog.getByRole('button', { name: 'Devam Et', exact: true }).click();
      await page.waitForFunction((sequence) => Number(document.querySelector('[aria-label="Son maç gelişmesi"]')?.getAttribute('data-broadcast-sequence')) === sequence + 1 && !!document.querySelector('[role="dialog"] h2')?.textContent?.includes('Karar Anı'), firstSequence, { timeout: 12000 });
      const secondText = await dialog.innerText();
      await waitPitches(page, sample.afterStep, index + 2);
      const observed = await recorded(page);
      const cards = observed.stages.filter((entry) => entry.step === sample.afterStep && entry.kind === 'card');
      const secondSaved = await acknowledged(page);
      check('Enjekte edilen birebir aynı ham kartlar iki ayrı kararda kendi gösterim cümlesini açar', cards.length === 2
        && equal(cards.map((entry) => entry.sequence), [firstSequence, firstSequence + 1])
        && firstText.includes(cards[0].text) && secondText.includes(cards[1].text)
        && firstSaved.view.decision?.text === sample.raw[index].text && secondSaved.view.decision?.text === sample.raw[index].text
        && secondSaved.view.events.slice(sample.priorCount).filter((event) => event.text === sample.raw[index].text).length === 2);
      check('Aynı kart iki ayrı saha ve ses işareti üretir; motor hash değeri değişmez', observed.pitches.filter((entry) => entry.step === sample.afterStep && entry.kind === 'card').length === 2 && equal((await sounds(page)).filter((entry) => entry.kind === 'card').map((entry) => Number(entry.sequence)), [firstSequence, firstSequence + 1]) && secondSaved.stateHash === sample.afterHash);
      await dialog.getByRole('button', { name: 'Devam Et', exact: true }).click();
      await waitStages(page, sample.afterStep, sample.raw.length + 1);
      check('İkinci aynı kararın ardından gerçek sonraki satır gösterilir', (await recorded(page)).stages.filter((entry) => entry.step === sample.afterStep).at(-1).text === sample.display.at(-1).text);
    } finally { await page.evaluate(() => window.__liveStore?.releaseBroadcastFailure?.()).catch(() => {}); await context.close(); }
  });

  await scenario('Gerçek v4 VAR kararı', async () => {
    const { page, context } = await open();
    try {
      const sample = await seed(page, 'var-v4');
      await observeAudio(page); await resume(page); await watch(page); await startPlayback(page);
      const dialog = page.getByRole('dialog', { name: 'VAR İncelemesi' }); await dialog.waitFor();
      const index = sample.display.findIndex((event) => event.kind === 'var');
      const saved = await acknowledged(page);
      check('Eski v4 maçın gerçek VAR kararı kendi sırasıyla ve gol kutlaması olmadan açılır', saved.input.ruleset === 'possession-v4'
        && index >= 0 && (await dialog.innerText()).includes(sample.display[index].text) && saved.stateHash === sample.afterHash
        && matchStages((await recorded(page)).stages, sample.display.slice(0, index + 1), sample.afterStep)
        && (await sounds(page)).filter((entry) => entry.kind === 'var').length === 1
        && !(await sounds(page)).some((entry) => entry.kind === 'goal'), `seed=${sample.seed}`);
      await dialog.getByRole('button', { name: 'Devam Et', exact: true }).click();
      await waitStages(page, sample.afterStep, sample.raw.length);
      check('v4 VAR sonrası aynı gerçek adım sırası korunur', matchStages((await recorded(page)).stages, sample.display, sample.afterStep));
    } finally { await context.close(); }
  });

  await scenario('Gerçek VAR ve sakatlık partileri', async () => {
    const { page, context } = await open();
    try {
      // Keep the known genuine v3 VAR → injury batch as a historical replay
      // regression; v4 VAR delivery is exercised separately below.
      const sample = await seed(page, 'var', false, false, true);
      await observeAudio(page); await resume(page); await watch(page); await startPlayback(page);
      const dialog = page.getByRole('dialog', { name: 'VAR İncelemesi' }); await dialog.waitFor();
      const index = sample.display.findIndex((event) => event.kind === 'var');
      check('Eski v3 maçın gerçek VAR kararı sonraki sakatlıktan önce ve gol kutlaması olmadan gösterilir', index < sample.raw.length - 1 && (await dialog.innerText()).includes(sample.display[index].text) && (await sounds(page)).filter((entry) => entry.kind === 'var').length === 1 && !(await sounds(page)).some((entry) => entry.kind === 'goal'), `seed=${sample.seed}, ${sample.raw.map((event) => event.kind).join(' → ')}`);
      check('VAR kararı açıkken skor ve motor hash gerçek sonuçla aynıdır', await page.getByLabel(`Skor ${sample.score[0]} - ${sample.score[1]}`).isVisible() && (await acknowledged(page)).stateHash === sample.afterHash);
      await dialog.getByRole('button', { name: 'Devam Et', exact: true }).click();
      await waitStages(page, sample.afterStep, sample.raw.length);
      check('VAR sonrasındaki gerçek olay da aynı adım sırasıyla gösterilir', matchStages((await recorded(page)).stages, sample.display, sample.afterStep));
    } finally { await context.close(); }
    const second = await open();
    try {
      const sample = await seed(second.page, 'injury');
      await observeAudio(second.page); await resume(second.page); await watch(second.page); await startPlayback(second.page);
      const injury = second.page.getByRole('dialog', { name: 'Sakatlık Kararı' }); await injury.waitFor();
      const injuryIndex = sample.display.findIndex((event) => event.kind === 'injury');
      const injurySaved = await acknowledged(second.page);
      check('Gerçek çok olaylı adımda sakatlık görünür metni ve ham karar kimliği birlikte korunur',
        injuryIndex >= 0 && (await injury.innerText()).includes(sample.display[injuryIndex].text)
        && injurySaved.view.decision?.text === sample.raw[injuryIndex].text
        && injurySaved.view.lastDecisionShown === `${sample.raw[injuryIndex].minute}:injury:${sample.raw[injuryIndex].text}`
        && matchStages((await recorded(second.page)).stages, sample.display, sample.afterStep) && injurySaved.stateHash === sample.afterHash, `seed=${sample.seed}`);
      await reloadResume(second.page);
      check('Sakatlık kararı yenilendikten sonra görünür metin ve ham oyuncu kimliğini korur',
        await injury.isVisible() && (await injury.innerText()).includes(sample.display[injuryIndex].text)
        && (await acknowledged(second.page)).view.decision?.playerId === sample.raw[injuryIndex].playerId);
      await injury.getByRole('button', { name: /Dönüşünü bekle/ }).click();
      const saved = await acknowledged(second.page);
      check('Sakatlık tercihi motor komutuna bir kez yazılır; aynı pencere tekrar açılmaz', saved.commands.filter((command) => command.type === 'WAIT_INJURED').length === 1 && !(await injury.count()));
    } finally { await second.context.close(); }
  });

  await scenario('Gerçek sakat kaleci ve geçici kaleci ekranı', async () => {
    const { page, context } = await open({ width: 390 });
    try {
      const sample = await page.evaluate(() => window.__liveStore.seedKeeperView());
      await observeAudio(page); await resume(page);
      let saved = await acknowledged(page);
      const injury = page.getByRole('dialog', { name: 'Sakatlık Kararı' });
      check('Eski görünümde gösterilmiş, çözümlenmemiş gerçek sakatlık açıkça geri getirilir',
        sample.awaiting.includes(sample.keeperId) && sample.awaiting.includes(saved.view.decision?.playerId)
        && saved.stateHash === sample.stateHash && saved.view.paused && await injury.isVisible(), `bekleyen=${sample.awaiting.length}`);
      const chosen = [];
      for (let index = 0; index < sample.awaiting.length; index++) {
        const id = saved.view.decision?.playerId;
        if (!id || !sample.awaiting.includes(id) || chosen.includes(id)) throw new Error('Bekleyen gerçek sakatlık sırası tutarsız');
        await injury.getByRole('button', { name: /Dönüşünü bekle/ }).click();
        await page.waitForFunction((count) => window.__liveStore.snapshot().liveMatchCheckpoint?.commands.filter((command) => command.type === 'WAIT_INJURED').length === count, index + 1);
        saved = await acknowledged(page); chosen.push(id);
      }
      check('Tüm kurtarılan sakatlıklar yalnız açık kullanıcı seçimiyle çözülür',
        equal([...chosen].sort(), [...sample.awaiting].sort()) && !saved.view.decision && saved.view.paused
        && saved.commands.filter((command) => command.type === 'WAIT_INJURED').length === chosen.length);
      const treatedHash = saved.stateHash;
      await page.getByRole('tab', { name: 'Reytingler ve Karne' }).click();
      const original = page.locator(`[data-live-player-id="${sample.keeperId}"]`);
      const temp = page.locator(`[data-live-player-id="${sample.temporaryId}"]`);
      check('Gerçek sakat GK tedavide, kurtarış yapan aktif saha oyuncusu geçici kaleci olarak gösterilir',
        sample.saves > 0 && sample.temporaryGroup !== 'GK' && (await original.innerText()).includes('Tedavi kenarında')
        && (await temp.innerText()).includes('Geçici kaleci') && (await cp(page)).stateHash === treatedHash,
        `seed=${sample.seed}, kurtarış=${sample.saves}`);
      await acknowledged(page); await reloadResume(page);
      check('Gerçek IndexedDB yenilemesi geçici rolü ve sakat kaleci durumunu yeniden türetir',
        (await original.innerText()).includes('Tedavi kenarında') && (await temp.innerText()).includes('Geçici kaleci')
        && (await cp(page)).input.ruleset === 'match-flow-v8' && (await cp(page)).stateHash === treatedHash
        && !(await injury.count()) && (await sounds(page)).length === 0);
    } finally { await context.close(); }
  });

  await scenario('Gol rotası, duraklatma, tablo ve IndexedDB yenilemesi', async () => {
    const { page, context } = await open({ width: 320, reduced: false });
    try {
      await prepareLeague(page);
      const sample = await seed(page, 'goal');
      await observeAudio(page); await resume(page); await watchGoal(page, sample, 'start'); await startPlayback(page);
      await page.waitForFunction(() => window.__goalTrace?.paused && !!document.querySelector('button[aria-label="Maça devam et"]'), null, { timeout: 60000 });
      const first = await acknowledged(page), trace = await page.evaluate(() => window.__goalTrace);
      check('Gerçek tek gollü adımın hareketi başlarken skor, anlatım ve ses golü önceden açıklamaz',
        sample.raw.length === 1 && sample.raw[0].path.length >= 3 && trace.target > 0 && trace.violations.length === 0
        && await page.getByLabel(`Skor ${sample.beforeScore[0]} - ${sample.beforeScore[1]}`).isVisible()
        && (await page.getByLabel('Son maç gelişmesi').innerText()).includes('Atak sonuçlanıyor')
        && !(await sounds(page)).some((entry) => entry.kind === 'goal')
        && first.view.events.length === sample.priorCount && first.stateHash === sample.afterHash,
        `seed=${sample.seed}, ${sample.beforeScore.join('-')} → ${sample.score.join('-')}, rota=${sample.raw[0].path.join('/')}, ${JSON.stringify(trace.seen)}`);
      await page.waitForTimeout(1100);
      check('Duraklatılmış gerçek rota bitmez; skor ve kaydedilmiş önek sabit kalır',
        await page.getByLabel(`Skor ${sample.beforeScore[0]} - ${sample.beforeScore[1]}`).isVisible()
        && Number(await page.getByTestId('live-phaser').getAttribute('data-resolved-sequence') ?? 0) < trace.target
        && (await acknowledged(page)).view.events.length === sample.priorCount);
      await page.getByRole('tab', { name: 'Canlı Puan Durumu' }).click();
      check('Canlı lig tablosu da henüz sunulmuş eski skordan hesaplanır', await projectedTableMatches(page, sample, sample.beforeScore));
      await page.getByRole('dialog', { name: 'Canlı Puan Durumu' }).getByRole('button', { name: 'Kapat' }).click();
      await page.getByRole('button', { name: '4 kat hız' }).click();
      const saved = await acknowledged(page);
      await reloadResume(page);
      check('Gerçek IndexedDB yenilemesi uçuşta tek golü şema eklemeden ve eski skorla kurtarır',
        saved.schema === 'hm26-live-checkpoint-v1' && saved.input.ruleset === 'match-flow-v8'
        && (await cp(page)).stateHash === sample.afterHash && await page.getByTestId('matchday-live').getAttribute('data-broadcast-pending') === '1'
        && await page.getByLabel(`Skor ${sample.beforeScore[0]} - ${sample.beforeScore[1]}`).isVisible()
        && await page.getByRole('button', { name: 'Maça devam et', exact: true }).isVisible() && (await sounds(page)).length === 0);
      await watchGoal(page, sample, 'reveal'); await startPlayback(page);
      await page.waitForFunction(() => window.__goalTrace?.paused && !!document.querySelector('button[aria-label="Maça devam et"]'), null, { timeout: 60000 });
      const final = await acknowledged(page), complete = await page.evaluate(() => window.__goalTrace);
      check('Yenilenen ve hızlandırılan rota gerçekten bitince skor, gerçek gol anlatımı ve sesi bir kez açılır',
        complete.target > 0 && complete.violations.length === 0
        && complete.seen.some((frame) => frame.resolved >= complete.target && frame.score === `Skor ${sample.score[0]} - ${sample.score[1]}`)
        && await page.getByLabel(`Skor ${sample.score[0]} - ${sample.score[1]}`).isVisible()
        && (await page.getByLabel('Son maç gelişmesi').innerText()).includes(sample.display[0].text)
        && (await sounds(page)).filter((entry) => entry.kind === 'goal').length === 1
        && final.view.events.slice(sample.priorCount).filter((event) => event.kind === 'goal').length === 1
        && final.stateHash === sample.afterHash, JSON.stringify(complete.seen));
      const reaction = page.getByTestId('live-touchline-line');
      const reactionText = await reaction.innerText();
      const stageMetrics = await page.getByLabel('Son maç gelişmesi').evaluate((stage) => {
        const copy = stage.querySelector('.live-stage__copy'), line = stage.querySelector('[data-testid="live-touchline-line"]');
        const p = copy.querySelector('p'), stageRect = stage.getBoundingClientRect(), lineRect = line.getBoundingClientRect();
        const copyRect = copy.getBoundingClientRect(), consoleRect = document.querySelector('.live-console').getBoundingClientRect();
        return { overflow: document.documentElement.scrollWidth > innerWidth, lineClamped: getComputedStyle(p).webkitLineClamp !== 'none',
          contentFits: copy.scrollHeight <= copy.clientHeight + 1, lineVisible: lineRect.bottom <= copyRect.bottom + 1,
          bottom: stageRect.bottom, consoleTop: consoleRect.top, focusable: copy.tabIndex === 0, width: innerWidth,
          rects: { stage: stageRect.toJSON(), copy: copyRect.toJSON(), text: p.getBoundingClientRect().toJSON(), reaction: lineRect.toJSON() },
          scroll: { top: copy.scrollTop, height: copy.scrollHeight, client: copy.clientHeight },
          shrink: { text: getComputedStyle(p).flexShrink, reaction: getComputedStyle(line).flexShrink } };
      });
      check('320 px gol sonrası isimlendirilmemiş oyuncu canlandırması anlatımla birlikte kırpılmadan görünür',
        /Oyuncu · canlandırma:/.test(reactionText) && (await reaction.getAttribute('aria-label')).startsWith('Oyuncu tepkisi, canlandırma:')
        && !stageMetrics.overflow && !stageMetrics.lineClamped && stageMetrics.contentFits && stageMetrics.lineVisible
        && stageMetrics.bottom <= stageMetrics.consoleTop + 1 && stageMetrics.focusable, JSON.stringify(stageMetrics));
      await page.getByRole('button', { name: 'Maç günlüğünü aç' }).click();
      const feedText = await page.getByRole('log', { name: 'Maç olay akışı' }).innerText();
      const phrase = reactionText.replace(/^Oyuncu · canlandırma:\s*/, '');
      check('Görünmüş golün aynı oyuncu canlandırması maç günlüğünde açıkça etiketlenir',
        feedText.includes(sample.display[0].text) && feedText.includes('Oyuncu tepkisi · canlandırma:') && feedText.includes(phrase));
      await page.getByRole('dialog', { name: 'Spiker ve Maç Günlüğü' }).getByRole('button', { name: 'Kapat' }).click();
      for (const size of [{ width: 568, height: 320 }, { width: 844, height: 390 }, { width: 915, height: 412 }]) {
        await page.setViewportSize(size);
        // Let the resize re-render settle before focusing; a focus taken mid-commit can be dropped.
        await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        const copy = page.getByRole('region', { name: 'Canlı anlatım ve oyuncu tepkisi' });
        await copy.focus();
        await page.keyboard.press('End');
        // End can animate a scroll; inspect the committed end position rather
        // than racing the browser's scroll animation on the next round trip.
        await page.waitForFunction(() => {
          const copy = document.querySelector('.live-stage__copy');
          return copy && copy.scrollTop + copy.clientHeight >= copy.scrollHeight - 1;
        }, null, { timeout: 5000 });
        const landscape = await page.getByLabel('Son maç gelişmesi').evaluate((stage) => {
          const copy = stage.querySelector('.live-stage__copy'), line = stage.querySelector('[data-testid="live-touchline-line"]');
          const text = copy.querySelector('p'), box = stage.getBoundingClientRect(), visible = copy.getBoundingClientRect(), lineBox = line.getBoundingClientRect();
          const consoleBox = document.querySelector('.live-console').getBoundingClientRect(), pitch = document.querySelector('.live-pitch-frame').getBoundingClientRect();
          const button = stage.querySelector('button'), buttonBox = button.getBoundingClientRect();
          const hit = document.elementFromPoint(buttonBox.left + buttonBox.width / 2, buttonBox.top + buttonBox.height / 2);
          return { width: innerWidth, height: innerHeight, overflow: document.documentElement.scrollWidth > innerWidth,
            focus: document.activeElement === copy, lineClamped: getComputedStyle(text).webkitLineClamp !== 'none',
            atEnd: copy.scrollTop + copy.clientHeight >= copy.scrollHeight - 1,
            reactionVisible: lineBox.top >= visible.top - 1 && lineBox.bottom <= visible.bottom + 1,
            text: text.textContent, bottom: box.bottom, consoleTop: consoleBox.top, pitchWidth: pitch.width, pitchHeight: pitch.height,
            buttonWidth: buttonBox.width, buttonHeight: buttonBox.height, buttonInBand: buttonBox.top >= box.top && buttonBox.bottom <= box.bottom,
            buttonClickable: !!hit && (hit === button || button.contains(hit)), scroll: { top: copy.scrollTop, height: copy.scrollHeight, client: copy.clientHeight } };
        });
        check(`${size.width}×${size.height} yatay ekranda saha ve kontroller korunur; uzun yazı klavyeyle kaydırılabilir`,
          !landscape.overflow && landscape.focus && !landscape.lineClamped && landscape.atEnd && landscape.reactionVisible
          && landscape.text === sample.display[0].text && landscape.bottom <= landscape.consoleTop + 1
          && landscape.pitchWidth > 30 && landscape.pitchHeight > 30 && landscape.buttonWidth >= 44 && landscape.buttonHeight >= 44
          && landscape.buttonInBand && landscape.buttonClickable, JSON.stringify(landscape));
        if (size.width === 568) {
          await page.getByRole('button', { name: 'Maç günlüğünü aç' }).click();
          const landscapeFeed = await page.getByRole('log', { name: 'Maç olay akışı' }).innerText();
          check('Kısa yatay ekranda maç günlüğü düğmesi gerçekten açılır ve tam replikleri gösterir',
            landscapeFeed.includes(sample.display[0].text) && landscapeFeed.includes(phrase));
          await page.getByRole('dialog', { name: 'Spiker ve Maç Günlüğü' }).getByRole('button', { name: 'Kapat' }).click();
        }
      }
      await page.setViewportSize({ width: 320, height: 720 });
      await page.getByRole('tab', { name: 'Canlı Puan Durumu' }).click();
      check('Gol yayımlandıktan sonra aynı canlı tablo yeni skorla güncellenir', await projectedTableMatches(page, sample, sample.score));
      check('320 px animasyonlu görünüm yatay taşmıyor', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    } finally { await context.close(); }
  });

  await scenario('Kurtarıştan sonra kuyruktaki gerçek gol', async () => {
    const { page, context } = await open({ reduced: false });
    try {
      const sample = await seed(page, 'goal-queued');
      await observeAudio(page); await resume(page); await watch(page); await pauseAtCue(page, sample.afterStep, 'save'); await startPlayback(page);
      await page.waitForFunction(() => window.__firstCuePaused && !!document.querySelector('button[aria-label="Maça devam et"]'), null, { timeout: 60000 });
      const first = await acknowledged(page);
      check('Gerçek kurtarış gösterilirken daha sonraki korner golü skora veya sese sızmaz',
        sample.raw[0].kind === 'save' && sample.raw.slice(1).some((event) => event.kind === 'goal')
        && matchStages((await recorded(page)).stages, sample.display.slice(0, 1), sample.afterStep)
        && first.view.events.length === sample.priorCount + 1
        && Number(await page.getByTestId('matchday-live').getAttribute('data-broadcast-pending')) === sample.raw.length - 1
        && await page.getByLabel(`Skor ${sample.beforeScore[0]} - ${sample.beforeScore[1]}`).isVisible()
        && !(await sounds(page)).some((entry) => entry.kind === 'goal'), `seed=${sample.seed}, ${sample.raw.map((event) => event.kind).join(' → ')}`);
      await reloadResume(page);
      const pending = Number(await page.getByTestId('matchday-live').getAttribute('data-broadcast-pending'));
      check('Kurtarış sonrası yenilemede gol kuyruğu ve eski skor korunur',
        pending === sample.raw.length - 1 && await page.getByLabel(`Skor ${sample.beforeScore[0]} - ${sample.beforeScore[1]}`).isVisible(),
        `bekleyen=${pending}/${sample.raw.length - 1}`);
      await page.getByRole('button', { name: '4 kat hız' }).click(); await watch(page); await watchGoal(page, sample, 'reveal'); await startPlayback(page);
      await page.waitForFunction(() => window.__goalTrace?.paused && !!document.querySelector('button[aria-label="Maça devam et"]'), null, { timeout: 60000 });
      await page.waitForFunction(() => window.__phase2Observed.stages.some((entry) => entry.kind === 'goal')
        && window.__liveStore.broadcastSounds().some((entry) => entry.kind === 'goal'), null, { timeout: 60000 });
      const current = await acknowledged(page);
      await page.waitForTimeout(300);
      const goalStages = (await recorded(page)).stages.filter((entry) => entry.kind === 'goal');
      const goalSounds = (await sounds(page)).filter((entry) => entry.kind === 'goal');
      const trace = await page.evaluate(() => window.__goalTrace);
      check('Kalan gerçek gol ve skoru kendi sırasında, tek gol sesiyle sunulur',
        trace.paused && trace.target > 0 && trace.violations.length === 0
        && goalStages.length === 1 && goalStages[0].text === sample.display.find((event) => event.kind === 'goal').text
        && goalSounds.length === 1 && current.stateHash === sample.afterHash
        && current.view.events.slice(sample.priorCount).filter((event) => event.kind === 'goal').length === 1
        && await page.getByLabel(`Skor ${sample.score[0]} - ${sample.score[1]}`).isVisible(),
        `sahneler=${JSON.stringify(goalStages)}, sesler=${JSON.stringify(goalSounds)}, hash=${current.stateHash}/${sample.afterHash}, adım=${current.step}/${sample.afterStep}, ihlal=${JSON.stringify(trace.violations)}`);
    } finally { await context.close(); }
  });

  await scenario('Yavaş gerçek kurtarış ve sonraki kuyruk', async () => {
    const { page, context } = await open({ width: 320, reduced: false, criticalSlowdown: false });
    try {
      const sample = await seed(page, 'goal-queued');
      await resume(page);
      await page.getByRole('button', { name: '4 kat hız' }).click();
      await acknowledged(page);
      await observeAudio(page); await watch(page);
      await page.evaluate(async () => {
        await window.__liveStore.armSlowBroadcastPitch('save', 0.5);
        // Trace actual Phaser frames if the bounded watchdog wins the race.
        const { PitchScene } = await import('/src/components/assets/PhaserPitch.tsx');
        const original = PitchScene.prototype.playPossession;
        window.__slowPossessionFrames = [];
        PitchScene.prototype.playPossession = function (...args) {
          window.__slowPossessionLength = args[0].actions.length;
          const result = original.apply(this, args);
          const observe = () => {
            window.__slowPossessionFrames.push({ time: performance.now(), progress: this.trailProgress,
              index: this.possessionFocus?.index ?? null, phase: this.possessionFocus?.phase ?? null });
            if (!this.possessionFocus || window.__slowPossessionFrames.length > 400) this.events.off('postupdate', observe);
          };
          this.events.on('postupdate', observe);
          return result;
        };
      });
      await traceCueLifecycle(page);
      await page.evaluate((expectedStep) => {
        window.__slowSaveTrace = { target: 0, violations: [] };
        const sampleNow = () => {
          const pitch = document.querySelector('[data-testid="live-phaser"]');
          const live = document.querySelector('[data-testid="matchday-live"]');
          const step = Number(live?.getAttribute('data-engine-step'));
          const presented = Number(pitch?.getAttribute('data-presented-sequence')) || 0;
          const resolved = Number(pitch?.getAttribute('data-resolved-sequence')) || 0;
          if (!window.__slowSaveTrace.target && step === expectedStep && pitch?.getAttribute('data-presented-kind') === 'save') {
            window.__slowSaveTrace.target = presented;
          }
          const target = window.__slowSaveTrace.target;
          if (target && resolved < target && (step !== expectedStep || presented !== target)) {
            window.__slowSaveTrace.violations.push({ step, presented, resolved });
          }
        };
        const observer = new MutationObserver(sampleNow);
        observer.observe(document.body, { subtree: true, attributes: true, childList: true });
        window.__slowSaveObserver = observer;
      }, sample.afterStep);
      await startPlayback(page);
      await page.waitForFunction((step) => {
        const pitch = document.querySelector('[data-testid="live-phaser"]');
        return Number(document.querySelector('[data-testid="matchday-live"]')?.getAttribute('data-engine-step')) === step
          && pitch?.getAttribute('data-presented-kind') === 'save';
      }, sample.afterStep, { timeout: 60000 });
      const sequence = Number(await page.getByTestId('live-phaser').getAttribute('data-presented-sequence'));
      await page.waitForTimeout(350); // greater than the normal 240 ms 4× save dwell
      const held = await page.evaluate(() => ({
        step: Number(document.querySelector('[data-testid="matchday-live"]')?.getAttribute('data-engine-step')),
        pending: Number(document.querySelector('[data-testid="matchday-live"]')?.getAttribute('data-broadcast-pending')),
        sequence: Number(document.querySelector('[data-testid="live-phaser"]')?.getAttribute('data-presented-sequence')),
        resolved: Number(document.querySelector('[data-testid="live-phaser"]')?.getAttribute('data-resolved-sequence') ?? 0),
        slowed: window.__liveStore.slowBroadcastPitchApplied(), lifecycle: window.__cueLifecycle,
      }));
      check('Yavaş gerçek kurtarış tamamlanmadan aynı adımdaki sonraki olay ve gol gösterilmez',
        sample.raw[0].kind === 'save' && (sample.raw[0].path?.length ?? 0) > 1 && sample.raw.slice(1).some((event) => event.kind === 'goal')
        && held.slowed && held.step === sample.afterStep && held.pending === sample.raw.length - 1
        && held.sequence === sequence && held.resolved < sequence && held.lifecycle.every((event) => event.sequence !== sequence)
        && await page.getByLabel(`Skor ${sample.beforeScore[0]} - ${sample.beforeScore[1]}`).isVisible()
        && !(await sounds(page)).some((entry) => entry.kind === 'goal'),
        `seed=${sample.seed}, rota=${sample.raw[0].path?.join('/')}, ${JSON.stringify(held)}`);
      try {
        await page.waitForFunction((seq) => Number(document.querySelector('[data-testid="live-phaser"]')?.getAttribute('data-resolved-sequence') ?? 0) >= seq, sequence, { timeout: 60000 });
      } catch (error) {
        console.error('Yavaş kurtarış tanısı:', JSON.stringify(await page.evaluate(() => ({
          fallback: document.body.textContent.includes('Saha animasyonu yüklenemedi'),
          step: document.querySelector('[data-testid="matchday-live"]')?.getAttribute('data-engine-step'),
          stage: document.querySelector('[aria-label="Son maç gelişmesi"]')?.textContent,
          pitch: document.querySelector('[data-testid="live-phaser"]')?.outerHTML.slice(0, 500),
          actions: window.__slowPossessionLength, frames: window.__slowPossessionFrames?.slice(-8), trace: window.__slowSaveTrace,
        }))));
        throw error;
      }
      await page.evaluate(() => window.__liveStore.releaseBroadcastFailure());
      await waitStages(page, sample.afterStep, sample.display.length);
      const trace = await page.evaluate(() => { window.__slowSaveObserver?.disconnect(); return { ...window.__slowSaveTrace, lifecycle: window.__cueLifecycle }; });
      const lifecycle = trace.lifecycle.filter((event) => event.sequence === sequence);
      check('Kurtarış rotasından sonra gerçek kuyruk kayıt sırasıyla devam eder', trace.target === sequence && trace.violations.length === 0
        && lifecycle.length === 1 && lifecycle[0].action === 'resolve' && lifecycle[0].progress === 1
        && matchStages((await recorded(page)).stages, sample.display, sample.afterStep)
        && !(await page.getByText('Saha animasyonu yüklenemedi').count()), JSON.stringify(trace));
    } finally { await page.evaluate(() => { window.__slowSaveObserver?.disconnect(); window.__liveStore?.releaseBroadcastFailure?.(); }).catch(() => {}); await context.close(); }
  });

  await scenario('Yavaş gerçek geri pas ve yayın sınırı', async () => {
    const { page, context } = await open({ width: 320, reduced: false });
    try {
      const sample = await page.evaluate(() => window.__liveStore.seedPossessionPhase3('backpass', true));
      await resume(page);
      await page.getByRole('button', { name: '4 kat hız' }).click();
      await acknowledged(page);
      await page.evaluate(() => window.__liveStore.armSlowBroadcastPitch('backpass'));
      await traceCueLifecycle(page);
      await page.evaluate((expectedStep) => {
        window.__slowRouteTrace = { target: 0, violations: [] };
        const sampleNow = () => {
          const pitch = document.querySelector('[data-testid="live-phaser"]');
          const step = Number(document.querySelector('[data-testid="matchday-live"]')?.getAttribute('data-engine-step'));
          const presented = Number(pitch?.getAttribute('data-presented-sequence')) || 0;
          const resolved = Number(pitch?.getAttribute('data-resolved-sequence')) || 0;
          if (!window.__slowRouteTrace.target && step === expectedStep && pitch?.getAttribute('data-presented-signal') === 'backpass') {
            window.__slowRouteTrace.target = presented;
          }
          const target = window.__slowRouteTrace.target;
          if (target && resolved < target && (step !== expectedStep || presented !== target)) {
            window.__slowRouteTrace.violations.push({ step, presented, resolved });
          }
        };
        const observer = new MutationObserver(sampleNow);
        observer.observe(document.body, { subtree: true, attributes: true, childList: true });
        window.__slowRouteObserver = observer;
      }, sample.step);
      await startPlayback(page);
      await page.waitForFunction((step) => {
        const pitch = document.querySelector('[data-testid="live-phaser"]');
        return Number(document.querySelector('[data-testid="matchday-live"]')?.getAttribute('data-engine-step')) === step
          && pitch?.getAttribute('data-presented-signal') === 'backpass';
      }, sample.step, { timeout: 60000 });
      const sequence = Number(await page.getByTestId('live-phaser').getAttribute('data-presented-sequence'));
      await page.waitForTimeout(350); // greater than the normal 200 ms 4× dwell
      const held = await page.evaluate(() => ({
        step: Number(document.querySelector('[data-testid="matchday-live"]')?.getAttribute('data-engine-step')),
        sequence: Number(document.querySelector('[data-testid="live-phaser"]')?.getAttribute('data-presented-sequence')),
        resolved: Number(document.querySelector('[data-testid="live-phaser"]')?.getAttribute('data-resolved-sequence') ?? 0),
        slowed: window.__liveStore.slowBroadcastPitchApplied(), lifecycle: window.__cueLifecycle,
      }));
      check('4× gerçek geri pas yavaş sahada bitmeden sonraki motor adımı başlamaz', held.slowed
        && sample.fact?.type === 'BACKPASS_COMPLETED' && held.step === sample.step && held.sequence === sequence && held.resolved < sequence
        && held.lifecycle.every((event) => event.sequence !== sequence),
        `seed=${sample.seed}, hedef adım=${sample.step}, ${JSON.stringify(held)}`);
      await page.waitForFunction((seq) => Number(document.querySelector('[data-testid="live-phaser"]')?.getAttribute('data-resolved-sequence') ?? 0) >= seq, sequence, { timeout: 60000 });
      await page.evaluate(() => window.__liveStore.releaseBroadcastFailure());
      await page.waitForFunction((step) => Number(document.querySelector('[data-testid="matchday-live"]')?.getAttribute('data-engine-step')) > step, sample.step, { timeout: 60000 });
      const trace = await page.evaluate(() => { window.__slowRouteObserver?.disconnect(); return { ...window.__slowRouteTrace, lifecycle: window.__cueLifecycle }; });
      const lifecycle = trace.lifecycle.filter((event) => event.sequence === sequence);
      check('Gerçek rota tamamlanınca yayın beklemeden devam eder; saha yedeğe düşmez', trace.target === sequence && trace.violations.length === 0
        && lifecycle.length === 1 && lifecycle[0].action === 'resolve' && lifecycle[0].progress === 1
        && await page.getByTestId('live-phaser').count() === 1 && !(await page.getByText('Saha animasyonu yüklenemedi').count()), JSON.stringify(trace));
    } finally { await page.evaluate(() => { window.__slowRouteObserver?.disconnect(); window.__liveStore?.releaseBroadcastFailure?.(); }).catch(() => {}); await context.close(); }
  });

  await scenario('Takılan gerçek geri pas ve güvenli yedek', async () => {
    const { page, context } = await open({ width: 320, reduced: false });
    try {
      const sample = await page.evaluate(() => window.__liveStore.seedPossessionPhase3('backpass', true));
      await resume(page);
      await page.getByRole('button', { name: '4 kat hız' }).click();
      await acknowledged(page);
      await page.evaluate(() => window.__liveStore.armStalledPossessionPitch());
      await startPlayback(page);
      await page.waitForFunction((step) => {
        const pitch = document.querySelector('[data-testid="live-phaser"]');
        return Number(document.querySelector('[data-testid="matchday-live"]')?.getAttribute('data-engine-step')) === step
          && pitch?.getAttribute('data-presented-signal') === 'backpass';
      }, sample.step, { timeout: 60000 });
      const sequence = Number(await page.getByTestId('live-phaser').getAttribute('data-presented-sequence'));
      await page.waitForTimeout(350);
      const heldStep = Number(await page.getByTestId('matchday-live').getAttribute('data-engine-step'));
      check('Çözümlenmeyen gol dışı saha işareti sonraki motor adımını bekletir', heldStep === sample.step
        && Number(await page.getByTestId('live-phaser').getAttribute('data-resolved-sequence') ?? 0) < sequence,
        `seed=${sample.seed}, adım=${heldStep}/${sample.step}`);
      await pausePlayback(page); await acknowledged(page);
      await page.waitForTimeout(2800);
      check('Duraklatma saha zaman aşımını da durdurur', await page.getByRole('button', { name: 'Maça devam et', exact: true }).isVisible()
        && !(await page.getByText('Saha animasyonu yüklenemedi').count())
        && Number(await page.getByTestId('matchday-live').getAttribute('data-engine-step')) === sample.step);
      await startPlayback(page);
      await page.getByText('Saha animasyonu yüklenemedi').waitFor({ timeout: 60000 });
      await page.waitForFunction((step) => Number(document.querySelector('[data-testid="matchday-live"]')?.getAttribute('data-engine-step')) > step, sample.step, { timeout: 60000 });
      check('Çözülemeyen gol dışı işaret zaman aşımında yedeğe geçer ve kariyeri kilitlemez',
        await page.getByText('Saha animasyonu yüklenemedi').isVisible());
    } finally { await page.evaluate(() => window.__liveStore?.releaseBroadcastFailure?.()).catch(() => {}); await context.close(); }
  });

  await scenario('Rota yok, azaltılmış hareket ve saha yedeği', async () => {
    const reduced = await open({ reduced: true });
    try {
      const sample = await seed(reduced.page, 'goal-no-route');
      await observeAudio(reduced.page); await resume(reduced.page); await reduced.page.getByRole('button', { name: '4 kat hız' }).click();
      await watch(reduced.page); await startPlayback(reduced.page);
      await reduced.page.getByLabel(`Skor ${sample.score[0]} - ${sample.score[1]}`).waitFor({ timeout: 60000 });
      check('Kaydedilmiş rotası olmayan gerçek gol azaltılmış harekette kilitlenmeden duyurulur',
        sample.raw.some((event) => event.kind === 'goal' && !event.path?.length)
        && (await recorded(reduced.page)).stages.some((entry) => entry.kind === 'goal')
        && (await sounds(reduced.page)).filter((entry) => entry.kind === 'goal').length === 1
        && (await reduced.page.evaluate(() => window.__phase2Vibrations)).length === 0, `seed=${sample.seed}`);
    } finally { await reduced.context.close(); }
    const fallback = await open({ reduced: false });
    try {
      await fallback.page.route('**/src/components/assets/PhaserPitch.tsx*', (route) => route.abort());
      await fallback.page.evaluate(() => sessionStorage.setItem('m26_chunk_reload_phaser-pitch', '1'));
      const sample = await seed(fallback.page, 'goal');
      await observeAudio(fallback.page); await resume(fallback.page, false);
      await fallback.page.getByText('Saha animasyonu yüklenemedi').waitFor();
      await startPlayback(fallback.page);
      await fallback.page.getByLabel(`Skor ${sample.score[0]} - ${sample.score[1]}`).waitFor({ timeout: 60000 });
      check('Phaser yüklenemeyince gerçek gol metin yedeğinde duyurulur ve maç kilitlenmez',
        (await fallback.page.getByLabel('Son maç gelişmesi').innerText()).includes(sample.display[0].text)
        && (await sounds(fallback.page)).filter((entry) => entry.kind === 'goal').length === 1);
    } finally { await fallback.context.close(); }
    const stalled = await open({ reduced: false });
    try {
      const sample = await seed(stalled.page, 'goal');
      await observeAudio(stalled.page); await resume(stalled.page);
      await stalled.page.evaluate(() => window.__liveStore.armStalledGoalPitch());
      // The goal line is on screen only for its dwell after the fallback, while the match keeps moving.
      // Record every band update instead of reading it once, so a late read cannot miss the goal.
      await stalled.page.evaluate((expected) => {
        window.__stalledGoalSeen = false;
        const band = () => document.querySelector('[aria-label="Son maç gelişmesi"]');
        const scan = () => { if (band()?.textContent?.includes(expected)) window.__stalledGoalSeen = true; };
        scan();
        new MutationObserver(scan).observe(document.body, { subtree: true, childList: true, characterData: true });
      }, sample.display[0].text);
      await startPlayback(stalled.page);
      await stalled.page.getByText('Saha animasyonu yüklenemedi').waitFor({ timeout: 12000 });
      await stalled.page.getByLabel(`Skor ${sample.score[0]} - ${sample.score[1]}`).waitFor({ timeout: 5000 });
      const stalledGoalSeen = await stalled.page.evaluate(() => window.__stalledGoalSeen === true);
      const goalSounds = (await sounds(stalled.page)).filter((entry) => entry.kind === 'goal').length;
      check('Hazır ama gol işaretini kaybeden saha süre sınırında yedeğe geçer ve gerçek golü açar', stalledGoalSeen && goalSounds === 1,
        JSON.stringify({ expected: sample.display[0].text, goalLineSeen: stalledGoalSeen, goalSounds }));
    } finally { await stalled.page.evaluate(() => window.__liveStore?.releaseBroadcastFailure?.()).catch(() => {}); await stalled.context.close(); }
  });

  await scenario('Son gole yakın maçta son düdük kullanıcıyı bekler', async () => {
    const { page, context } = await open({ reduced: false });
    try {
      const sample = await seed(page, 'late-goal');
      const reports = (await page.evaluate(() => window.__liveStore.snapshot())).matchReports.length;
      await observeAudio(page); await resume(page); await watchGoal(page, sample, 'start'); await startPlayback(page);
      await page.waitForFunction(() => window.__goalTrace?.paused && !!document.querySelector('button[aria-label="Maça devam et"]'), null, { timeout: 60000 });
      check('Son düdük öncesindeki gerçek gol beklerken röportaj ve yeni skor açılmaz',
        !(await page.getByRole('button', { name: /Maç Sonu Röportajına Geç/ }).count())
        && await page.getByLabel(`Skor ${sample.beforeScore[0]} - ${sample.beforeScore[1]}`).isVisible());
      await page.getByRole('button', { name: '4 kat hız' }).click(); await startPlayback(page);
      await page.getByRole('button', { name: /Maç Sonu Röportajına Geç/ }).waitFor({ timeout: 60000 });
      const final = await acknowledged(page);
      check('Son gol sunulur, düdükten sonra kariyer ve röportaj kullanıcı devamını bekler',
        await page.getByLabel(`Skor ${sample.score[0]} - ${sample.score[1]}`).isVisible()
        && final.view.events.some((event) => event.kind === 'goal' && event.text === sample.raw[0].text)
        && final.view.events.some((event) => event.text === 'Maç sona erdi.')
        && (await page.evaluate(() => window.__liveStore.snapshot())).matchReports.length === reports
        && !(await page.getByTestId('post-match-interview').count()), `seed=${sample.seed}`);
    } finally { await context.close(); }
  });

  await scenario('Devre düdüğü ve aynı adımdaki gol', async () => {
    const { page, context } = await open();
    try {
      const sample = await seed(page, 'half-goal');
      await observeAudio(page); await resume(page); await watch(page); await startPlayback(page);
      const talk = page.getByRole('dialog', { name: /Devre Arası/ }); await talk.waitFor();
      const [h, a] = [sample.halfScore.home, sample.halfScore.away];
      check('Devre konuşması ve skorbug sonraki golden önce doğru ilk yarı skorunu gösterir', (await talk.innerText()).includes(`İlk yarı ${h}–${a} bitti`) && !equal(sample.score, [h, a])
        && await page.getByLabel(`Skor ${h} - ${a}`).isVisible()
        && matchStages((await recorded(page)).stages, sample.display.slice(0, 1), sample.afterStep), `seed=${sample.seed}, devre ${h}-${a}, motor ${sample.score.join('-')}`);
      check('Devre düdüğü gol sesinden önce yalnız bir kez verilir', (await sounds(page)).filter((entry) => entry.kind === 'whistle-half').length === 1 && !(await sounds(page)).some((entry) => entry.kind === 'goal'));
      const explanation = await page.locator('#live-score-explanation').textContent();
      check('Skorbug skorun yayını ve diğer motor istatistiklerini ayrı açıklar',
        explanation.includes('Skor, kayıtlı gol sahada sunulduğunda güncellenir')
        && explanation.includes('Saat ve diğer istatistikler motorun tamamladığı son adımı gösterir'));
      await talk.getByRole('button', { name: /Sessiz kal/ }).click();
      await waitStages(page, sample.afterStep, sample.raw.length); await waitPitches(page, sample.afterStep, sample.raw.length);
      check('Konuşmadan sonra gerçek gol, güncel skor ve gol sesi kayıt sırasıyla gösterilir',
        matchStages((await recorded(page)).stages, sample.display, sample.afterStep) && await page.getByLabel(`Skor ${sample.score[0]} - ${sample.score[1]}`).isVisible()
        && (await sounds(page)).some((entry) => entry.kind === 'goal') && (await cp(page)).commands.filter((command) => command.type === 'TEAM_TALK').length === 1);
    } finally { await context.close(); }
  });

  await scenario('Devre notu ve konuşma kaydından sonra yenileme', async () => {
    const { page, context } = await open();
    try {
      const sample = await seed(page, 'half-goal', true);
      await observeAudio(page); await resume(page); await watch(page); await startPlayback(page);
      const talk = page.getByRole('dialog', { name: /Devre Arası/ }); await talk.waitFor();
      const first = await acknowledged(page);
      const note = first.view.events.filter((event) => event.kind === 'coach').at(-1);
      const myScore = sample.side === 'home' ? sample.halfScore.home : sample.halfScore.away;
      const oppScore = sample.side === 'home' ? sample.halfScore.away : sample.halfScore.home;
      check('Devre antrenör notu sonraki golü veya kartı ilk yarıya taşımaz', !!note && note.text.includes(`${myScore}-${oppScore}`) && (await page.getByLabel('Son maç gelişmesi').innerText()).includes(sample.display[0].text));
      const pending = String(sample.raw.length - 1);
      await reloadResume(page);
      check('Antrenör notu ardından yenilenen devre kararı ve son motor işareti korunur', await talk.isVisible() && (await page.getByLabel('Son maç gelişmesi').innerText()).includes(sample.display[0].text) && await page.getByTestId('matchday-live').getAttribute('data-broadcast-pending') === pending && (await sounds(page)).length === 0);
      await talk.getByRole('button', { name: /Sessiz kal/ }).click();
      const withTalk = await acknowledged(page);
      check('Devre konuşması duraklıyken bir kez kaydedilir; gol hâlâ kuyruktadır', withTalk.commands.filter((command) => command.type === 'TEAM_TALK').length === 1 && withTalk.view.paused && await page.getByTestId('matchday-live').getAttribute('data-broadcast-pending') === pending);
      await reloadResume(page);
      const restored = await acknowledged(page);
      check('Konuşma komutu ardından yenilemede hash, son işaret ve kuyruk korunur', restored.stateHash === withTalk.stateHash && equal(restored.commands, withTalk.commands) && (await page.getByLabel('Son maç gelişmesi').innerText()).includes(sample.display[0].text) && await page.getByTestId('matchday-live').getAttribute('data-broadcast-pending') === pending);
      await watch(page); await startPlayback(page); await waitStages(page, sample.afterStep, sample.raw.length - 1);
      check('Konuşmadan sonra kullanıcı devam ettiğinde sıradaki gerçek olaylar ve gol bir kez gösterilir', matchStages((await recorded(page)).stages, sample.display.slice(1), sample.afterStep) && (await sounds(page)).filter((entry) => entry.kind === 'goal').length === 1);
    } finally { await context.close(); }
  });

  await scenario('Son adım, yenileme ve manuel son düdük', async () => {
    const { page, context } = await open();
    try {
      const sample = await seed(page, 'terminal');
      const reportsBefore = (await page.evaluate(() => window.__liveStore.snapshot())).matchReports.length;
      await observeAudio(page); await resume(page); await watch(page); await startPlayback(page);
      await waitStages(page, sample.afterStep, 1); await waitPitches(page, sample.afterStep, 1); await pausePlayback(page);
      const saved = await acknowledged(page);
      check('Son adımdaki gerçek değişiklik düdükten önce gösterilir; röportaj henüz açılmaz', sample.done && sample.raw[0].kind === 'sub' && saved.stateHash === sample.afterHash && await page.getByTestId('matchday-live').getAttribute('data-broadcast-terminal') === 'true' && !(await page.getByRole('button', { name: /Maç Sonu Röportajına Geç/ }).count()));
      await reloadResume(page);
      check('Son adım yenilemede duraklı ve kalan düdükle açılır', await page.getByTestId('matchday-live').getAttribute('data-broadcast-pending') === '1' && await page.getByRole('button', { name: 'Maça devam et', exact: true }).isVisible() && (await sounds(page)).length === 0);
      await watch(page); await startPlayback(page);
      await page.getByRole('button', { name: /Maç Sonu Röportajına Geç/ }).waitFor({ timeout: 60000 });
      check('Son düdük tam bir kez sunulur ve sonuç kullanıcı onayını bekler', matchStages((await recorded(page)).stages, sample.display.slice(1), sample.afterStep) && (await sounds(page)).filter((entry) => entry.kind === 'whistle-end').length === 1 && (await page.evaluate(() => window.__liveStore.snapshot())).matchReports.length === reportsBefore && (await acknowledged(page)).stateHash === sample.afterHash);
      await reloadResume(page); await page.waitForTimeout(350);
      check('Bitmiş maç yeniden açıldığında ses ve röportaj otomatik başlamaz', await page.getByRole('button', { name: /Maç Sonu Röportajına Geç/ }).isVisible() && (await sounds(page)).length === 0 && !(await page.getByTestId('post-match-interview').count()));
    } finally { await context.close(); }
  });

  await scenario('Kuyruk sırasında kayıt hatası ve tekrar deneme', async () => {
    const { page, context } = await open();
    try {
      const sample = await seed(page, 'save');
      await observeAudio(page); await resume(page); await watch(page);
      await page.evaluate(() => window.__liveStore.armBroadcastWriteFailure());
      await startPlayback(page);
      await page.getByTestId('live-checkpoint-status').getByText(/kaydedilemedi/).waitFor({ timeout: 60000 });
      const before = await page.getByLabel('Son maç gelişmesi').getAttribute('data-broadcast-sequence');
      const durable = await page.evaluate(async () => (await window.__liveStore.read()).blob.liveMatchCheckpoint);
      await page.waitForTimeout(1200);
      check('İlk satırın kayıt hatasında saha/kuyruk donar ve diskte önceki güvenli motor noktası kalır', before === await page.getByLabel('Son maç gelişmesi').getAttribute('data-broadcast-sequence') && durable.stateHash === sample.beforeHash && Number(await page.getByTestId('matchday-live').getAttribute('data-broadcast-pending')) === sample.raw.length - 1 && await page.getByTestId('live-phaser').getAttribute('data-paused') === 'true');
      await page.evaluate(() => window.__liveStore.releaseBroadcastFailure());
      await page.getByTestId('live-checkpoint-status').getByRole('button', { name: 'Tekrar dene' }).click();
      await waitStages(page, sample.afterStep, sample.raw.length);
      check('Yazma düzelince aynı gerçek partinin kalanı kayıpsız ve sırayla sürer', matchStages((await recorded(page)).stages, sample.display, sample.afterStep));
    } finally { await page.evaluate(() => window.__liveStore?.releaseBroadcastFailure?.()).catch(() => {}); await context.close(); }
  });

  await scenario('Motor hatasında hızlı kurtarma', async () => {
    const { page, context } = await open();
    try {
      const sample = await seed(page, 'save');
      await observeAudio(page); await resume(page); await watch(page);
      await page.evaluate(() => window.__liveStore.armBroadcastLoopFailure());
      await startPlayback(page);
      await page.getByRole('button', { name: 'Maçı Güvenli Bitir' }).waitFor();
      const oldCount = (await recorded(page)).stages.length;
      await page.getByRole('button', { name: 'Maçı Güvenli Bitir' }).click();
      await page.getByRole('button', { name: /Maç Sonu Röportajına Geç/ }).waitFor();
      const final = await acknowledged(page);
      check('Açık hızlı kurtarma geçmişin tamamını animasyona dizmeden gerçek motor olaylarını saklar', (await recorded(page)).stages.length <= oldCount + 1 && final.step > sample.afterStep && final.view.events.some((event) => event.text === 'Maç sona erdi.') && final.view.phase === 'live' && final.view.events.length > sample.priorCount + 5);
    } finally { await page.evaluate(() => window.__liveStore?.releaseBroadcastFailure?.()).catch(() => {}); await context.close(); }
  });

  await scenario('Asenkron saha açılışı', async () => {
    const { page, context } = await open({ delayPitch: 1800 });
    try {
      const sample = await seed(page, 'save');
      await observeAudio(page); await resume(page, false); await watch(page); await startPlayback(page);
      await page.waitForTimeout(500);
      check('Phaser yüklenirken motor ve ilk yayın olayı bekler', (await cp(page)).step === sample.beforeStep && (await recorded(page)).stages.length === 0);
      await page.locator('[data-testid="live-phaser"] canvas').waitFor({ timeout: 20000 });
      await waitStages(page, sample.afterStep, 1); await waitPitches(page, sample.afterStep, 1);
      check('Geç açılan Phaser ilk yeni olayı gerçekten alır; eski kayıt yeniden oynatılmaz', (await recorded(page)).pitches[0].kind === sample.display[0].kind && (await recorded(page)).stages[0].text === sample.display[0].text);
    } finally { await context.close(); }
  });
  await scenario('Yavaş saha ve zaman aşımı sonrası işaret teslimi', async () => {
    // 13 s: longer than the 12 s pitch-loading bound in LiveMatch, so the text fallback must take over.
    const { page, context } = await open({ delayPitch: 13000 });
    try {
      const sample = await seed(page, 'save');
      await observeAudio(page); await resume(page, false); await watch(page); await startPlayback(page);
      await waitStages(page, sample.afterStep, 1); await pausePlayback(page);
      const active = (await recorded(page)).stages.find((entry) => entry.step === sample.afterStep);
      check('Yükleme sınırından (12 sn) sonra maç kilitlenmeden ilerler', !!active && !(await page.locator('[data-testid="live-phaser"] canvas').count()) && Number(await page.getByTestId('matchday-live').getAttribute('data-broadcast-pending')) === sample.raw.length - 1);
      await page.locator('[data-testid="live-phaser"] canvas').waitFor({ timeout: 60000 });
      await waitPitches(page, sample.afterStep, 1);
      const pitch = (await recorded(page)).pitches;
      check('Geç açılan saha duraklı etkin işareti bir kez alır, eski olayları tekrarlamaz', pitch.length === 1 && pitch[0].sequence === active.sequence && pitch[0].kind === active.kind && await page.getByTestId('live-phaser').getAttribute('data-paused') === 'true');
      await startPlayback(page); await waitStages(page, sample.afterStep, sample.raw.length); await waitPitches(page, sample.afterStep, sample.raw.length);
      check('Saha açıldıktan sonra kalan olayların anlatımı ve sunumu sıralı sürer', matchStages((await recorded(page)).stages, sample.display, sample.afterStep) && equal((await recorded(page)).pitches.filter((entry) => entry.step === sample.afterStep).map((entry) => entry.kind), sample.display.map((event) => event.kind)));
    } finally { await context.close(); }
  });

  await scenario('Saha paketi yokken yedek görünüm', async () => {
    const { page, context } = await open();
    try {
      await page.route('**/src/components/assets/PhaserPitch.tsx*', (route) => route.abort());
      await page.evaluate(() => sessionStorage.setItem('m26_chunk_reload_phaser-pitch', '1'));
      const sample = await seed(page, 'save');
      await observeAudio(page); await resume(page, false);
      await page.getByText('Saha animasyonu yüklenemedi').waitFor();
      await watch(page); await startPlayback(page); await waitStages(page, sample.afterStep, sample.raw.length);
      check('Saha paketi yüklenemese de yedek görünüm gerçek olayları sırayla oynatır', matchStages((await recorded(page)).stages, sample.display, sample.afterStep) && (await sounds(page)).filter((entry) => entry.kind === 'pulse:0.6').length === 1 && (await cp(page)).stateHash === sample.afterHash);
    } finally { await context.close(); }
  });

  check('Aşama 2 Chromium akışlarında yakalanmamış uygulama hatası yok', errors.length === 0, errors.join(' | '));
} catch (error) {
  failed++;
  console.error('❌ Aşama 2 tarayıcı kurulumu:', error);
} finally {
  await browser?.close();
  await server?.close();
}
console.log(`\nMAÇ SUNUMU AŞAMA 2 CHROMIUM: ${passed}/${passed + failed}`);
if (failed) process.exitCode = 1;
