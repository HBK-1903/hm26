// Chromium + actual Phaser POST_UPDATE frames. Synthetic cues exercise rendering;
// the separate live test supplies real match-engine observations and checkpoints.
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
const near = (a, b, epsilon = 0.2) => Math.abs(a - b) <= epsilon;
const nextFrames = (page) => page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
let sequence = 3000;
const makeEvent = (side = 'home', kind = 'info') => {
  const id = (number) => `${side}-${number}`;
  const path = ['C-D', 'C-M', 'R-M', 'C-A'];
  return { kind, side, path, sequence: ++sequence, possession: { side, path, actions: [
    { fromId: id(2), toId: id(5), fromZone: 'C-D', toZone: 'C-M', intent: 'progressive' },
    { fromId: id(5), toId: id(5), fromZone: 'C-M', toZone: 'R-M', intent: 'progressive' },
    { fromId: id(5), toId: id(10), fromZone: 'R-M', toZone: 'C-A', intent: 'through' },
  ] } };
};
const backpass = () => ({ kind: 'info', side: 'home', signal: 'backpass', actors: ['home-5', 'home-2'], path: ['C-M', 'C-D'], sequence: ++sequence,
  possession: { side: 'home', path: ['C-M', 'C-D'], actions: [{ fromId: 'home-5', toId: 'home-2', fromZone: 'C-M', toZone: 'C-D', intent: 'backpass' }] } });
