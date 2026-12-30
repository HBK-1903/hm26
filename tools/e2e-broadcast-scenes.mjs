// Real UI/IndexedDB/engine broadcast plus explicitly isolated visual fixtures.
// No live match event, player or score is injected into the genuine scenarios.
import { chromium } from 'playwright';
import { createServer as createViteServer } from 'vite';
import { mkdirSync } from 'node:fs';

let server, browser, passed = 0, failed = 0;
const errors = [], screenshots = process.env.HM26_SCREENSHOTS;
if (screenshots) mkdirSync(screenshots, { recursive: true });
const check = (name, ok, detail = '') => { ok ? passed++ : failed++; console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ` | ${detail}` : ''}`); };
const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const shot = async (page, name) => { if (screenshots) await page.screenshot({ path: `${screenshots}/${name}.png` }); };
const scenario = async (name, run) => { try { await run(); } catch (error) { check(`${name}: beklenmeyen hata`, false, error?.stack ?? String(error)); } };

try {
  server = await createViteServer({ server: { host: '0.0.0.0', port: 0, allowedHosts: true }, logLevel: 'silent' });
  await server.listen();
  const base = `http://127.0.0.1:${server.httpServer.address().port}`;
  browser = await chromium.launch({ ...(process.env.HM26_CHROMIUM ? { executablePath: process.env.HM26_CHROMIUM } : {}), args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const contextFor = async (width = 390, height = 844, reduced = true) => {
    const context = await browser.newContext({ viewport: { width, height }, locale: 'tr', reducedMotion: reduced ? 'reduce' : 'no-preference' });
    const page = await context.newPage(); page.setDefaultTimeout(25000);
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('dialog', (dialog) => dialog.accept());
    return { context, page };
  };
  const open = async (width = 390, height = 844, reduced = true, theme = 'dark') => {
    const instance = await contextFor(width, height, reduced), { page } = instance;
    await page.goto(`${base}/tools/live-resume-fixture.html?strict=1`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!window.__liveStore && !!document.querySelector('[data-testid="matchday-prep"]'));
    const notice = page.getByRole('button', { name: 'Anladım' }); if (await notice.count()) await notice.first().click();
    await page.evaluate(({ theme, reduced }) => window.__liveStore.setAppearance(theme, { reduceMotion: reduced }), { theme, reduced });
    const fixture = await page.evaluate(async () => {
      const blob = window.__liveStore.snapshot(), club = blob.career.clubId, day = blob.career.day, league = blob.leagueOf[club];
      const mine = (fx) => fx.homeId === club || fx.awayId === club;
      const fx = blob.fixtures.filter((item) => item.comp === 'lig' && item.league === league && item.homeId === club && !item.played).sort((a, b) => a.day - b.day)[0];
      if (!fx) throw new Error('Ev sahibi lig fikstürü yok');
      fx.day = day;
      for (const prior of [...blob.friendlies, ...blob.cup.fixtures]) if (mine(prior) && prior.day <= day) prior.played = true;
      if (!await window.__liveStore.restore(blob)) throw new Error('Kariyer restore başarısız');
      return fx;
    });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!window.__liveStore && !!document.querySelector('[data-testid="matchday-prep"]'));
    return { ...instance, fixture };
  };
  const seed = (page, kind) => page.evaluate((kind) => window.__liveStore.seedBroadcast(kind), kind);
  const resume = async (page) => {
    await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForFunction(() => !!window.__liveStore);
    await page.evaluate(() => window.__liveStore.observeBroadcastAudio());
    await page.getByRole('button', { name: 'Maça Devam Et', exact: true }).click();
    await page.getByTestId('matchday-live').waitFor();
    await page.locator('[data-testid="live-phaser"] canvas').waitFor({ timeout: 30000 });
    await page.waitForFunction(() => (document.querySelector('[data-testid="live-checkpoint-status"]')?.textContent ?? '').includes('kaydedildi'));
  };
  const saved = (page) => page.evaluate(() => window.__liveStore.snapshot().liveMatchCheckpoint);
  const sounds = (page) => page.evaluate(() => window.__liveStore.broadcastSounds());
  const start = (page) => page.getByRole('button', { name: 'Maça devam et', exact: true }).click();
  const watch = (page) => page.evaluate(() => {
    window.__newSceneWatch = { scenes: [], inflight: [], stages: [] };
    const seen = new Set(), stages = new Set();
    const capture = () => {
      const stage = document.querySelector('[aria-label="Son maç gelişmesi"]');
      const sequence = Number(stage?.getAttribute('data-broadcast-sequence') ?? 0);
      const text = stage?.querySelector('p')?.textContent ?? '';
      const current = document.querySelector('[data-testid="live-moment"]');
      const score = document.querySelector('.live-score__numbers')?.getAttribute('aria-label');
      const pending = Number(document.querySelector('[data-testid="matchday-live"]')?.getAttribute('data-broadcast-pending') ?? 0);
      if (sequence > 0 && text === 'Atak sonuçlanıyor…' && !window.__newSceneWatch.inflight.some((row) => row.sequence === sequence)) {
        window.__newSceneWatch.inflight.push({ sequence, scene: current?.getAttribute('data-kind') ?? null, score, text });
      }
      if (sequence > 0 && text !== 'Atak sonuçlanıyor…' && !stages.has(sequence)) {
        stages.add(sequence); window.__newSceneWatch.stages.push({ sequence, kind: stage?.getAttribute('data-broadcast-kind'), text, score, pending });
      }
      const key = current?.getAttribute('data-moment-key');
      if (current && key && !seen.has(key)) {
        seen.add(key); window.__newSceneWatch.scenes.push({ key, kind: current.getAttribute('data-kind'), phase: current.getAttribute('data-phase'),
          outcome: current.getAttribute('data-shot-outcome'), restart: current.getAttribute('data-restart'), decision: current.getAttribute('data-decision'), color: current.getAttribute('data-card-color'),
          text: current.textContent, sequence, stageKind: stage?.getAttribute('data-broadcast-kind'), stageText: text, score, pending,
          actors: [...current.querySelectorAll('[data-testid="moment-player"]')].map((node) => ({ id: node.getAttribute('data-player-id'), role: node.getAttribute('data-role') })) });
      }
    };
    window.__newSceneObserver?.disconnect(); window.__newSceneObserver = new MutationObserver(capture);
    window.__newSceneObserver.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true }); capture();
  });
  const watched = (page) => page.evaluate(() => window.__newSceneWatch);
  const waitScene = (page, kind, phase, restart) => page.waitForFunction(({ kind, phase, restart }) => window.__newSceneWatch?.scenes.some((row) => row.kind === kind && (!phase || row.phase === phase) && (!restart || row.restart === restart)), { kind, phase, restart }, { timeout: 45000 });
  const layout = (page, selector) => page.evaluate((selector) => {
    const element = document.querySelector(selector), rect = element?.getBoundingClientRect(), button = element?.querySelector('[data-testid="moment-skip"]')?.getBoundingClientRect();
    return { width: innerWidth, height: innerHeight, scroll: document.documentElement.scrollWidth,
      scene: rect && { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, width: rect.width, height: rect.height },
      button: button && { width: button.width, height: button.height }, captionFont: element && parseFloat(getComputedStyle(element.querySelector('.live-moment__caption p')).fontSize) };
  }, selector);

  await scenario('Gerçek kart karar sahnesi', async () => {
    const { page, context } = await open(320, 480, true, 'light');
    try {
      const sample = await seed(page, 'card'); await resume(page); await watch(page); await start(page);
      const dialog = page.getByRole('dialog', { name: 'Karar Anı' }); await dialog.waitFor();
      const scene = dialog.getByTestId('live-moment'); await scene.waitFor();
      const row = sample.raw.find((event) => event.kind === 'card'), color = await scene.getAttribute('data-card-color');
      check('Gerçek kart kararı pencerenin içinde; renk, dakika ve oyuncu çekirdek kaydıyla aynı', row && await scene.getAttribute('data-kind') === 'card'
        && await scene.getByTestId('moment-player').getAttribute('data-player-id') === row.playerId
        && sample.core.some((f) => f.type === (color === 'red' ? 'RED_CARD' : 'YELLOW_CARD') && f.playerId === row.playerId && f.minute === row.minute)
        && (await scene.innerText()).includes(`${row.minute}′`), `seed=${sample.seed}, ${color}`);
      const box = await layout(page, '[role="dialog"] [data-testid="live-moment"]');
      check('320×480 karar görseli okunabilir, atla 44 px ve sayfa taşmaz', box.scroll <= box.width + 1 && box.scene.width >= 260
        && box.scene.left >= -1 && box.scene.right <= box.width + 1 && box.button.width >= 44 && box.button.height >= 44 && box.captionFont >= 12, JSON.stringify(box));
      await shot(page, 'real-card-320');
      const before = await saved(page); await scene.getByTestId('moment-skip').focus(); await page.keyboard.press('Enter');
      check('Klavyeyle sahneyi atlamak yalnız resmi kapatır, odak ve karar penceresi korunur', await scene.count() === 0 && await dialog.isVisible()
        && await page.evaluate(() => !!document.activeElement?.closest('[role="dialog"]')) && (await saved(page)).stateHash === before.stateHash);
      await page.waitForTimeout(450);
      check('Kararda beklerken motor ve sıradaki olay ilerlemez', (await saved(page)).stateHash === sample.afterHash
        && (await saved(page)).step === sample.afterStep && await page.getByTestId('matchday-live').getAttribute('data-broadcast-pending') === String(sample.raw.length - sample.raw.findIndex((e) => e.kind === 'card') - 1));
      await resume(page);
      check('Kayıttan açılan kart penceresi geçmiş sahneyi ve sesi tekrarlamaz', await dialog.isVisible() && await dialog.getByTestId('live-moment').count() === 0 && (await sounds(page)).length === 0);
      await dialog.getByRole('button', { name: 'Devam Et', exact: true }).click();
      check('Kart kararı hâlâ manuel devamla kapanır', await dialog.count() === 0 && await page.getByRole('button', { name: 'Maça devam et', exact: true }).isVisible());
    } finally { await context.close(); }
  });

  await scenario('Gerçek sakatlık ve tedavi', async () => {
    const { page, context } = await open();
    try {
      const sample = await seed(page, 'injury'); await resume(page); await start(page);
      const dialog = page.getByRole('dialog', { name: 'Sakatlık Kararı' }); await dialog.waitFor({ timeout: 45000 });
      const scene = dialog.getByTestId('live-moment'); await scene.waitFor();
      const row = sample.raw.find((event) => event.kind === 'injury' && event.side === sample.side);
      check('Sakatlık resmi gerçek sakat oyuncuyu sağlık sahnesinde gösterir', row && await scene.getAttribute('data-kind') === 'injury'
        && await scene.getByTestId('moment-player').getAttribute('data-player-id') === row.playerId && await scene.getByTestId('moment-medical').count() === 1
        && await dialog.getByRole('button', { name: /Dönüşünü bekle/ }).isVisible() && await dialog.getByRole('button', { name: /Oyuncuyu hemen değiştir/ }).isVisible(), `seed=${sample.seed}`);
      await shot(page, 'real-injury-390');
      await scene.getByTestId('moment-skip').click();
      check('Sakatlık görselini atlamak tedavi/değişim seçimini otomatik yapmaz', await dialog.isVisible() && await dialog.getByTestId('live-moment').count() === 0
        && (await saved(page)).commands.filter((command) => command.type === 'WAIT_INJURED').length === 0);
      await dialog.getByRole('button', { name: /Dönüşünü bekle/ }).click();
      await page.waitForFunction(() => window.__liveStore.snapshot().liveMatchCheckpoint?.commands.some((command) => command.type === 'WAIT_INJURED'));
      const checkpoint = await saved(page);
      check('Gerçek tedavi komutu yalnız açık seçimle bir kez işlenir', checkpoint.commands.filter((command) => command.type === 'WAIT_INJURED').length === 1 && await dialog.count() === 0);
    } finally { await context.close(); }
  });

  await scenario('Gerçek iptal VAR kararı', async () => {
    const { page, context } = await open();
    try {
      const sample = await seed(page, 'var'); await resume(page); await watch(page); await start(page);
      const dialog = page.getByRole('dialog', { name: 'VAR İncelemesi' }); await dialog.waitFor({ timeout: 45000 });
      const scene = dialog.getByTestId('live-moment'); await scene.waitFor();
      const row = sample.raw.find((event) => event.kind === 'var');
      // Caption follows the engine's reason: an offside cancellation reads "Ofsayt · gol iptal" (LiveMoment), the rest "Gol iptal edildi".
      const cancel = sample.core.find((f) => f.type === 'VAR_DECISION' && f.minute === row.minute && f.side === row.side && f.decision === 'overturned');
      const offside = !!cancel && sample.core.some((f) => f.type === 'GOAL_DISALLOWED' && f.shotId === cancel.shotId && f.reason === 'offside');
      check('İptal VAR, yalnız gerçek karar satırında ve karar penceresinde görünür', row && await scene.getAttribute('data-decision') === 'overturned'
        && (await scene.innerText()).includes(offside ? 'Ofsayt · gol iptal' : 'Gol iptal edildi') && !!cancel
        && !(await sounds(page)).some((cue) => cue.kind === 'goal' || cue.kind === 'crowd:goal'), `seed=${sample.seed}`);
      await shot(page, 'real-var-overturned-390');
      await scene.getByTestId('moment-skip').click();
      check('VAR atlanınca karar ve devam düğmesi görünür kalır', await dialog.isVisible() && await dialog.getByRole('button', { name: 'Devam Et', exact: true }).isVisible());
    } finally { await context.close(); }
  });

  await scenario('Gerçek penaltı ve gizli gol', async () => {
    const { page, context } = await open(390, 844, false);
    try {
      const sample = await seed(page, 'scene-penalty'); await resume(page);
      await page.evaluate(() => window.__liveStore.setIntroAudio({ master: 1, crowd: 0, fx: 0 }));
      await watch(page); await start(page); await waitScene(page, 'penalty', 'resolved');
      const observed = await watched(page), award = observed.scenes.find((s) => s.kind === 'penalty' && s.phase === 'awarded');
      const result = observed.scenes.find((s) => s.kind === 'penalty' && s.phase === 'resolved');
      const core = sample.core.find((f) => f.type === 'SHOT' && f.shotType === 'penalty' && f.minute === Number(result?.text.match(/(\d+)′/)?.[1]));
      const taker = award?.actors.find((actor) => actor.role === 'Duran topu kullanan');
      const keeper = result?.actors.find((actor) => actor.role === 'Kaleci');
      check('Penaltı verildiğinde yalnız gerçek kullanan görünür; gol, kaleci ve yeni skor saklıdır', award && award.outcome === 'unrevealed'
        && award.stageKind === 'info' && award.pending > 0 && !award.actors.some((actor) => actor.role === 'Kaleci')
        && award.score === `Skor ${sample.beforeScore[0]} - ${sample.beforeScore[1]}` && core?.shooterId === taker?.id, `seed=${sample.seed} ${JSON.stringify(award)}`);
      check('Penaltı golü ancak gerçek gol satırından sonra vuran, aktif kaleci ve sonuçla görünür', result && result.sequence > award.sequence
        && result.outcome === 'goal' && result.stageKind === 'goal' && result.score === `Skor ${sample.score[0]} - ${sample.score[1]}`
        && core?.shooterId === result.actors.find((actor) => actor.role === 'Duran topu kullanan')?.id
        && core?.goalkeeperId === keeper?.id && sample.core.some((f) => f.type === 'GOAL_CONFIRMED' && f.shotId === core?.shotId), JSON.stringify(result));
      const cues = await sounds(page), graph = await page.evaluate(() => window.__liveStore.introAudio());
      check('Gol/tribün sinyali sonuçta bir kez; sıfır ana tribün ve efekt ayarı yeni ses kaynağı açmaz', cues.filter((cue) => cue.kind === 'goal').length === 1
        && cues.filter((cue) => cue.kind === 'goal')[0].sequence === String(result.sequence) && !cues.some((cue) => cue.kind === 'goal' && Number(cue.sequence) <= award.sequence)
        && graph.prefs.crowd === 0 && graph.prefs.fx === 0 && graph.crowdGain === 0 && graph.reactions === 0, JSON.stringify({ cues, graph }));
      await shot(page, 'real-penalty-result-390');
    } finally { await context.close(); }
  });

  await scenario('Gerçek korner ve tribün tehlikesi', async () => {
    const { page, context } = await open();
    try {
      const sample = await seed(page, 'scene-corner'); await resume(page);
      await page.evaluate(() => window.__liveStore.setIntroAudio({ master: 1, crowd: .7, fx: 0 }));
      await page.waitForFunction(() => window.__liveStore.introAudio().buffers === 4, null, { timeout: 15000 });
      await watch(page); await start(page); await waitScene(page, 'setpiece', 'resolved', 'corner');
      const observed = await watched(page), award = observed.scenes.find((s) => s.kind === 'setpiece' && s.phase === 'awarded' && s.restart === 'corner');
      const result = observed.scenes.find((s) => s.kind === 'setpiece' && s.phase === 'resolved' && s.restart === 'corner');
      const row = sample.raw.find((event) => event.kind === 'chance' && event.text.startsWith('Korner:'));
      const cues = await sounds(page);
      check('Gerçek korner vuruş sırası ve sonradan gelen sonuç ayrı sahnelerdir', row && award && result && award.outcome === 'unrevealed'
        && award.actors[0]?.id === row.playerId && result.sequence > award.sequence && result.outcome !== 'unrevealed'
        && sample.core.some((f) => f.type === 'RESTART_AWARDED' && f.restartType === 'corner' && f.takerId === row.playerId), `seed=${sample.seed}`);
      check('Tehlike tribünü yalnız sunulan kornerde, efektler kapalıyken ayrı kanaldan tetiklenir', cues.some((cue) => cue.kind === 'pulse:0.45' && cue.sequence === String(award.sequence))
        && cues.some((cue) => cue.kind === 'crowd:chance' && cue.sequence === String(award.sequence))
        && (await page.evaluate(() => window.__liveStore.introAudio())).prefs.fx === 0, JSON.stringify(cues));
      await shot(page, 'real-corner-390');
    } finally { await context.close(); }
  });

  await scenario('Gerçek serbest vuruş', async () => {
    const { page, context } = await open();
    try {
      const sample = await seed(page, 'scene-free'); await resume(page); await watch(page); await start(page); await waitScene(page, 'setpiece', 'resolved', 'free_kick');
      const observed = await watched(page), award = observed.scenes.find((s) => s.kind === 'setpiece' && s.phase === 'awarded' && s.restart === 'free_kick');
      const result = observed.scenes.find((s) => s.kind === 'setpiece' && s.phase === 'resolved' && s.restart === 'free_kick');
      const row = sample.raw.find((event) => event.kind === 'info' && event.text.startsWith('Hakem serbest vuruş verdi'));
      check('Serbest vuruş gerçek kullananı ve ancak sonraki kayıtta gerçek sonucu gösterir', row && award && result
        && award.outcome === 'unrevealed' && award.actors[0]?.id === row.playerId && result.sequence > award.sequence
        && sample.core.some((f) => f.type === 'RESTART_AWARDED' && f.restartType === 'free_kick' && f.takerId === row.playerId), `seed=${sample.seed}`);
    } finally { await context.close(); }
  });

  await scenario('Gerçek onaylı VAR golü', async () => {
    const { page, context } = await open(390, 844, false);
    try {
      const sample = await seed(page, 'scene-var-confirm'); await resume(page); await watch(page); await start(page); await waitScene(page, 'var');
      const observed = await watched(page), scene = observed.scenes.find((s) => s.kind === 'var' && s.decision === 'confirmed');
      check('VAR onayı gol rotası bitmeden gösterilmez; gerçek gol ve skorla açılır', observed.inflight.length > 0
        && observed.inflight.every((row) => row.scene !== 'var' && row.score === `Skor ${sample.beforeScore[0]} - ${sample.beforeScore[1]}`)
        && scene?.stageKind === 'goal' && scene.score === `Skor ${sample.score[0]} - ${sample.score[1]}`
        && sample.core.some((f) => f.type === 'VAR_DECISION' && f.decision === 'confirmed' && f.minute === sample.raw.find((r) => r.kind === 'goal')?.minute), `seed=${sample.seed}`);
      check('Onaylı VAR golünün sesi yalnız gerçek gol açıklanırken bir kez verilir', (await sounds(page)).filter((cue) => cue.kind === 'goal').length === 1
        && (await sounds(page)).find((cue) => cue.kind === 'goal')?.sequence === String(scene.sequence));
      await shot(page, 'real-var-confirmed-390');
    } finally { await context.close(); }
  });

  // These combinations are deliberately synthetic visual fixtures, not real match evidence.
  for (const profile of [
    { kind: 'var', outcome: 'overturned', width: 320, height: 480, reduced: true, theme: 'light' },
    { kind: 'card', outcome: 'red', width: 320, height: 480, reduced: true, theme: 'dark' },
    { kind: 'injury', outcome: '', width: 390, height: 844, reduced: false, theme: 'dark' },
    { kind: 'penalty', outcome: 'awarded', width: 390, height: 844, reduced: true, theme: 'light' },
    { kind: 'penalty', outcome: 'save', width: 844, height: 390, reduced: true, theme: 'dark' },
    { kind: 'setpiece', outcome: 'free', width: 1280, height: 800, reduced: true, theme: 'light' },
  ]) await scenario(`Görsel örnek ${profile.kind}/${profile.outcome}`, async () => {
    const { page, context } = await contextFor(profile.width, profile.height, profile.reduced);
    try {
      await page.goto(`${base}/tools/broadcast-scenes-art-fixture.html?kind=${profile.kind}&outcome=${profile.outcome}&theme=${profile.theme}&reduce=${profile.reduced ? 1 : 0}`, { waitUntil: 'domcontentloaded' });
      const scene = page.getByTestId('live-moment'); await scene.waitFor();
      const box = await layout(page, '[data-testid="live-moment"]');
      check(`${profile.kind}/${profile.outcome} ${profile.width}×${profile.height}: sahne, başlık ve 44 px atla taşmaz`,
        box.scroll <= box.width + 1 && box.scene.width >= Math.min(260, profile.width - 24) && box.scene.left >= -1 && box.scene.right <= box.width + 1
        && box.scene.top >= -1 && box.scene.bottom <= box.height + 1 && box.button.width >= 44 && box.button.height >= 44 && box.captionFont >= 12, JSON.stringify(box));
      if (profile.reduced) check(`${profile.kind}/${profile.outcome}: azaltılmış harekette SVG animasyonu kapalı`,
        await scene.locator('svg').first().evaluate((el) => getComputedStyle(el).animationName) === 'none');
      if (profile.kind === 'penalty' && profile.outcome === 'awarded') check('Penaltı ön gösterimi sonuç/kaleci içermez', await scene.getAttribute('data-shot-outcome') === 'unrevealed'
        && !(await scene.innerText()).includes('KALECİ') && await scene.locator('[data-role="Kaleci"]').count() === 0);
      if (profile.kind === 'penalty' && profile.outcome === 'save') check('Kurtarılan penaltıda kaleci adı ve doğru sonuç görünür', await scene.getAttribute('data-shot-outcome') === 'save'
        && (await scene.innerText()).includes('KALECİ') && await scene.locator('[data-role="Kaleci"]').count() === 1);
      await shot(page, `art-${profile.kind}-${profile.outcome || 'default'}-${profile.width}`);
      await scene.getByTestId('moment-skip').click(); check(`${profile.kind}: bağımsız örnekte atla sahneyi kapatır`, await scene.count() === 0);
    } finally { await context.close(); }
  });

  await scenario('Kupa müzesi görsel ve boş durum', async () => {
    const { page, context } = await contextFor(320, 720, true);
    try {
      await page.goto(`${base}/tools/broadcast-scenes-art-fixture.html?mode=room&theme=light&reduce=1`);
      const room = page.getByTestId('trophy-room'); await room.waitFor();
      const records = await page.getByTestId('career-trophy').evaluateAll((nodes) => nodes.map((node) => ({ title: node.dataset.title, season: node.dataset.season, type: node.dataset.type })));
      const text = await room.innerText(), box = await room.boundingBox();
      check('Müze dört kayıtlı başarının sezon, ad ve yükselme türünü aynen gösterir', records.length === 4 && records[0].title === 'Zirve Ligi Şampiyonluğu'
        && records[1].season === '2028–29' && records[2].type === 'yukse' && text.includes('YÜKSELME') && text.includes('Miras Kupası'));
      check('Müze geçmiş kayıtlara kulüp atfetmediğini ve oda renklerini açıklar', /hangi kulüpte kazanıldığı saklanmadığından/i.test(text)
        && /mevcut kulübün renkleri/i.test(text));
      check('320 px müze ekranı ve uzun adlar yatay taşmaz', box.x >= 0 && box.x + box.width <= 320 && await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await shot(page, 'art-trophy-room-320');
      await page.goto(`${base}/tools/broadcast-scenes-art-fixture.html?mode=room&empty=1&theme=dark&reduce=1`);
      check('Boş/eski müzede sahte kupa yok, açıklayıcı boş durum var', await page.getByTestId('career-trophy').count() === 0
        && (await page.getByTestId('trophy-room-empty').innerText()).includes('Henüz başarı kaydı yok') && (await page.getByTestId('trophy-room-count').innerText()).includes('0'));
      await shot(page, 'art-trophy-room-empty-320');
    } finally { await context.close(); }
  });

  await scenario('Maç hikâyesi ve eski arşiv görünümü', async () => {
    const { page, context } = await contextFor(320, 720, true);
    try {
      await page.goto(`${base}/tools/broadcast-scenes-art-fixture.html?mode=story&theme=dark&reduce=1`);
      const story = page.getByTestId('match-story'); await story.waitFor();
      const kinds = await story.getByTestId('story-event').evaluateAll((nodes) => nodes.map((node) => node.dataset.kind));
      check('Hikâye gol, kart, VAR ve kurtarışı kayıt sırasıyla gösterir', equal(kinds, ['goal', 'card', 'var', 'save'])
        && (await story.getByTestId('story-event').nth(1).innerText()).includes('45′') && (await story.getByTestId('story-event').nth(2).innerText()).includes('44′'));
      check('Kapanış gerçek son skoru gösterir; özet otomatik başlamaz', (await story.getByTestId('story-closing').innerText()).includes('1 – 0')
        && await page.getByTestId('match-highlights').getAttribute('data-playing') === 'false');
      await story.getByTestId('story-event').nth(2).click();
      check('Hikâyedeki kayıt seçilince ilgili gerçek özet olayı açılır ve oynatılmaz', (await page.getByTestId('highlight-event').innerText()).includes('gol iptal')
        && await page.getByTestId('match-highlights').getAttribute('data-playing') === 'false' && await story.getByTestId('story-event').nth(2).getAttribute('aria-pressed') === 'true');
      check('320 px hikâye yatay sayfa taşması olmadan kaydırılır', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await story.scrollIntoViewIfNeeded(); await shot(page, 'art-match-story-320');
      await page.goto(`${base}/tools/broadcast-scenes-art-fixture.html?mode=story&archive=1&incomplete=1&theme=light&reduce=1`);
      check('Eksik arşivde olay anı skoru uydurulmaz, sınırlı kayıt uyarısı var', await page.getByTestId('highlights-score-note').isVisible()
        && await page.locator('.highlights__story-score').count() === 0 && (await page.getByTestId('match-story').innerText()).includes('eksik anlatım veya oyuncu bilgisi tamamlanmaz'));
    } finally { await context.close(); }
  });

  check('Browser senaryolarında yakalanmamış sayfa hatası yok', errors.length === 0, errors.join(' | '));
} catch (error) { check('Test hazırlığı', false, error?.stack ?? String(error)); }
finally { await browser?.close(); await server?.close(); }
console.log(`\nYAYIN SAHNELERİ BROWSER: ${passed}/${passed + failed}`);
if (failed) process.exitCode = 1;
