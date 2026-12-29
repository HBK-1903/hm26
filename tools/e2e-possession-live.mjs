// Real LiveMatch, real current-rule engine steps, real Phaser and IndexedDB.
// The QA fixture finds deterministic steps; it never injects an engine action.
import { chromium } from 'playwright';
import { createServer as createNetServer } from 'node:net';
import { createServer as createViteServer } from 'vite';

const probe = createNetServer();
await new Promise((resolve, reject) => { probe.once('error', reject); probe.listen(0, '127.0.0.1', resolve); });
const port = probe.address().port;
await new Promise((resolve) => probe.close(resolve));
let server, browser, passed = 0, failed = 0;
const errors = [];
const check = (name, ok, details = '') => { ok ? passed++ : failed++; console.log(`${ok ? '✅' : '❌'} ${name}${details ? ` | ${details}` : ''}`); };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
try {
  server = await createViteServer({ server: { host: '127.0.0.1', port, strictPort: true }, logLevel: 'silent' });
  await server.listen();
  browser = await chromium.launch({ ...(process.env.HM26_CHROMIUM ? { executablePath: process.env.HM26_CHROMIUM } : {}), args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const open = async (width, strict) => {
    const context = await browser.newContext({ viewport: { width, height: width === 320 ? 720 : 844 }, locale: 'tr', reducedMotion: 'no-preference' });
    const page = await context.newPage();
    page.setDefaultTimeout(20000);
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('dialog', (dialog) => dialog.accept());
    await page.goto(`http://127.0.0.1:${port}/tools/live-resume-fixture.html${strict ? '?strict=1' : ''}`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!window.__liveStore);
    const notice = page.getByRole('button', { name: 'Anladım' });
    if (await notice.count()) await notice.first().click();
    await page.evaluate(() => window.__liveStore.setAppearance('dark', { reduceMotion: false }));
    await page.waitForFunction(() => window.__liveStore.snapshot().career.settings.reduceMotion === false);
    return { page, context };
  };
  const acknowledged = async (page) => {
    await page.waitForFunction(async () => {
      const before = window.__liveStore.snapshot().liveMatchCheckpoint;
      const saved = await window.__liveStore.read();
      const after = window.__liveStore.snapshot().liveMatchCheckpoint;
      return before && after && before.checksum === after.checksum && saved?.blob?.liveMatchCheckpoint?.checksum === after.checksum
        && document.querySelector('[data-testid="live-checkpoint-status"]')?.textContent?.includes('kaydedildi');
    }, null, { timeout: 20000 });
    return page.evaluate(() => window.__liveStore.snapshot().liveMatchCheckpoint);
  };
  const resume = async (page) => {
    await page.getByRole('button', { name: 'Maça Devam Et', exact: true }).click();
    await page.getByTestId('matchday-live').waitFor();
    await page.locator('[data-testid="live-phaser"] canvas').waitFor({ timeout: 30000 });
    await acknowledged(page);
  };
  const observePossession = (page) => page.evaluate(async () => {
        window.__liveStore.observeBroadcastAudio();
        // Diagnostic observer: record the genuine scene's frames without
        // altering its timing or fabricating any intermediate state.
        const { PitchScene } = await import('/src/components/assets/PhaserPitch.tsx');
        const original = PitchScene.prototype.playPossession;
        window.__possessionPlays = [];
        PitchScene.prototype.playPossession = function (...args) {
          window.__possessionScene = this; window.__possessionFrames = [];
          const play = { sequence: args[1].sequence, trace: structuredClone(args[0]), frames: window.__possessionFrames };
          window.__possessionPlays.push(play);
          const result = original.apply(this, args);
          const observe = () => {
            const focus = this.possessionFocus;
            window.__possessionFrames.push({ time: performance.now(), paused: this.sys.isPaused(), progress: this.trailProgress,
              index: focus?.index ?? null, phase: focus?.phase ?? null, rebasing: this.routeRebasing,
              side: focus?.side ?? null, action: focus ? structuredClone(focus.action) : null,
              ball: { ...this.ballGround }, alpha: this.ballOpacity });
            if ((window.__interruptAtFlight || window.__pauseAtFlight) && focus?.index === 0 && focus.phase === 'flight' && !this.routeRebasing) {
              window.__interruptSnapshot = { progress: this.trailProgress, ball: { ...this.ballGround }, index: focus.index };
              if (window.__interruptAtFlight) document.querySelector('[role="tab"][aria-label="Oyuncu Değişikliği"]')?.click();
              if (window.__pauseAtFlight) document.querySelector('button[aria-label="Maçı duraklat"]')?.click();
              window.__interruptAtFlight = false; window.__pauseAtFlight = false;
            }
            if (!focus || window.__possessionFrames.length >= 500) this.events.off('postupdate', observe);
          };
          this.events.on('postupdate', observe);
          return result;
        };
      });
  for (const [mode, width, strict, behavior, speed] of [
    ['silent', 320, false, 'finish', 1], ['event', 390, false, 'reload', 1],
    ['silent', 390, true, 'finish', 1], ['event', 390, false, 'finish', 1],
    ['silent', 320, false, 'substitution', 1], ['silent', 320, false, 'finish', 2],
    ['event', 390, false, 'finish', 4],
  ]) {
    if (process.env.HM26_POSSESSION_LIVE_SCENARIO && process.env.HM26_POSSESSION_LIVE_SCENARIO !== 'standard') continue;
    const { page, context } = await open(width, strict);
    try {
      const sample = await page.evaluate((kind) => window.__liveStore.seedPossessionAnimation(kind), mode);
      await observePossession(page);
      await resume(page);
      if (speed !== 1) await page.getByRole('button', { name: `${speed} kat hız` }).click();
      const before = await acknowledged(page);
      await page.evaluate(({ step, actions }) => {
        window.__possessionObserved = null;
        const observer = new MutationObserver(() => {
          const live = document.querySelector('[data-testid="matchday-live"]');
          const pitch = document.querySelector('[data-testid="live-phaser"]');
          const stage = document.querySelector('[aria-label="Son maç gelişmesi"]');
          const pause = document.querySelector('button[aria-label="Maçı duraklat"]');
          const seq = Number(pitch?.getAttribute('data-presented-sequence'));
          if (Number(live?.getAttribute('data-engine-step')) !== step || Number(pitch?.getAttribute('data-presented-possession-actions')) !== actions || !pause || !seq) return;
          window.__possessionObserved = { sequence: seq, actions, stageSequence: Number(stage?.getAttribute('data-broadcast-sequence')),
            stageText: stage?.querySelector('p')?.textContent ?? '', kind: pitch?.getAttribute('data-presented-kind') };
          observer.disconnect(); pause.click();
        });
        observer.observe(document.body, { subtree: true, attributes: true, childList: true });
      }, { step: sample.afterStep, actions: sample.trace.actions.length });
      await page.getByRole('button', { name: 'Maça devam et', exact: true }).click();
      await page.waitForFunction(() => !!window.__possessionObserved, null, { timeout: 20000 });
      await page.getByRole('button', { name: 'Maça devam et', exact: true }).waitFor();
      const saved = await acknowledged(page), observed = await page.evaluate(() => window.__possessionObserved);
      const state = await page.evaluate(() => window.__liveStore.inspectPossessionPhase3());
      check(`${width}px ${speed}×${strict ? ' StrictMode' : ''} ${mode}: gerçek motor zinciri Phaser'a bir kez ulaşır ve duraklatılır`,
        sample.beforeStep + 1 === sample.afterStep && before.stateHash === sample.beforeHash && saved.step === sample.afterStep
        && saved.stateHash === sample.afterHash && state.stateHash === sample.afterHash && observed.actions === sample.trace.actions.length
        && observed.kind === 'info' && Number(observed.sequence) > 0 && saved.view.paused && saved.view.speed === `x${speed}`
        && await page.getByTestId('live-phaser').getAttribute('data-paused') === 'true',
        `seed=${sample.seed}, eylem=${observed.actions}, sıra=${observed.sequence}`);
      check(`${mode}: günlük ve kayıt yalnız gerçek motor olaylarını içerir; zincir kayıt şemasına eklenmez`,
        same(saved.view.events, sample.afterEvents) && (mode === 'silent' ? same(sample.beforeEvents, sample.afterEvents) && observed.stageSequence === 0
          : !!sample.event && observed.stageSequence === observed.sequence && observed.stageText === sample.event.text)
        && !Object.prototype.hasOwnProperty.call(saved.view, 'possession') && !Object.prototype.hasOwnProperty.call(saved, 'possession'));
      const delivered = await page.evaluate(() => window.__possessionPlays.map(({ sequence, trace }) => ({ sequence, trace })));
      check(`${mode}: Phaser'a gerçek aktör ve bölgeler aynı sırada, yalnız bir kez teslim edilir`,
        delivered.length === 1 && delivered[0].sequence === observed.sequence && same(delivered[0].trace, sample.trace));
      check(`${mode}: gerçek skor korunur, zincir için ses veya kutlama uydurulmaz`,
        same(sample.beforeScore, sample.afterScore) && await page.getByLabel(`Skor ${sample.afterScore[0]} - ${sample.afterScore[1]}`).isVisible()
        && (await page.evaluate(() => window.__liveStore.broadcastSounds())).length === 0);
      const canvas = page.locator('[data-testid="live-phaser"] canvas');
      check(`${mode}: oyuncu konumlarının temsili olduğu erişilebilir adda yazar ve ekran taşmaz`,
        (await canvas.getAttribute('aria-label')).includes('temsili') && !(await page.getByTestId('matchday-pitch-frame').innerText()).includes('ŞEMATİK')
        && await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      if (behavior === 'reload') {
        await page.reload({ waitUntil: 'domcontentloaded' });
        await page.waitForFunction(() => !!window.__liveStore);
        await resume(page);
        const restored = await acknowledged(page);
        check('Etkin zincir ortasında yenileme gerçek olayı/hash değerini korur, eski animasyonu tekrar oynatmaz',
          restored.stateHash === sample.afterHash && same(restored.view.events, sample.afterEvents) && restored.view.paused
          && !(await page.getByTestId('live-phaser').getAttribute('data-presented-possession-actions')));
      } else {
        // Install an order monitor before resuming. On actual resolution, use
        // the same normal pause button before an unrelated next step can run.
        await page.evaluate(({ step, sequence }) => {
          window.__possessionOrder = { violations: [] };
          const observer = new MutationObserver(() => {
            const current = Number(document.querySelector('[data-testid="matchday-live"]')?.getAttribute('data-engine-step'));
            const resolved = Number(document.querySelector('[data-testid="live-phaser"]')?.getAttribute('data-resolved-sequence') ?? 0);
            if (current > step && resolved < sequence) window.__possessionOrder.violations.push({ current, resolved });
            if (resolved >= sequence || current > step) {
              observer.disconnect();
              document.querySelector('button[aria-label="Maçı duraklat"]')?.click();
            }
          });
          observer.observe(document.body, { subtree: true, attributes: true, childList: true });
        }, { step: sample.afterStep, sequence: observed.sequence });
        if (behavior === 'substitution') await page.evaluate(() => { window.__interruptAtFlight = true; });
        await page.getByRole('button', { name: 'Maça devam et', exact: true }).click();
        if (behavior === 'substitution') {
          const drawer = page.getByRole('dialog', { name: 'Oyuncu Değişikliği' });
          await drawer.waitFor();
          const interruption = await acknowledged(page);
          const frozen = await page.evaluate(() => ({ progress: window.__possessionScene.trailProgress,
            ball: { ...window.__possessionScene.ballGround }, snapshot: window.__interruptSnapshot }));
          await page.waitForTimeout(350);
          const frozenAgain = await page.evaluate(() => ({ progress: window.__possessionScene.trailProgress, ball: { ...window.__possessionScene.ballGround } }));
          check('Gerçek pas sırasında açılan değişiklik ekranı animasyonu ve motor adımını durdurur',
            !!frozen.snapshot && interruption.step === sample.afterStep && interruption.view.paused
            && frozen.progress === frozenAgain.progress && same(frozen.ball, frozenAgain.ball));
          const outgoing = drawer.locator('[data-sub-out-id]:not([disabled]):not([aria-label*=" GK,"])').first();
          const incoming = drawer.locator('[data-sub-in-id]:not([disabled])').first();
          const outId = await outgoing.getAttribute('data-sub-out-id'), inId = await incoming.getAttribute('data-sub-in-id');
          await outgoing.click(); await incoming.click();
          await drawer.getByRole('button', { name: 'Onayla', exact: true }).click();
          await page.waitForFunction((seq) => Number(document.querySelector('[data-testid="live-phaser"]')?.getAttribute('data-resolved-sequence') ?? 0) >= seq,
            observed.sequence, { timeout: 15000 });
          await page.getByRole('button', { name: 'Maça devam et', exact: true }).waitFor();
          const queued = await acknowledged(page);
          check('Değişiklik isteği zinciri tekrarlamadan ve sonraki motor adımından önce bir kez kaydedilir',
            queued.step === sample.afterStep && queued.commands.filter((command) => command.type === 'SUB_REQUEST'
              && command.payload.outId === outId && command.payload.inId === inId).length === 1);
          await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForFunction(() => !!window.__liveStore); await resume(page);
          const restored = await acknowledged(page);
          check('Pas arasındaki değişiklik komutu IndexedDB/replay sonrası korunur; eski zincir yeniden oynatılmaz',
            restored.stateHash === queued.stateHash && same(restored.commands, queued.commands) && restored.view.paused
            && !(await page.getByTestId('live-phaser').getAttribute('data-presented-possession-actions')));
          await page.evaluate((step) => {
            const observer = new MutationObserver(() => {
              if (Number(document.querySelector('[data-testid="matchday-live"]')?.getAttribute('data-engine-step')) <= step) return;
              observer.disconnect(); document.querySelector('button[aria-label="Maçı duraklat"]')?.click();
            });
            observer.observe(document.body, { subtree: true, attributes: true });
          }, sample.afterStep);
          await page.getByRole('button', { name: 'Maça devam et', exact: true }).click();
          await page.waitForFunction((step) => Number(document.querySelector('[data-testid="matchday-live"]')?.getAttribute('data-engine-step')) > step,
            sample.afterStep, { timeout: 15000 });
          const advanced = await acknowledged(page), model = await page.evaluate(() => window.__liveStore.inspectPossessionPhase3());
          check('Yenilemeden sonraki gerçek sınırda sıradaki oyuncu değişikliği motorca uygulanır',
            advanced.step > sample.afterStep && model.facts.some((fact) => fact.type === 'SUBSTITUTION' && fact.playerOutId === outId && fact.playerInId === inId));
        } else {
          try {
            await page.waitForFunction((seq) => Number(document.querySelector('[data-testid="live-phaser"]')?.getAttribute('data-resolved-sequence') ?? 0) >= seq,
              observed.sequence, { timeout: 15000 });
          } catch (error) {
            const diagnostic = await page.evaluate(() => {
              const scene = window.__possessionScene, pitch = document.querySelector('[data-testid="live-phaser"]');
              return { pitch: pitch?.outerHTML.slice(0, 800), step: document.querySelector('[data-testid="matchday-live"]')?.getAttribute('data-engine-step'),
                scene: scene && { paused: scene.sys.isPaused(), presentationPaused: scene.presentationPaused, cinematic: scene.cinematic,
                  focus: scene.possessionFocus, progress: scene.trailProgress, tween: !!scene.activeBallTween }, frames: window.__possessionFrames?.slice(-15) };
            });
            console.error('Canlı zincir tanısı:', JSON.stringify(diagnostic));
            throw error;
          }
          await page.getByRole('button', { name: 'Maça devam et', exact: true }).waitFor();
          const order = await page.evaluate(() => window.__possessionOrder);
          const plays = await page.evaluate(() => window.__possessionPlays);
          const play = plays.find((item) => item.sequence === observed.sequence);
          const frames = play?.frames.filter((frame) => frame.action) ?? [];
          const indices = [...new Set(frames.map((frame) => frame.index))];
          check(`${strict ? 'StrictMode ' : ''}${mode}: zincir bitmeden sonraki motor adımı ilerlemez`, order.violations.length === 0, JSON.stringify(order.violations));
          check(`${mode}: gerçek Phaser kareleri kaydedilmiş oyuncuları ve tüm eylemleri sırayla gösterir`,
            plays.filter((item) => item.sequence === observed.sequence).length === 1
            && same(indices, sample.trace.actions.map((_, index) => index))
            && frames.every((frame) => frame.side === sample.trace.side && same(frame.action, sample.trace.actions[frame.index]))
            && frames.some((frame) => frame.phase === 'flight' && frame.progress > frame.index / sample.trace.actions.length
              && frame.progress < (frame.index + 1) / sample.trace.actions.length), `sıra=${indices.join('→')}, kare=${frames.length}`);
        }
      }
    } finally { await context.close(); }
  }
  for (const behavior of ['finish', 'reload']) {
    if (process.env.HM26_POSSESSION_LIVE_SCENARIO && process.env.HM26_POSSESSION_LIVE_SCENARIO !== 'goal') continue;
    const { page, context } = await open(390, false);
    try {
      const sample = await page.evaluate(() => window.__liveStore.seedPossessionAnimation('goal'));
      await observePossession(page); await resume(page);
      await page.evaluate(({ step, actions }) => {
        window.__goalPossessionSequence = 0;
        const observer = new MutationObserver(() => {
          const live = document.querySelector('[data-testid="matchday-live"]');
          const pitch = document.querySelector('[data-testid="live-phaser"]');
          const pause = document.querySelector('button[aria-label="Maçı duraklat"]');
          const seq = Number(pitch?.getAttribute('data-presented-sequence'));
          if (Number(live?.getAttribute('data-engine-step')) !== step || pitch?.getAttribute('data-presented-kind') !== 'goal'
              || Number(pitch?.getAttribute('data-presented-possession-actions')) !== actions || !pause || !seq) return;
          window.__goalPossessionSequence = seq; observer.disconnect(); pause.click();
        });
        observer.observe(document.body, { subtree: true, attributes: true, childList: true });
      }, { step: sample.afterStep, actions: sample.trace.actions.length });
      await page.getByRole('button', { name: 'Maça devam et', exact: true }).click();
      await page.waitForFunction(() => window.__goalPossessionSequence > 0, null, { timeout: 20000 });
      await page.getByRole('button', { name: 'Maça devam et', exact: true }).waitFor();
      let saved = await acknowledged(page);
      const sequence = await page.evaluate(() => window.__goalPossessionSequence);
      const delivered = await page.evaluate(() => window.__possessionPlays.map(({ sequence, trace }) => ({ sequence, trace })));
      check(`Gerçek gol (${behavior}): motorun pas zinciri sahaya bir kez ve kayıtlı aktörlerle gelir`,
        sample.event?.kind === 'goal' && saved.step === sample.afterStep && saved.stateHash === sample.afterHash
        && delivered.length === 1 && delivered[0].sequence === sequence && same(delivered[0].trace, sample.trace),
        `seed=${sample.seed}, eylem=${sample.trace.actions.length}`);
      check(`Gerçek gol (${behavior}): zincir bitmeden eski skor/günlük korunur ve gol sesi verilmez`,
        !same(sample.beforeScore, sample.afterScore) && same(saved.view.events, sample.beforeEvents)
        && await page.getByLabel(`Skor ${sample.beforeScore[0]} - ${sample.beforeScore[1]}`).isVisible()
        && (await page.getByLabel('Son maç gelişmesi').innerText()).includes('Atak sonuçlanıyor')
        && !(await page.evaluate(() => window.__liveStore.broadcastSounds())).some((sound) => sound.kind === 'goal'));
      // Pause at a genuine rendered flight frame, not a fabricated midpoint.
      await page.evaluate(() => { window.__pauseAtFlight = true; });
      await page.getByRole('button', { name: 'Maça devam et', exact: true }).click();
      await page.waitForFunction(() => !!window.__interruptSnapshot, null, { timeout: 10000 });
      await page.getByRole('button', { name: 'Maça devam et', exact: true }).waitFor();
      saved = await acknowledged(page);
      check(`Gerçek gol (${behavior}): pas ortasında duraklama golü açıklamaz ve hash'i korur`,
        saved.view.paused && saved.stateHash === sample.afterHash && same(saved.view.events, sample.beforeEvents)
        && await page.getByLabel(`Skor ${sample.beforeScore[0]} - ${sample.beforeScore[1]}`).isVisible()
        && !(await page.evaluate(() => window.__liveStore.broadcastSounds())).some((sound) => sound.kind === 'goal'));
      if (behavior === 'reload') {
        await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForFunction(() => !!window.__liveStore);
        await observePossession(page); await resume(page);
        const restored = await acknowledged(page);
        check('Pas ortasındaki gol checkpointi yenilenince gerçek skor henüz açıklanmaz ve eski zincir tekrarlanmaz',
          restored.stateHash === sample.afterHash && restored.view.paused && same(restored.view.events, sample.beforeEvents)
          && await page.getByLabel(`Skor ${sample.beforeScore[0]} - ${sample.beforeScore[1]}`).isVisible()
          && (await page.evaluate(() => window.__possessionPlays)).length === 0);
      }
      // The user resumes. Pause only after the score actually becomes visible,
      // allowing the real cue, audio effect and checkpoint to complete normally.
      await page.evaluate(([home, away]) => {
        const target = `Skor ${home} - ${away}`;
        const observer = new MutationObserver(() => {
          if (!document.querySelector(`[aria-label="${target}"]`)) return;
          observer.disconnect(); document.querySelector('button[aria-label="Maçı duraklat"]')?.click();
        });
        observer.observe(document.body, { subtree: true, attributes: true, childList: true, characterData: true });
      }, sample.afterScore);
      await page.getByRole('button', { name: 'Maça devam et', exact: true }).click();
      await page.getByLabel(`Skor ${sample.afterScore[0]} - ${sample.afterScore[1]}`).waitFor({ timeout: 20000 });
      await page.getByRole('button', { name: 'Maça devam et', exact: true }).waitFor();
      await page.waitForFunction(() => window.__liveStore.broadcastSounds().filter((sound) => sound.kind === 'goal').length === 1);
      const completed = await acknowledged(page), sounds = await page.evaluate(() => window.__liveStore.broadcastSounds());
      check(`Gerçek gol (${behavior}): tamamlandıktan sonra skor, gerçek olay ve gol sesi bir kez görünür`,
        completed.step === sample.afterStep && completed.stateHash === sample.afterHash && same(completed.view.events, sample.afterEvents)
        && sounds.filter((sound) => sound.kind === 'goal').length === 1);
      if (behavior === 'finish') {
        const plays = await page.evaluate(() => window.__possessionPlays), frames = plays[0].frames.filter((frame) => frame.action);
        check('Gerçek golün Phaser kareleri tüm pas aktörlerini motor sırasıyla gösterir',
          same([...new Set(frames.map((frame) => frame.index))], sample.trace.actions.map((_, index) => index))
          && frames.every((frame) => same(frame.action, sample.trace.actions[frame.index])));
      } else {
        check('Yenilenen gol yalnız kalan gerçek olayı sunar; önceki zincir ikinci kez canlandırılmaz',
          (await page.evaluate(() => window.__possessionPlays)).length === 0);
      }
    } finally { await context.close(); }
  }
  for (const kind of ['half-goal', 'card']) {
    if (process.env.HM26_POSSESSION_LIVE_SCENARIO && process.env.HM26_POSSESSION_LIVE_SCENARIO !== 'interruptions') continue;
    const { page, context } = await open(390, false);
    try {
      const sample = await page.evaluate((kind) => window.__liveStore.seedBroadcast(kind), kind);
      const targetIndex = kind === 'half-goal' ? sample.raw.findIndex((event) => event.kind === 'goal') : 0;
      const trace = sample.matchingTraces[targetIndex];
      if (!trace || trace.actions.length < 2) throw new Error(`Gerçek ${kind} örneğinde uygun zincir yok: seed=${sample.seed}`);
      await observePossession(page); await resume(page);
      if (kind === 'half-goal') {
        await page.getByRole('button', { name: 'Maça devam et', exact: true }).click();
        const talk = page.getByRole('dialog', { name: /Devre Arası/ }); await talk.waitFor();
        const half = await acknowledged(page), audio = await page.evaluate(() => window.__liveStore.broadcastSounds());
        check('Gerçek devre düdüğü pas zincirli golden önce karar ister; ikinci yarı skoru ve sesi açıklanmaz',
          sample.raw[0].kind === 'half' && half.step === sample.afterStep && half.stateHash === sample.afterHash && half.view.showTeamTalk
          && await page.getByLabel(`Skor ${sample.halfScore.home} - ${sample.halfScore.away}`).isVisible()
          && audio.filter((sound) => sound.kind === 'whistle-half').length === 1 && !audio.some((sound) => sound.kind === 'goal')
          && (await page.evaluate(() => window.__possessionPlays)).length === 0, `seed=${sample.seed}`);
        await page.evaluate(({ step, actions }) => {
          window.__afterHalfSequence = 0;
          const observer = new MutationObserver(() => {
            const pitch = document.querySelector('[data-testid="live-phaser"]');
            const pause = document.querySelector('button[aria-label="Maçı duraklat"]');
            const seq = Number(pitch?.getAttribute('data-presented-sequence'));
            if (Number(document.querySelector('[data-testid="matchday-live"]')?.getAttribute('data-engine-step')) !== step
                || pitch?.getAttribute('data-presented-kind') !== 'goal'
                || Number(pitch?.getAttribute('data-presented-possession-actions')) !== actions || !pause || !seq) return;
            window.__afterHalfSequence = seq; observer.disconnect(); pause.click();
          });
          observer.observe(document.body, { subtree: true, attributes: true, childList: true });
        }, { step: sample.afterStep, actions: trace.actions.length });
        await talk.getByRole('button', { name: /Sessiz kal/ }).click();
        await page.waitForFunction(() => window.__afterHalfSequence > 0, null, { timeout: 20000 });
        await page.getByRole('button', { name: 'Maça devam et', exact: true }).waitFor();
        const held = await acknowledged(page), plays = await page.evaluate(() => window.__possessionPlays);
        check('Devre seçimi sonrası gerçek gol zinciri bir kez başlar; skor hâlâ ilk yarıdadır',
          held.step === sample.afterStep && held.commands.filter((command) => command.type === 'TEAM_TALK').length === 1
          && plays.length === 1 && same(plays[0].trace, trace)
          && await page.getByLabel(`Skor ${sample.halfScore.home} - ${sample.halfScore.away}`).isVisible()
          && !(await page.evaluate(() => window.__liveStore.broadcastSounds())).some((sound) => sound.kind === 'goal'));
        await page.evaluate(([home, away]) => {
          const observer = new MutationObserver(() => {
            if (!document.querySelector(`[aria-label="Skor ${home} - ${away}"]`)) return;
            observer.disconnect(); document.querySelector('button[aria-label="Maçı duraklat"]')?.click();
          });
          observer.observe(document.body, { subtree: true, attributes: true, childList: true, characterData: true });
        }, sample.score);
        await page.getByRole('button', { name: 'Maça devam et', exact: true }).click();
        await page.getByLabel(`Skor ${sample.score[0]} - ${sample.score[1]}`).waitFor({ timeout: 20000 });
        await page.getByRole('button', { name: 'Maça devam et', exact: true }).waitFor();
        await page.waitForFunction(() => window.__liveStore.broadcastSounds().some((sound) => sound.kind === 'goal'));
        const finished = await acknowledged(page), sounds = await page.evaluate(() => window.__liveStore.broadcastSounds());
        check('Devre kararından sonra gol yalnız rota tamamlanınca bir kez açıklanır',
          finished.step === sample.afterStep && finished.commands.filter((command) => command.type === 'TEAM_TALK').length === 1
          && finished.view.events.some((event) => event.kind === 'goal' && event.text === sample.raw[targetIndex].text)
          && sounds.filter((sound) => sound.kind === 'whistle-half').length === 1 && sounds.filter((sound) => sound.kind === 'goal').length === 1
          && (await page.evaluate(() => window.__possessionPlays)).length === 1);
      } else {
        await page.evaluate(({ step, actions }) => {
          window.__beforeCardSequence = 0;
          const observer = new MutationObserver(() => {
            const pitch = document.querySelector('[data-testid="live-phaser"]');
            const pause = document.querySelector('button[aria-label="Maçı duraklat"]');
            const seq = Number(pitch?.getAttribute('data-presented-sequence'));
            if (Number(document.querySelector('[data-testid="matchday-live"]')?.getAttribute('data-engine-step')) !== step
                || Number(pitch?.getAttribute('data-presented-possession-actions')) !== actions || !pause || !seq) return;
            window.__beforeCardSequence = seq; observer.disconnect(); pause.click();
          });
          observer.observe(document.body, { subtree: true, attributes: true, childList: true });
        }, { step: sample.afterStep, actions: trace.actions.length });
        await page.getByRole('button', { name: 'Maça devam et', exact: true }).click();
        await page.waitForFunction(() => window.__beforeCardSequence > 0, null, { timeout: 20000 });
        await page.getByRole('button', { name: 'Maça devam et', exact: true }).waitFor();
        const held = await acknowledged(page), sequence = await page.evaluate(() => window.__beforeCardSequence);
        const plays = await page.evaluate(() => window.__possessionPlays);
        check('Gerçek kart partisinde kayıtlı zincir karardan önce bir kez başlar; kart sesi önden verilmez',
          sample.raw[0].kind === 'info' && sample.raw.some((event) => event.kind === 'card')
          && held.stateHash === sample.afterHash && plays.length === 1 && same(plays[0].trace, trace)
          && !(await page.getByRole('dialog', { name: 'Karar Anı' }).count())
          && !(await page.evaluate(() => window.__liveStore.broadcastSounds())).some((sound) => sound.kind === 'card'), `seed=${sample.seed}`);
        await page.evaluate((sequence) => {
          window.__cardOrderViolations = [];
          const observer = new MutationObserver(() => {
            const pitch = document.querySelector('[data-testid="live-phaser"]');
            const stage = document.querySelector('[aria-label="Son maç gelişmesi"]');
            const resolved = Number(pitch?.getAttribute('data-resolved-sequence') ?? 0);
            if (stage?.getAttribute('data-broadcast-kind') === 'card' && resolved < sequence) window.__cardOrderViolations.push(resolved);
            if (stage?.getAttribute('data-broadcast-kind') === 'card') observer.disconnect();
          });
          observer.observe(document.body, { subtree: true, attributes: true, childList: true });
        }, sequence);
        await page.getByRole('button', { name: 'Maça devam et', exact: true }).click();
        const dialog = page.getByRole('dialog', { name: 'Karar Anı' }); await dialog.waitFor({ timeout: 20000 });
        const card = await acknowledged(page), cardSeq = Number(await page.getByLabel('Son maç gelişmesi').getAttribute('data-broadcast-sequence'));
        check('Zincir tamamlandıktan sonra gerçek kart kararı ve sesi bir kez, aynı adımda açılır',
          card.step === sample.afterStep && card.stateHash === sample.afterHash && card.view.paused && card.view.decision?.kind === 'card'
          && cardSeq > sequence && (await page.evaluate(() => window.__cardOrderViolations)).length === 0
          && (await page.evaluate(() => window.__liveStore.broadcastSounds())).filter((sound) => sound.kind === 'card').length === 1);
        await page.evaluate((cardSeq) => {
          const observer = new MutationObserver(() => {
            const stage = document.querySelector('[aria-label="Son maç gelişmesi"]');
            if (Number(stage?.getAttribute('data-broadcast-sequence') ?? 0) <= cardSeq) return;
            const pause = document.querySelector('button[aria-label="Maçı duraklat"]');
            if (pause) { observer.disconnect(); pause.click(); }
          });
          observer.observe(document.body, { subtree: true, attributes: true, childList: true });
        }, cardSeq);
        await dialog.getByRole('button', { name: 'Devam Et', exact: true }).click();
        await page.waitForFunction((cardSeq) => Number(document.querySelector('[aria-label="Son maç gelişmesi"]')?.getAttribute('data-broadcast-sequence') ?? 0) > cardSeq,
          cardSeq, { timeout: 20000 });
        await page.getByRole('button', { name: 'Maça devam et', exact: true }).waitFor();
        const continued = await acknowledged(page);
        check('Kart kararı kapanınca kuyruk sürer; aynı gerçek zincir yeniden gösterilmez',
          continued.step === sample.afterStep && same(continued.view.events.slice(-sample.raw.length), sample.raw)
          && (await page.evaluate(() => window.__possessionPlays)).length === 1);
      }
    } finally { await context.close(); }
  }
  for (const kind of ['reduced', 'stalled']) {
    if (process.env.HM26_POSSESSION_LIVE_SCENARIO && process.env.HM26_POSSESSION_LIVE_SCENARIO !== 'safety') continue;
    const { page, context } = await open(320, false);
    try {
      if (kind === 'reduced') {
        await page.evaluate(() => window.__liveStore.setAppearance('dark', { reduceMotion: true }));
        await page.waitForFunction(() => window.__liveStore.snapshot().career.settings.reduceMotion === true);
      }
      const sample = await page.evaluate(() => window.__liveStore.seedPossessionAnimation('silent'));
      await observePossession(page);
      if (kind === 'stalled') await page.evaluate(async () => {
        // Deliberately drop just the next real possession cue to verify the
        // bounded watchdog. This test-only fault never changes engine state.
        const { PitchScene } = await import('/src/components/assets/PhaserPitch.tsx');
        window.__stalledCalls = 0;
        PitchScene.prototype.playPossession = function () { window.__stalledCalls++; };
      });
      await resume(page);
      if (kind === 'stalled') await page.getByRole('button', { name: '4 kat hız' }).click();
      await acknowledged(page);
      await page.evaluate(({ step, fallback }) => {
        const observer = new MutationObserver(() => {
          const current = Number(document.querySelector('[data-testid="matchday-live"]')?.getAttribute('data-engine-step'));
          const ready = fallback ? document.body.textContent.includes('Saha animasyonu yüklenemedi') : current === step;
          if (!ready) return;
          const pause = document.querySelector('button[aria-label="Maçı duraklat"]');
          if (pause) { observer.disconnect(); pause.click(); }
        });
        observer.observe(document.body, { subtree: true, attributes: true, childList: true, characterData: true });
      }, { step: sample.afterStep, fallback: kind === 'stalled' });
      await page.getByRole('button', { name: 'Maça devam et', exact: true }).click();
      if (kind === 'stalled') await page.getByText('Saha animasyonu yüklenemedi').waitFor({ timeout: 15000 });
      else await page.waitForFunction((step) => Number(document.querySelector('[data-testid="matchday-live"]')?.getAttribute('data-engine-step')) === step,
        sample.afterStep, { timeout: 15000 });
      await page.getByRole('button', { name: 'Maça devam et', exact: true }).waitFor();
      const saved = await acknowledged(page);
      if (kind === 'reduced') {
        check('Azaltılmış harekette gerçek sessiz adım pas animasyonu, ek olay veya ses olmadan kaydedilir',
          saved.step === sample.afterStep && saved.stateHash === sample.afterHash && same(saved.view.events, sample.afterEvents)
          && await page.getByTestId('live-phaser').getAttribute('data-reduced-motion') === 'true'
          && (await page.evaluate(() => window.__possessionPlays)).length === 0
          && (await page.evaluate(() => window.__liveStore.broadcastSounds())).length === 0);
      } else {
        check('Testte bilerek takılan gerçek altı eylemli zincir sınırlı sürede güvenli saha yedeğine geçer',
          saved.step === sample.afterStep && saved.stateHash === sample.afterHash && same(saved.view.events, sample.afterEvents)
          && await page.evaluate(() => window.__stalledCalls === 1)
          && await page.getByText('Saha animasyonu yüklenemedi').isVisible());
        await page.evaluate((step) => {
          const observer = new MutationObserver(() => {
            if (Number(document.querySelector('[data-testid="matchday-live"]')?.getAttribute('data-engine-step')) <= step) return;
            observer.disconnect(); document.querySelector('button[aria-label="Maçı duraklat"]')?.click();
          });
          observer.observe(document.body, { subtree: true, attributes: true });
        }, sample.afterStep);
        await page.getByRole('button', { name: 'Maça devam et', exact: true }).click();
        await page.waitForFunction((step) => Number(document.querySelector('[data-testid="matchday-live"]')?.getAttribute('data-engine-step')) > step,
          sample.afterStep, { timeout: 12000 });
        check('Saha yedeğinde kullanıcı devam edince gerçek motor sonraki adıma geçebilir', (await acknowledged(page)).step > sample.afterStep);
      }
    } finally { await context.close(); }
  }
  check('Gerçek maç tarayıcısında yakalanmamış hata yok', errors.length === 0, errors.join(' | '));
} catch (error) { failed++; console.error('❌ Canlı animasyon testi tamamlanamadı:', error); }
finally { await browser?.close(); await server?.close(); }
console.log(`\nPOSSESSION-LIVE-BROWSER: ${passed}/${passed + failed}`);
if (failed) process.exitCode = 1;