try {
  server = await createViteServer({ server: { host: '127.0.0.1', port, strictPort: true }, logLevel: 'silent' });
  await server.listen();
  browser = await chromium.launch({ ...(process.env.HM26_CHROMIUM ? { executablePath: process.env.HM26_CHROMIUM } : {}), args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const page = await browser.newPage({ viewport: { width: 800, height: 620 }, locale: 'tr' });
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(`http://127.0.0.1:${port}/tools/pitch-motion-fixture.html`);
  await page.waitForFunction(() => window.__pitchReady, null, { timeout: 20000 });
  const snapshot = () => page.evaluate(() => window.__pitchFixture.snapshot());
  const update = (patch) => page.evaluate((value) => window.__pitchFixture.update(value), patch);
  const prepare = async (speed = 640, reduced = false, side = 'home') => {
    await page.evaluate(({ speed, reduced, side }) => {
      const f = window.__pitchFixture;
      f.update({ paused: true, reduceMotion: true, stepMs: speed, runtime: { x: 50, y: 15, z: 0, owner: side, ownerId: `${side}-10`, activeIds: [] } });
      f.update({ paused: false, reduceMotion: reduced, stepMs: speed });
    }, { speed, reduced, side });
  };
  const play = async (event) => {
    await page.evaluate((cue) => { const f = window.__pitchFixture; f.startMotionTrace(); f.event(cue); }, event);
    await page.waitForFunction((seq) => window.__pitchFixture.resolvedSequences().includes(seq), event.sequence, { timeout: 10000 });
    return page.evaluate(() => window.__pitchFixture.endMotionTrace());
  };
  const countActions = (frames) => [...new Set(frames.filter((frame) => frame.possession).map((frame) => frame.possession.index))];
  const ballNear = (frame, id, side) => {
    const p = frame.sprites[id];
    return !!p && Math.abs(frame.ball.x - p.x) < 0.4 && (side === 'home' ? frame.ball.y < p.y : frame.ball.y > p.y)
      && Math.abs(frame.ball.y - p.y) >= 10 && Math.abs(frame.ball.y - p.y) <= 22;
  };
  for (const [label, speed] of [['1×', 640], ['2×', 260], ['4×', 90]]) {
    await prepare(speed);
    const event = makeEvent();
    const frames = await play(event);
    const indices = countActions(frames);
    const matches = frames.filter((frame) => frame.possession).every((frame) => {
      const action = event.possession.actions[frame.possession.index];
      return frame.possession.fromId === action.fromId && frame.possession.toId === action.toId && frame.possession.intent === action.intent;
    });
    const movingPass = frames.filter((frame) => frame.possession?.index === 0 && frame.possession.phase === 'flight'
      && frame.progress > .01 && frame.progress < .32 && frame.alpha > .99);
    const carry = frames.filter((frame) => frame.possession?.index === 1 && frame.possession.phase === 'flight' && frame.alpha > .99);
    check(`${label}: gerçek Phaser karelerinde üç eylem ve kayıtlı oyuncular sırayı korur`, same(indices, [0, 1, 2]) && matches,
      `kare=${frames.length}, sıra=${indices.join('→')}`);
    check(`${label}: pas gerçekten topla ilerler; taşıma aynı oyuncunun hemen önünde kalır`, movingPass.length > 0 && carry.length > 0
      && carry.every((frame) => ballNear(frame, 'home-5', 'home')) && movingPass.every((frame) => frame.lift === 0),
      `pas karesi=${movingPass.length}, taşıma karesi=${carry.length}; uçuş=${frames.filter((frame) => frame.possession?.index === 0 && frame.possession.phase === 'flight').map((frame) => `${frame.progress.toFixed(2)}/${frame.alpha.toFixed(2)}`).join(',')}`);
  }
  await prepare(640, false, 'away');
  const awayEvent = makeEvent('away');
  const awayFrames = await play(awayEvent);
  const awayCarry = awayFrames.filter((frame) => frame.possession?.index === 1 && frame.possession.phase === 'flight' && frame.alpha > .99);
  check('Deplasmanda gerçek zincir ters hücum yönünde ve top aynı taşıyıcının önündedir', same(countActions(awayFrames), [0, 1, 2])
    && awayCarry.length > 0 && awayCarry.every((frame) => ballNear(frame, 'away-5', 'away'))
    && awayFrames.filter((frame) => frame.possession?.index === 0 && frame.possession.phase === 'flight').some((frame) => frame.ball.y > frame.sprites['away-2'].y),
    `taşıma karesi=${awayCarry.length}`);

  for (const [from, to, label] of [[640, 90, '1× → 4×'], [90, 640, '4× → 1×']]) {
    await prepare(from);
    const event = backpass();
    const held = await page.evaluate((cue) => {
      const f = window.__pitchFixture; f.startMotionTrace();
      const promise = f.waitForPossessionFrame(0, 'flight', .04, true);
      f.event(cue); return promise;
    }, event);
    await nextFrames(page);
    const still = await snapshot();
    await update({ stepMs: to });
    const changed = await snapshot();
    // Phaser queues the scene pause until the next manager update; the frame
    // captured immediately after requesting it may not yet report isPaused.
    const frozen = held.found && still.paused && near(held.snapshot.trailProgress, still.trailProgress, .00001)
      && near(held.snapshot.ball.x, still.ball.x, .01) && near(held.snapshot.ball.y, still.ball.y, .01)
      && near(still.trailProgress, changed.trailProgress, .00001);
    const scaled = typeof changed.ballTweenTimeScale === 'number' && (to < from ? changed.ballTweenTimeScale > 1 : changed.ballTweenTimeScale < 1);
    await update({ paused: false });
    await page.waitForFunction((seq) => window.__pitchFixture.resolvedSequences().includes(seq), event.sequence, { timeout: 10000 });
    const frames = await page.evaluate(() => window.__pitchFixture.endMotionTrace());
    const progressed = frames.some((frame) => frame.progress > held.snapshot.trailProgress);
    const resolves = await page.evaluate((seq) => window.__pitchFixture.resolvedSequences().filter((id) => id === seq).length, event.sequence);
    check(`${label}: pas ortasında duraklatma ve hız değişimi konumu korur, devamda bir kez tamamlanır`, frozen && scaled && progressed && resolves === 1,
      `kare=${frames.length}, ilerleme=${held.snapshot.trailProgress.toFixed(2)}, ölçek=${changed.ballTweenTimeScale}, durdu=${frozen}, hızlandı=${scaled}, ilerledi=${progressed}, çözüm=${resolves}; pause=${held.snapshot.paused}/${still.paused}, ilerleme=${held.snapshot.trailProgress.toFixed(3)}/${still.trailProgress.toFixed(3)}/${changed.trailProgress.toFixed(3)}, top=${JSON.stringify([held.snapshot.ball, still.ball])}; kareler=${frames.map((frame) => frame.progress.toFixed(2)).join(',')}`);
  }

  await prepare(640, true);
  const reduced = makeEvent();
  const reducedResult = await page.evaluate((cue) => { const f = window.__pitchFixture; f.event(cue); return { state: f.snapshot(), resolved: f.resolvedSequences() }; }, reduced);
  check('Azaltılmış harekette zincir oynatılmaz; kayıtlı son bölge statik ve işaret çözülmüş kalır',
    !reducedResult.state.possession && !reducedResult.state.cinematic && reducedResult.state.possessionActions === 0
    && reducedResult.resolved.includes(reduced.sequence) && reducedResult.state.trailProgress === 1);

  await prepare(640);
  const cancelReduced = makeEvent();
  const pausedMid = await page.evaluate((cue) => { const f = window.__pitchFixture; const wait = f.waitForPossessionFrame(0, 'flight', .04, true); f.event(cue); return wait; }, cancelReduced);
  await update({ reduceMotion: true });
  const afterReduced = await snapshot();
  check('Hareket ortasında azaltılmış hareket açılması zinciri güvenle durdurur ve yayını kilitlemez', pausedMid.found
    && !afterReduced.cinematic && !afterReduced.possession && (await page.evaluate((seq) => window.__pitchFixture.resolvedSequences().includes(seq), cancelReduced.sequence)));

  await prepare(640);
  const goal = makeEvent('home', 'goal');
  const goalFrames = await play(goal);
  const earlyGoal = goalFrames.filter((frame) => frame.cinematic && frame.progress < .999);
  const arrival = goalFrames.find((frame) => frame.resolved.includes(goal.sequence));
  check('Zincirli gerçek gol işaretinde bant, ağ ve çözüm son pas bitmeden görünmez', earlyGoal.length > 0
    && earlyGoal.every((frame) => !frame.goalBadge && !frame.goalNet && !frame.resolved.includes(goal.sequence))
    && !!arrival && arrival.goalBadge && arrival.goalNet);

  await prepare(640);
  const malformed = makeEvent();
  malformed.possession.actions[1].fromId = 'not-the-receiver';
  const malformedState = await page.evaluate((cue) => { const f = window.__pitchFixture; f.event(cue); return f.snapshot(); }, malformed);
  check('Kopuk aktör zinciri pas veya oyuncu kimliği uydurmaz; bilinen bölge yolu güvenli yedeğe döner',
    malformedState.possessionActions === 0 && !malformedState.possession && !Object.values(malformedState.sprites).some((sprite) => sprite.focus.startsWith('passer:') || sprite.focus.startsWith('receiver:')));

  await prepare(640);
  const wrongActor = makeEvent();
  wrongActor.possession.actions[2].toId = 'missing-player';
  const missing = await page.evaluate((cue) => { const f = window.__pitchFixture; f.event(cue); return f.snapshot(); }, wrongActor);
  check('Kadrosu eksik oyuncuya kesin pas sahibi/alıcı vurgusu yapılmaz', missing.possessionActions === 0 && !missing.possession);
  await prepare(640);
  const wrongSide = makeEvent(); wrongSide.possession.side = 'away';
  const mismatch = await page.evaluate((cue) => { const f = window.__pitchFixture; f.event(cue); return f.snapshot(); }, wrongSide);
  check('Çelişkili taraf veya olay rotası gerçek zincire dönüştürülmez', mismatch.possessionActions === 0 && !mismatch.possession);
  await prepare(640);
  const originalAway = await page.evaluate(() => window.__pitchFixture.getTeam('away'));
  const duplicatedAway = structuredClone(originalAway); duplicatedAway.players[2].id = 'home-2';
  await update({ away: duplicatedAway });
  const duplicated = makeEvent();
  const duplicateState = await page.evaluate((cue) => { const f = window.__pitchFixture; f.event(cue); return f.snapshot(); }, duplicated);
  check('Aynı oyuncu kimliği iki kadroda görünüyorsa pas aktörü seçilmez', duplicateState.possessionActions === 0 && !duplicateState.possession);
  await update({ away: originalAway, reduceMotion: true });

  await prepare(640);
  const resizeEvent = makeEvent();
  const resizeHeld = await page.evaluate((cue) => { const f = window.__pitchFixture; const wait = f.waitForPossessionFrame(0, 'flight', .04, true); f.event(cue); return wait; }, resizeEvent);
  await page.evaluate(() => window.__pitchFixture.resize(280, 380));
  const resized = await snapshot();
  check('Zincir ortasında dar ekrana boyut değişimi eski koordinatları temizler ve yayını çözer', resizeHeld.found && resized.width === 280 && resized.height === 380
    && !resized.cinematic && !resized.possession && (await page.evaluate((seq) => window.__pitchFixture.resolvedSequences().includes(seq), resizeEvent.sequence)));
  await page.setViewportSize({ width: 320, height: 568 });
  await prepare(260);
  const mobile = makeEvent();
  const mobileFrames = await play(mobile);
  check('320 px mobil görünümde gerçek Phaser zinciri saha sınırları içinde oynar', same(countActions(mobileFrames), [0, 1, 2])
    && mobileFrames.filter((frame) => frame.cinematic).every((frame) => frame.ball.x >= 0 && frame.ball.x <= 280 && frame.ball.y >= 0 && frame.ball.y <= 380));
  await page.evaluate(() => window.__pitchFixture.resize(620, 780));
  await prepare(260);
  const desktop = makeEvent();
  const desktopFrames = await play(desktop);
  check('Geniş sahaya geçişte aynı eylemler yeni boyutlara göre oynar', same(countActions(desktopFrames), [0, 1, 2])
    && desktopFrames.filter((frame) => frame.cinematic).every((frame) => frame.ball.x >= 0 && frame.ball.x <= 620 && frame.ball.y >= 0 && frame.ball.y <= 780));
  check('Tarayıcıda yakalanmamış animasyon hatası yok', errors.length === 0, errors.join(' | '));
} catch (error) { failed++; console.error('❌ Test tamamlanamadı:', error); }
finally { await browser?.close(); await server?.close(); }
console.log(`\nPOSSESSION-ANIMATION-BROWSER: ${passed}/${passed + failed}`);
if (failed) process.exitCode = 1;
