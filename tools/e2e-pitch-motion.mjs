// Deterministic real-Chromium motion checks against the actual Phaser scene and React wrapper.
// The isolated fixture is served by Vite only for this test; it is not part of the PWA.
import { chromium } from 'playwright';
import { createServer } from 'node:net';
import { createServer as createViteServer } from 'vite';

async function freePort() {
  const probe = createServer();
  await new Promise((resolve, reject) => { probe.once('error', reject); probe.listen(0, '127.0.0.1', resolve); });
  const port = probe.address().port;
  await new Promise((resolve) => probe.close(resolve));
  return port;
}
let server, browser;
let total = 0, failed = 0;
const errors = [];
const check = (name, condition, detail = '') => {
  total++; if (!condition) failed++;
  console.log(`${condition ? '✅' : '❌'} ${name}${detail ? ` | ${detail}` : ''}`);
};
const closeTo = (a, b, tolerance = 1) => Math.abs(a - b) <= tolerance;
const samePoint = (a, b, tolerance = 0.2) => closeTo(a.x, b.x, tolerance) && closeTo(a.y, b.y, tolerance);
const carrying = (frame, id, side) => {
  const player = frame.sprites[id], delta = player && frame.ball.y - player.y;
  return frame.carrier === `${side}:${id}` && player && closeTo(frame.ball.x, player.x, .05)
    && (side === 'home' ? delta < -8 && delta > -22 : delta > 8 && delta < 22);
};
try {
  // Await the server itself rather than parsing Vite's colorized console output.
  // The latter differs between CI and local terminals and can split across streams.
  const port = await freePort();
  server = await createViteServer({ server: { host: '127.0.0.1', port, strictPort: true }, logLevel: 'silent' });
  await server.listen();
  const executablePath = process.env.HM26_CHROMIUM;
  browser = await chromium.launch(executablePath ? { executablePath, args: ['--no-sandbox', '--single-process', '--no-zygote', '--disable-dev-shm-usage'] } : {});
  const page = await browser.newPage({ viewport: { width: 800, height: 620 }, locale: 'tr' });
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(`http://127.0.0.1:${port}/tools/pitch-motion-fixture.html`);
  await page.waitForFunction(() => window.__pitchReady, null, { timeout: 15000 });
  await page.locator('#react-pitch canvas[role="img"]').waitFor({ timeout: 15000 });
  await page.waitForTimeout(350);
  const snapshot = () => page.evaluate(() => window.__pitchFixture.snapshot());
  const update = (patch) => page.evaluate((value) => window.__pitchFixture.update(value), patch);
  const updateAndSnapshot = (patch) => page.evaluate((value) => { window.__pitchFixture.update(value); return window.__pitchFixture.snapshot(); }, patch);
  const fire = (event) => page.evaluate((value) => window.__pitchFixture.event(value), event);
  const initial = await snapshot();
  check('Durdurulmuş başlangıçta 22 oyuncu köşeden gelmeden doğru yerde', initial.count === 22 && initial.paused && Object.values(initial.sprites).every((p) => p.x > 20 && p.y > 20 && samePoint(p, p.target)), `oyuncu=${initial.count} duraklatıldı=${initial.paused}`);
  check('İlk top ve gerçek sahibi başlangıçta sahada aynı bölgede', closeTo(initial.ball.x, initial.sprites['home-8'].x, 1) && Math.abs(initial.ball.y - initial.sprites['home-8'].y) < 15);
  check('Top detayı başlangıçta topun gerçek konumunda', closeTo(initial.ballDetail.x, initial.ball.x, .01) && closeTo(initial.ballDetail.y, initial.ballY, .01));

  // The React wrapper must also receive that snapshot after asynchronous boot,
  // even though no match tick is allowed to happen while paused.
  const png = await page.locator('#react-pitch canvas').screenshot();
  const colors = await page.evaluate(async (base64) => {
    const image = new Image(); image.src = `data:image/png;base64,${base64}`; await image.decode();
    const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height;
    const context = canvas.getContext('2d'); context.drawImage(image, 0, 0);
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
    let red = 0, blue = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      const r = pixels[i], g = pixels[i + 1], b = pixels[i + 2];
      if (r > 110 && r > g * 1.4 && r > b * 1.3) red++;
      if (b > 100 && b > r * 1.3 && b > g * 1.1) blue++;
    }
    return { red, blue };
  }, png.toString('base64'));
  check('Asenkron React açılışı duraklatılmışken iki takımı da çizer', colors.red > 200 && colors.blue > 200, JSON.stringify(colors));

  // The React wrapper and the separately controlled scene are independent
  // games. Keep only one running for motion measurements, like the real app;
  // two simultaneous render loops can starve each other on CI. Phaser destroys
  // a game on its next frame, so allow that teardown before measuring motion.
  await page.evaluate(() => window.__pitchFixture.unmountReact());
  await page.waitForFunction(() => !document.querySelector('#react-pitch canvas'), null, { timeout: 5000 });
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  check('React sahası temizlenince kontrollü saha açık kalır',
    await page.locator('#react-pitch canvas').count() === 0 && await page.locator('#controlled-pitch canvas').count() === 1);

  // A single recorded zone can coincide with the current carrier's ball. In
  // that case finishing the route must not start a needless fade on top of it.
  // The fractional runtime point deliberately aligns the carrier at C-M;
  // this is a synthetic presentation fixture, not a new engine trajectory.
  const sameTarget = await page.evaluate(() => {
    const fixture = window.__pitchFixture;
    const y = 50 + (12.8 / (440 - 35.2) * 100 - 2.5);
    fixture.update({ reduceMotion: true, runtime: { x: 50, y, z: 0, owner: 'home', ownerId: 'home-8', activeIds: [] } });
    fixture.update({ reduceMotion: false });
    const before = fixture.snapshot();
    fixture.event({ kind: 'info', side: 'home', path: ['C-M'], actors: [], sequence: 908 });
    const after = fixture.snapshot();
    return { before, after, resolved: fixture.resolvedSequences().filter((sequence) => sequence === 908).length };
  });
  check('Kayıtlı bölge mevcut taşıyıcıyla çakışınca yeniden solma başlamaz ve işaret bir kez çözülür',
    sameTarget.resolved === 1 && sameTarget.after.carrierKey === 'home:home-8' && !sameTarget.after.cinematic
    && sameTarget.after.ballTweenDuration === null && sameTarget.after.ballAlpha === 1
    && samePoint(sameTarget.before.ball, sameTarget.after.ball, .1),
    `çözüm=${sameTarget.resolved}, solma=${sameTarget.after.ballTweenDuration}, taşıyıcı=${sameTarget.after.carrierKey}`);
  await update({ reduceMotion: true, runtime: { x: 20, y: 82, z: 0, owner: 'home', ownerId: 'home-8', activeIds: ['home-8'] } });
  await update({ reduceMotion: false });

  await update({ paused: false, stepMs: 640 });
  await page.waitForFunction(() => !window.__pitchFixture.snapshot().paused, null, { timeout: 5000 });
  await page.evaluate(() => window.__pitchFixture.startMotionTrace());
  const start = await updateAndSnapshot({ runtime: { x: 80, y: 18, z: 0, owner: 'home', ownerId: 'home-8', activeIds: ['home-8'] } });
  await page.waitForFunction(() => !window.__pitchFixture.snapshot().playerMotions['home-8'], null, { timeout: 5000 });
  const followed = await snapshot();
  const followTrace = await page.evaluate(() => window.__pitchFixture.endMotionTrace());
  const carryFrames = followTrace.filter((frame) => frame.carrier === 'home:home-8');
  const expectedX = 17.6 + 0.8 * (320 - 35.2), expectedY = 17.6 + 0.18 * (440 - 35.2);
  check('Aynı gerçek sahibi hareket ederken top bütün ara karelerde yanında kalır', carryFrames.length > 3
    && carryFrames.every((frame) => carrying(frame, 'home-8', 'home')) && followed.ball.x > start.ball.x + 100,
    `kare=${carryFrames.length}, x=${start.ball.x.toFixed(1)} → ${followed.ball.x.toFixed(1)}`);
  // Phaser wraps container rotation at ±π. Inspect consecutive real frames.
  const rotations = carryFrames.map((frame) => frame.rotation);
  const angleDelta = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
  const turning = rotations.slice(1).some((angle, index) => angleDelta(angle, rotations[index]) > .1);
  check('Top deseni taşıyıcıyla sahada hareket ettiği karelerde döner', turning
    && closeTo(followed.ballDetail.x, followed.ball.x, .01) && closeTo(followed.ballDetail.y, followed.ballY, .01));
  check('Top sahibi ve hareket hedefi güncel motor verisinden çizilir', Math.abs(followed.sprites['home-8'].target.x - expectedX) < 1
    && Math.abs(followed.sprites['home-8'].target.y - expectedY) < 15 && followed.carrierKey === 'home:home-8');

  // The new player and the height hint do not record a pass from the previous
  // owner. The only discontinuity must occur in a fully transparent frame.
  await page.evaluate(() => window.__pitchFixture.startMotionTrace());
  await update({ runtime: { x: 80, y: 18, z: 24, owner: 'home', ownerId: 'home-10', activeIds: ['home-10'] } });
  await page.waitForFunction(() => { const s = window.__pitchFixture.snapshot(); return s.carrierKey === 'home:home-10' && s.ballAlpha === 1; }, null, { timeout: 5000 });
  const handoff = await snapshot();
  const handoffTrace = await page.evaluate(() => window.__pitchFixture.endMotionTrace());
  const firstNewCarrier = handoffTrace.findIndex((frame) => frame.carrier === 'home:home-10');
  check('Yeni sahibin konumuna nötr geçiş görünmez karede yapılır; uydurma pas çizilmez', firstNewCarrier >= 0
    && handoffTrace[firstNewCarrier].alpha === 0
    && handoffTrace.slice(0, firstNewCarrier).every((frame) => samePoint(frame.ball, followed.ball, .1))
    && handoffTrace.slice(firstNewCarrier).every((frame) => carrying(frame, 'home-10', 'home')),
    `kare=${handoffTrace.length}, ilk yeni taşıyıcı=${firstNewCarrier}, opaklık=${handoffTrace[firstNewCarrier]?.alpha}`);
  check('Yükseklik ipucu kaydedilmemiş bir başlangıç rotasına dönüştürülmez; gerçek sahibi gösterilir', handoff.carrierKey === 'home:home-10'
    && handoff.ballLift === 0 && closeTo(handoff.ballY, handoff.ball.y, .01));

  // Queue movement and pause at the same presentation boundary, guaranteeing
  // there is unfinished motion even if the browser skipped animation frames.
  await update({ paused: true, runtime: { x: 20, y: 82, z: 0, owner: 'home', ownerId: 'home-8', activeIds: ['home-8'] } });
  await page.waitForTimeout(70); const frozen1 = await snapshot();
  await page.waitForTimeout(260); const frozen2 = await snapshot();
  check('Maç duraklatılınca top ve oyuncu animasyonları gerçekten donar', frozen2.paused && samePoint(frozen1.ball, frozen2.ball) && samePoint(frozen1.sprites['home-8'], frozen2.sprites['home-8']));
  check('Duraklatılmış maçta top deseninin dönüşü de donar', closeTo(frozen1.ballDetail.rotation, frozen2.ballDetail.rotation, .001));
  await update({ paused: false });
  await page.waitForFunction((point) => { const s = window.__pitchFixture.snapshot(); return !s.paused && Math.hypot(s.ball.x - point.x, s.ball.y - point.y) > 3; }, frozen2.ball, { timeout: 5000 });
  const resumed = await snapshot();
  check('Devam edilince donmuş hareket kaldığı yerden sürer', !resumed.paused && !samePoint(frozen2.ball, resumed.ball, 3));

  await update({ reduceMotion: true, runtime: { x: 20, y: 50, z: 0, owner: 'home', ownerId: 'home-6', activeIds: ['home-6'] } });
  const slowStart = await updateAndSnapshot({ reduceMotion: false, stepMs: 640, runtime: { x: 80, y: 50, z: 0, owner: 'home', ownerId: 'home-6', activeIds: ['home-6'] } });
  await page.waitForFunction((x) => window.__pitchFixture.snapshot().ball.x > x + 1, slowStart.ball.x, { timeout: 5000 });
  const slowMid = await snapshot();
  const slowProgress = (slowMid.ball.x - slowStart.ball.x) / (expectedX - slowStart.ball.x);
  const fastStart = await updateAndSnapshot({ stepMs: 90, runtime: { x: 20, y: 50, z: 0, owner: 'home', ownerId: 'home-6', activeIds: ['home-6'] } });
  await page.waitForFunction(() => Math.abs(window.__pitchFixture.snapshot().ball.x - 74.56) <= 3, null, { timeout: 5000 });
  const fast = await snapshot();
  check('1× ve 4× taşıyıcı/top hareketi seçilen hıza uyumlu', slowProgress > 0 && slowProgress <= 1.01
    && slowStart.playerMotions['home-6']?.duration === 550 && fastStart.playerMotions['home-6']?.duration === 77
    && fast.carrierKey === 'home:home-6' && closeTo(fast.ball.x, 74.56, 3),
    `1× ilerleme=${slowProgress.toFixed(2)} süre=${slowStart.playerMotions['home-6']?.duration}ms; 4× süre=${fastStart.playerMotions['home-6']?.duration}ms x=${fast.ball.x.toFixed(1)}`);

  for (const [fromMs, toMs, fromDuration, toDuration] of [[640, 90, 550, 77], [90, 640, 77, 550]]) {
    const changed = await page.evaluate(async ({ fromMs, toMs }) => {
      const fixture = window.__pitchFixture;
      fixture.update({ paused: false, reduceMotion: true, runtime: { x: 20, y: 50, z: 0, owner: 'home', ownerId: 'home-6', activeIds: ['home-6'] } });
      const start = fixture.snapshot();
      fixture.update({ reduceMotion: false, stepMs: fromMs, runtime: { x: 80, y: 50, z: 0, owner: 'home', ownerId: 'home-6', activeIds: ['home-6'] } });
      // Under software rendering a complete 77 ms tween may fit into one
      // delayed frame. Test slow→fast in flight; for fast→slow freeze the
      // queued tween before its first frame instead of assuming a frame rate.
      const before = fromMs === 90 ? fixture.snapshot() : await new Promise((resolve) => {
        const deadline = performance.now() + 3500;
        const sample = () => {
          const s = fixture.snapshot();
          if ((s.playerMotions['home-6'] && s.ball.x > start.ball.x + 1) || performance.now() > deadline) return resolve(s);
          requestAnimationFrame(sample);
        };
        requestAnimationFrame(sample);
      });
      fixture.update({ paused: true, stepMs: toMs });
      const paused = fixture.snapshot();
      await new Promise((resolve) => {
        const deadline = performance.now() + 3500;
        const sample = () => {
          if (fixture.snapshot().paused || performance.now() > deadline) return resolve();
          requestAnimationFrame(sample);
        };
        requestAnimationFrame(sample);
      });
      await new Promise((resolve) => setTimeout(resolve, 110));
      const held = fixture.snapshot();
      fixture.update({ paused: false });
      const done = await new Promise((resolve) => {
        const deadline = performance.now() + 3500;
        const sample = () => {
          const s = fixture.snapshot();
          if ((!s.playerMotions['home-6'] && s.carrierKey === 'home:home-6') || performance.now() > deadline) return resolve(s);
          requestAnimationFrame(sample);
        };
        requestAnimationFrame(sample);
      });
      return { before, paused, held, done };
    }, { fromMs, toMs });
    check(`${fromMs === 640 ? '1× → 4× (hareket ortası)' : '4× → 1× (ilk kare öncesi)'}: taşıyıcı hız değişiminde yeniden başlamaz, top ve duraklama senkrondur`,
      changed.before.playerMotions['home-6'] && changed.held.paused
      && samePoint(changed.before.ball, changed.paused.ball, .01) && samePoint(changed.paused.ball, changed.held.ball, .01)
      && closeTo(changed.paused.playerMotions['home-6']?.timeScale, fromDuration / toDuration, .001)
      && changed.done.carrierKey === 'home:home-6' && closeTo(changed.done.ball.x, changed.done.sprites['home-6'].x, .01),
      `ölçek=${changed.paused.playerMotions['home-6']?.timeScale?.toFixed(2)}, durdu=${changed.held.paused}`);
  }

  // A turnover has no recorded intermediate pass. The same carrier-following
  // rule is symmetric for the away team, and the jump is hidden even at 4×.
  await update({ reduceMotion: true, stepMs: 90, runtime: { x: 20, y: 50, z: 0, owner: 'home', ownerId: 'home-6', activeIds: ['home-6'] } });
  await update({ reduceMotion: false });
  await page.evaluate(() => window.__pitchFixture.startMotionTrace());
  await update({ runtime: { x: 20, y: 82, z: 0, owner: 'away', ownerId: 'away-6', activeIds: ['away-6'] } });
  await page.waitForFunction(() => { const s = window.__pitchFixture.snapshot(); return s.carrierKey === 'away:away-6' && s.ballAlpha === 1; }, null, { timeout: 5000 });
  const awayFrames = await page.evaluate(() => window.__pitchFixture.endMotionTrace());
  const firstAway = awayFrames.findIndex((frame) => frame.carrier === 'away:away-6');
  check('4× top değişiminde deplasman sahibi doğru yönde izlenir; sıçrama görünmez', firstAway >= 0
    && awayFrames[firstAway].alpha === 0 && awayFrames.slice(firstAway).every((frame) => carrying(frame, 'away-6', 'away'))
    && awayFrames.every((frame) => !frame.cinematic && frame.progress === 0), `kare=${awayFrames.length}, ilk taşıyıcı=${firstAway}`);

  // Snapshot, attach the frame observer, and apply the unowned state within
  // one browser task. Otherwise a genuine frame belonging to the previous
  // carrier can arrive between Playwright calls and be misclassified as part
  // of the unowned transition (especially on a loaded CI runner).
  const beforeUnowned = await page.evaluate(() => {
    const fixture = window.__pitchFixture;
    const before = fixture.snapshot();
    fixture.startMotionTrace();
    fixture.update({ runtime: { x: 30, y: 60, z: 0, owner: 'away', ownerId: null, activeIds: [] } });
    return before;
  });
  await page.waitForFunction(() => { const s = window.__pitchFixture.snapshot(); return !s.carrierKey && s.ballAlpha === 1 && s.ballTweenDuration === null; }, null, { timeout: 5000 });
  const unowned = await snapshot();
  const unownedFrames = await page.evaluate(() => window.__pitchFixture.endMotionTrace());
  const firstUnownedMove = unownedFrames.findIndex((frame) => !samePoint(frame.ball, beforeUnowned.ball, .1));
  const unownedChecks = {
    knownSource: beforeUnowned.carrierKey === 'away:away-6',
    noFinalCarrier: !unowned.carrierKey,
    finalX: closeTo(unowned.ball.x, 17.6 + .7 * (320 - 35.2), .1),
    finalY: closeTo(unowned.ball.y, 17.6 + .4 * (440 - 35.2), .1),
    moved: firstUnownedMove >= 0,
    invisibleMove: firstUnownedMove >= 0 && unownedFrames[firstUnownedMove].alpha === 0,
    noIntermediateBall: unownedFrames.every((frame) => samePoint(frame.ball, beforeUnowned.ball, .1) || samePoint(frame.ball, unowned.ball, .1)),
    noCarrierFrames: unownedFrames.every((frame) => !frame.carrier),
  };
  check('Sahibi bilinmeyen top gerçek takımın bölgesinde kalır; geçiş oyuncu veya pas uydurmaz',
    Object.values(unownedChecks).every(Boolean),
    `kare=${unownedFrames.length}, ilk değişim=${firstUnownedMove}, kontroller=${JSON.stringify(unownedChecks)}, önce=${JSON.stringify(beforeUnowned.ball)}, kareler=${JSON.stringify(unownedFrames.map(({ ball, alpha, carrier }) => ({ ball, alpha, carrier })))}`);

  const originalHome = await page.evaluate(() => window.__pitchFixture.getTeam('home'));
  await update({ reduceMotion: true, runtime: { x: 40, y: 50, z: 0, owner: 'home', ownerId: 'home-6', activeIds: ['home-6'] } });
  for (const flag of ['injured', 'sentOff']) {
    const changedTeam = { ...originalHome, players: originalHome.players.map((player) => player.id === 'home-6' ? { ...player, [flag]: true } : player) };
    await update({ home: changedTeam });
    const unavailable = await snapshot();
    // Injured players keep their lineup slot as a faded, medically marked token (never carrier or actor);
    // sent-off players are not drawn at all.
    check(`${flag === 'injured' ? 'Sakat' : 'Oyundan atılmış'} oyuncuya top ve sahip vurgusu bağlanmaz`,
      !unavailable.carrierKey && (flag === 'injured'
        ? !!unavailable.sprites['home-6'] && unavailable.count === 22
        : !unavailable.sprites['home-6'] && unavailable.count === 21));
    await update({ home: originalHome });
  }
  const duplicateTeam = { ...originalHome, players: originalHome.players.map((player, index) => index === 7 ? { ...player, id: 'home-6' } : player) };
  await update({ home: duplicateTeam });
  const duplicate = await snapshot();
  check('Mükerrer oyuncu kimliğinden kesin top sahibi çıkarılmaz', !duplicate.carrierKey && !duplicate.sprites['home-6'].focus.startsWith('owner'));
  await update({ home: originalHome, runtime: { x: 40, y: 50, z: 0, owner: 'home', ownerId: 'away-6', activeIds: [] } });
  const wrongSide = await snapshot();
  check('Diğer takımın oyuncusu yanlış tarafın sahibi olarak çizilmez', !wrongSide.carrierKey && !wrongSide.sprites['away-6'].focus.startsWith('owner'));
  await page.evaluate(() => window.__pitchFixture.replaceRuntime({ x: 30, y: 40, z: 0, owner: 'home' }));
  const missingOwner = await snapshot();
  await page.evaluate(() => window.__pitchFixture.replaceRuntime(undefined));
  const missingRuntime = await snapshot();
  check('Eksik sahip ve eksik anlık motor verisi eski oyuncu sahipliğini korumaz', !missingOwner.carrierKey && !missingRuntime.carrierKey);
  await update({ runtime: { x: 40, y: 50, z: 0, owner: 'home', ownerId: 'home-6', activeIds: ['home-6'] } });
  await page.evaluate(() => window.__pitchFixture.update({ home: undefined }));
  const missingTeam = await snapshot();
  check('Eksik kadroda önceki oyuncular veya eski taşıyıcı ekranda bırakılmaz', missingTeam.count === 0 && !missingTeam.carrierKey);
  await update({ home: originalHome, runtime: { x: 40, y: 50, z: 0, owner: 'home', ownerId: 'home-5', activeIds: ['home-5'] } });

  await update({ paused: true }); await page.waitForTimeout(70);
  await page.evaluate(() => {
    const fixture = window.__pitchFixture;
    // Keep the actual slot but replace its player, just like a substitution.
    const current = fixture.snapshot();
    const groups = ['GK','FB','CB','CB','FB','DM','CM','CM','WG','WG','ST'];
    const players = groups.map((group, i) => ({ id: i === 5 ? 'home-sub' : `home-${i}`, name: `P ${i}`, kitNumber: i + 1, group, fitness: 85, rating: 6.5, yellow: 0, red: 0 }));
    fixture.update({ home: { side: 'home', formation: '4-1-4-1', color1: '#d33128', color2: '#fff0d4', width: 50, defLine: 'normal', players } });
  });
  const sub = await snapshot();
  check('Değişiklikte yeni oyuncu (0,0) yerine kendi yuvasında belirir', sub.count === 22 && !sub.sprites['home-5'] && sub.sprites['home-sub'] && samePoint(sub.sprites['home-sub'], sub.sprites['home-sub'].target) && sub.sprites['home-sub'].x > 20 && sub.sprites['home-sub'].y > 20);
  check('Değişen oyuncu sahadan çıkınca eski sahiplik veya yeni oyuncuya uydurma sahiplik kalmaz', !sub.carrierKey);
  await update({ runtime: { x: 40, y: 50, z: 0, owner: 'home', ownerId: 'home-sub', activeIds: ['home-sub'] } });
  const subOwner = await snapshot();
  check('Yeni oyuncu ancak motor onu bildirince top sahibi olur', subOwner.carrierKey === 'home:home-sub'
    && closeTo(subOwner.ball.x, subOwner.sprites['home-sub'].x, .01));

  // Use the slower cadence for the explicit high-ball route so software
  // rendering has time to expose intermediate height frames.
  await update({ paused: false, reduceMotion: false, stepMs: 640 });
  await page.waitForFunction(() => !window.__pitchFixture.snapshot().paused, null, { timeout: 5000 });
  const routeCase = await page.evaluate(async () => {
    const fixture = window.__pitchFixture;
    const previous = fixture.snapshot();
    fixture.startMotionTrace();
    fixture.event({ kind: 'goal', side: 'away', path: ['L-D', 'C-M', 'C-A'], actors: ['away-10'], highBall: true, sequence: 910 });
    const start = fixture.snapshot();
    await new Promise((resolve) => {
      const deadline = performance.now() + 3500;
      const sample = () => {
        if (fixture.resolvedSequences().includes(910) || performance.now() > deadline) return resolve();
        requestAnimationFrame(sample);
      };
      requestAnimationFrame(sample);
    });
    return { previous, start, end: fixture.snapshot(), frames: fixture.endMotionTrace(), resolved: fixture.resolvedSequences() };
  });
  const routeJump = routeCase.frames.findIndex((frame) => !samePoint(frame.ball, routeCase.previous.ball, .1));
  const beforeArrival = routeCase.frames.filter((frame) => frame.cinematic && frame.progress < 1);
  check('Kayıtlı rotaya ilgisiz başlangıç yalnız sıfır opaklıkta taşınır; sonra kayıtlı iz başlar',
    routeCase.start.cinematic && routeCase.start.routeRebasing && !routeCase.start.carrierKey
    && routeJump >= 0 && routeCase.frames[routeJump].alpha === 0 && routeCase.frames[routeJump].progress === 0
    && routeCase.frames.some((frame) => frame.progress > 0 && frame.progress < 1), `ilk yer değiştirme=${routeJump}, kare=${routeCase.frames.length}`);
  check('Önceki olay rotasında daha sonraki motor sahibi sahip olarak vurgulanmaz', !routeCase.start.sprites['home-sub'].focus.startsWith('owner'));
  check('Gol bandı, ağ ve yayın çözümü kayıtlı yolun sonundan önce gelmez', beforeArrival.length > 0
    && beforeArrival.every((frame) => !frame.goalBadge && !frame.goalNet && !frame.resolved.includes(910))
    && routeCase.resolved.includes(910) && routeCase.end.trailProgress === 1 && routeCase.end.goalNets.some((net) => net.side === 'away'));
  check('Testte verilen yüksek top işareti yalnız rota bölümlerinde havalanır', routeCase.frames.some((frame) => frame.progress > 0 && frame.progress < 1 && frame.lift > 1)
    && routeCase.frames.filter((frame) => frame.rebasing).every((frame) => frame.lift === 0),
    JSON.stringify(routeCase.frames.map((frame) => ({ progress: +frame.progress.toFixed(2), lift: +frame.lift.toFixed(1), rebasing: frame.rebasing }))));

  await update({ paused: false, reduceMotion: false, stepMs: 260, runtime: { x: 20, y: 82, z: 0, owner: 'home', ownerId: 'home-10', activeIds: ['home-10'] } });
  await page.waitForTimeout(70);
  await fire({ kind: 'goal', side: 'home', path: ['L-D', 'L-M', 'C-M', 'C-A'], actors: ['home-10'] });
  const earlyGoal = await snapshot();
  check('Kale ağı top ulaşmadan tepki vermez', earlyGoal.goalNets.length === 0);
  await page.waitForTimeout(65);
  await update({ runtime: { x: 80, y: 50, z: 0, owner: 'home', ownerId: 'home-6', activeIds: ['home-6'] } });
  await fire({ kind: 'info', side: 'home', path: [], actors: [] });
  const inFlight = await snapshot();
  check('Metin olayı devam eden top yolunu kesmez; replik motor verisini değiştirmez', inFlight.cinematic && JSON.stringify(inFlight.runtime.activeIds) === '["home-6"]');
  await page.waitForFunction(() => window.__pitchFixture.snapshot().goalNets.some((net) => net.side === 'home'));
  const homeGoal = await snapshot();
  check('Top kaleye ulaşınca doğru ev sahibi kale ağında tepki oluşur', homeGoal.goalNets.some((net) => net.side === 'home' && net.y < homeGoal.height / 2));
  await page.waitForTimeout(900); const caughtUp = await snapshot();
  check('Olay bitince top arada güncellenen en son gerçek sahibine döner', !caughtUp.cinematic && caughtUp.carrierKey === 'home:home-6'
    && closeTo(caughtUp.ball.x, caughtUp.sprites['home-6'].x, .1) && caughtUp.ball.y < caughtUp.sprites['home-6'].y
    && closeTo(caughtUp.ball.x, expectedX, 2), JSON.stringify(caughtUp.ball));
  await fire({ kind: 'goal', side: 'away', path: ['L-D', 'C-M', 'C-A'], actors: ['away-10'] });
  await page.waitForFunction(() => window.__pitchFixture.snapshot().goalNets.some((net) => net.side === 'away'));
  const awayGoal = await snapshot();
  check('Deplasman golünde ağ efekti diğer kalede görünür', awayGoal.goalNets.some((net) => net.side === 'away' && net.y > awayGoal.height / 2));
  await fire({ kind: 'chance', side: 'home', path: ['L-M', 'C-M'] });
  await page.waitForTimeout(70); const nextTrail = await snapshot();
  check('Sonraki pozisyonda pas izi yeniden görünür', nextTrail.trailAlpha > 0.5, `opacity=${nextTrail.trailAlpha.toFixed(2)}`);

  // Read actual scene frames, not just the presence of CSS or a DOM attribute.
  // A backpass is a recorded two-zone route with two distinct participants.
  for (const [speed, ms, expectedSegment] of [['1×', 640, 288], ['2×', 260, 169], ['4×', 90, 150]]) {
    await update({ stepMs: ms, paused: false, reduceMotion: false, completed: false });
    const observed = await page.evaluate(async () => {
      const fixture = window.__pitchFixture;
      fixture.startRouteTrace();
      fixture.event({ kind: 'info', signal: 'backpass', side: 'home', path: ['C-M', 'C-D'], actors: ['home-6', 'home-sub'] });
      const start = fixture.snapshot();
      const end = await new Promise((resolve) => {
        const deadline = performance.now() + 3500;
        const sample = () => {
          const state = fixture.snapshot();
          if ((state.trailProgress === 1 && state.cues.some((cue) => cue.kind === 'arrival-backpass')) || performance.now() > deadline) return resolve(state);
          requestAnimationFrame(sample);
        };
        requestAnimationFrame(sample);
      });
      const trace = fixture.endRouteTrace();
      const frames = trace.filter((frame) => frame.progress > 0 && frame.progress < 1);
      return { start, end, frames, trace };
    });
    const arrival = observed.end.cues.find((cue) => cue.kind === 'arrival-backpass');
    const expectedEnd = { x: 160, y: 17.6 + .84 * (440 - 35.2) };
    check(`${speed}: geri pasın gerçek izi topla ilerler ve kayıtlı bölgede tamamlanır`,
      observed.start.cues.some((cue) => cue.kind === 'badge' && cue.badge === 'backpass')
      && closeTo(observed.start.routeSegmentMs, expectedSegment, .01) && observed.frames.length > 0
      && observed.end.trailProgress === 1 && arrival && samePoint(arrival.origin, expectedEnd, 1),
      `bölüm=${observed.start.routeSegmentMs}ms, ara kare=${observed.frames.length}${observed.frames.length ? '' : `, çizimler=${JSON.stringify(observed.trace)}`}`);
  }

  // Changing speed mid-route must preserve the current point and rescale the
  // remaining animation instead of letting the broadcast outrun a slow tween.
  for (const [fromMs, toMs, fromSegment, toSegment] of [[640, 90, 288, 150], [90, 640, 150, 288]]) {
    const changed = await page.evaluate(async ({ fromMs, toMs }) => {
      const fixture = window.__pitchFixture;
      fixture.update({ paused: false, reduceMotion: false, stepMs: fromMs });
      // Observe the actual Phaser update, rather than an independently queued
      // RAF callback which can miss a short route under software rendering.
      const routeFrame = fixture.waitForRouteFrame();
      fixture.event({ kind: 'info', signal: 'backpass', side: 'home', path: ['C-M', 'C-D'], actors: ['home-6', 'home-sub'] });
      const observed = await routeFrame;
      const before = observed.snapshot;
      // Pause and change speed in one boundary so the position is comparable.
      fixture.update({ paused: true, stepMs: toMs });
      const paused = fixture.snapshot();
      await new Promise((resolve) => {
        const deadline = performance.now() + 3500;
        const sample = () => {
          if (fixture.snapshot().paused || performance.now() > deadline) return resolve();
          requestAnimationFrame(sample);
        };
        requestAnimationFrame(sample);
      });
      await new Promise((resolve) => setTimeout(resolve, 110));
      const held = fixture.snapshot();
      fixture.update({ paused: false });
      const completed = await new Promise((resolve) => {
        const deadline = performance.now() + 3500;
        const sample = () => {
          const value = fixture.snapshot();
          if (value.trailProgress === 1 || performance.now() > deadline) return resolve(value);
          requestAnimationFrame(sample);
        };
        requestAnimationFrame(sample);
      });
      return { before, paused, held, completed, frames: observed.frames };
    }, { fromMs, toMs });
    check(`${fromMs === 640 ? '1× → 4×' : '4× → 1×'}: hız değişimi pası yeniden başlatmadan kalan hareketi ayarlar`,
      changed.before.cinematic && changed.before.trailProgress > 0 && changed.before.trailProgress < 1
      && changed.held.paused && closeTo(changed.paused.trailProgress, changed.before.trailProgress, .001)
      && samePoint(changed.paused.ball, changed.before.ball, .01) && samePoint(changed.held.ball, changed.paused.ball, .01)
      && closeTo(changed.paused.routeSegmentMs, toSegment, .01) && closeTo(changed.paused.ballTweenTimeScale, fromSegment / toSegment, .001)
      && changed.completed.trailProgress === 1 && changed.completed.cues.some((cue) => cue.kind === 'arrival-backpass'),
      `ilerleme=${changed.before.trailProgress.toFixed(2)}, süre=${fromSegment}→${changed.paused.routeSegmentMs}ms, ölçek=${changed.paused.ballTweenTimeScale?.toFixed(2)}, durdu=${changed.held.paused}, kareler=${changed.frames.map((value) => value.toFixed(2)).join(',')}`);
  }

  // A route completed immediately in reduced motion has no in-flight frame.
  // The observer must report that honestly instead of manufacturing one.
  const instantRoute = await page.evaluate(async () => {
    const fixture = window.__pitchFixture;
    fixture.update({ paused: false, reduceMotion: true, stepMs: 90 });
    const frame = fixture.waitForRouteFrame();
    fixture.event({ kind: 'info', signal: 'backpass', side: 'home', path: ['C-M', 'C-D'], actors: ['home-6', 'home-sub'] });
    const result = await frame;
    fixture.update({ reduceMotion: false });
    return result;
  });
  check('Kare gözlemcisi anlık azaltılmış harekette sahte ara kare üretmez',
    !instantRoute.snapshot.cinematic && instantRoute.snapshot.trailProgress === 1
    && instantRoute.frames.length > 0 && instantRoute.frames.every((progress) => progress === 1),
    `kareler=${instantRoute.frames.map((value) => value.toFixed(2)).join(',')}`);

  for (const [fromMs, toMs, fromFade, toFade, sequence] of [[640, 90, 90, 20, 920], [90, 640, 20, 90, 921]]) {
    const rebased = await page.evaluate(async ({ fromMs, toMs, sequence }) => {
      const fixture = window.__pitchFixture;
      fixture.update({ paused: false, reduceMotion: true, runtime: { x: 80, y: 50, z: 0, owner: 'home', ownerId: 'home-6', activeIds: ['home-6'] } });
      fixture.update({ reduceMotion: false, stepMs: fromMs });
      fixture.event({ kind: 'goal', side: 'home', path: ['L-D', 'L-M', 'C-A'], actors: ['home-10'], sequence });
      const before = fixture.snapshot();
      fixture.update({ paused: true, stepMs: toMs });
      const paused = fixture.snapshot();
      await new Promise((resolve) => {
        const deadline = performance.now() + 3500;
        const sample = () => {
          if (fixture.snapshot().paused || performance.now() > deadline) return resolve();
          requestAnimationFrame(sample);
        };
        requestAnimationFrame(sample);
      });
      await new Promise((resolve) => setTimeout(resolve, 110));
      const held = fixture.snapshot();
      const heldResolved = fixture.resolvedSequences().includes(sequence);
      fixture.update({ paused: false });
      await new Promise((resolve) => {
        const deadline = performance.now() + 3500;
        const sample = () => {
          if (fixture.resolvedSequences().includes(sequence) || performance.now() > deadline) return resolve();
          requestAnimationFrame(sample);
        };
        requestAnimationFrame(sample);
      });
      return { before, paused, held, heldResolved, done: fixture.snapshot(), resolved: fixture.resolvedSequences().includes(sequence) };
    }, { fromMs, toMs, sequence });
    check(`${fromMs === 640 ? '1× → 4×' : '4× → 1×'}: rota başlangıcı hız ve duraklatmaya uyar, golü erkenden çözmez`,
      rebased.before.routeRebasing && rebased.held.paused && rebased.held.routeRebasing && !rebased.heldResolved
      && samePoint(rebased.before.ball, rebased.paused.ball, .01) && samePoint(rebased.paused.ball, rebased.held.ball, .01)
      && closeTo(rebased.paused.ballTweenTimeScale, fromFade / toFade, .001) && rebased.resolved && rebased.done.trailProgress === 1,
      `ölçek=${rebased.paused.ballTweenTimeScale?.toFixed(2)}, durdu=${rebased.held.paused}`);
  }

  await update({ reduceMotion: true }); await update({ reduceMotion: false, stepMs: 640 });
  await fire({ kind: 'info', signal: 'press', side: 'away', path: ['L-M'], actors: ['away-6'] });
  await page.waitForFunction(() => window.__pitchFixture.snapshot().cues.some((cue) => cue.kind === 'arrival-press'), null, { timeout: 5000 });
  const press = await snapshot();
  const pressArrival = press.cues.find((cue) => cue.kind === 'arrival-press');
  check('Pres işareti yalnız kayıtlı tek bölgede, geri pastan farklı biçimde oluşur',
    press.cues.some((cue) => cue.badge === 'press') && pressArrival && closeTo(pressArrival.origin.x, 245.44, 1) && closeTo(pressArrival.origin.y, 220, 1));
  await fire({ kind: 'info', side: 'home', path: [] });
  const afterPress = await snapshot();
  check('Sonraki olay başlayınca önceki presin bölge ve etiket işaretleri taşınmaz',
    !afterPress.cues.some((cue) => cue.kind === 'arrival-press' || cue.badge === 'press'));

  // A goal is not announced before its route reaches the recorded endpoint.
  // Pause in flight: the trail and ball freeze and no goal badge leaks early.
  await update({ reduceMotion: true }); await update({ reduceMotion: false, stepMs: 640 });
  await fire({ kind: 'goal', side: 'home', path: ['L-D', 'L-M', 'C-M', 'C-A'], actors: ['home-10'] });
  const goalStart = await snapshot();
  check('Gol işareti ve ağ top kayıtlı son bölgeye varmadan oluşmaz', !goalStart.cues.some((cue) => cue.kind === 'arrival-goal' || cue.badge === 'goal') && goalStart.goalNets.length === 0);
  await page.waitForFunction(() => { const s = window.__pitchFixture.snapshot(); return s.trailProgress > .05 && s.trailProgress < .85; }, null, { timeout: 5000 });
  await update({ paused: true }); await page.waitForTimeout(80); const cuePaused = await snapshot();
  await page.waitForTimeout(260); const cueStill = await snapshot();
  check('Duraklatma gol izini ve topu dondurur, gol bandını erkenden göstermez', cueStill.paused && cueStill.trailProgress === cuePaused.trailProgress
    && samePoint(cueStill.ball, cuePaused.ball) && !cuePaused.cues.some((cue) => cue.badge === 'goal')
    && !cueStill.cues.some((cue) => cue.badge === 'goal') && cueStill.goalNets.length === 0,
    JSON.stringify({ trail: [cuePaused.trailProgress, cueStill.trailProgress], ball: [cuePaused.ball, cueStill.ball] }));
  await update({ paused: false });
  await page.waitForFunction(() => { const s = window.__pitchFixture.snapshot(); return s.trailProgress === 1 && s.cues.some((cue) => cue.kind === 'arrival-goal'); }, null, { timeout: 5000 });
  const cueResumed = await snapshot();
  check('Devamda gol izi kaldığı yerden tamamlanır, gol bandı ve ağ gerçek son bölgede görünür', cueResumed.trailProgress > cuePaused.trailProgress
    && cueResumed.goalNets.some((net) => net.side === 'home') && cueResumed.cues.some((cue) => cue.badge === 'goal'));

  // A non-goal badge is visible during its route and must still freeze along
  // with the ball; keep this coverage instead of relying on the hidden goal.
  await fire({ kind: 'save', side: 'home', path: ['L-D', 'L-M', 'C-M', 'C-A'], actors: ['home-10'] });
  await page.waitForFunction(() => { const s = window.__pitchFixture.snapshot(); return s.trailProgress > .05 && s.trailProgress < .85 && s.cues.some((cue) => cue.badge === 'save'); }, null, { timeout: 5000 });
  await update({ paused: true }); await page.waitForTimeout(80); const savePaused = await snapshot();
  await page.waitForTimeout(260); const saveStill = await snapshot();
  const pausedBadge = savePaused.cues.find((cue) => cue.badge === 'save'), stillBadge = saveStill.cues.find((cue) => cue.badge === 'save');
  check('Gol dışı olay bandı, iz ve top duraklatılınca aynı karede kalır', saveStill.paused && saveStill.trailProgress === savePaused.trailProgress
    && samePoint(saveStill.ball, savePaused.ball) && pausedBadge && stillBadge && closeTo(pausedBadge.alpha, stillBadge.alpha, .001) && closeTo(pausedBadge.y, stillBadge.y, .001));
  await update({ paused: false });
  await page.waitForFunction(() => window.__pitchFixture.snapshot().trailProgress === 1, null, { timeout: 5000 });

  await update({ reduceMotion: true });
  await fire({ kind: 'info', signal: 'press', side: 'home', path: ['C-M'], actors: ['home-6'] });
  const static1 = await snapshot(); await page.waitForTimeout(100); const static2 = await snapshot();
  check('Az hareket seçeneğinde olay bandı ve bölge vurgusu statiktir', static1.cues.some((cue) => cue.badge === 'press')
    && static1.cues.some((cue) => cue.kind === 'arrival-press') && static1.trailProgress === 1
    && samePoint(static1.ball, static2.ball) && JSON.stringify(static1.cues) === JSON.stringify(static2.cues) && closeTo(static2.cameraZoom, 1, .001));
  await update({ reduceMotion: false, stepMs: 90 });
  const crowded = await page.evaluate(() => {
    const fixture = window.__pitchFixture;
    for (let i = 0; i < 60; i++) fixture.event({ kind: 'info', signal: 'press', side: 'home', path: ['C-M'], actors: ['home-6'] });
    return fixture.snapshot();
  });
  check('Çok sık olay akışında geçici saha nesneleri sınırlıdır', crowded.cueCount <= 16 && crowded.cueCount > 0, `nesne=${crowded.cueCount}`);
  await update({ reduceMotion: true }); await update({ reduceMotion: false });
  await fire({ kind: 'info', signal: 'backpass', side: 'home', path: ['C-M', 'UNKNOWN'], actors: ['home-6', 'home-sub'] });
  const unknown = await snapshot();
  check('Bilinmeyen bölgeden özel pas bandı veya kısmi rota üretilmez', unknown.cueCount === 0 && unknown.trailProgress === 0);
  // Recreate the real wrapper for its malformed-event and paused-resize tests;
  // await Phaser's onReady marker rather than merely the first canvas node.
  await page.evaluate(() => window.__pitchFixture.mountReact());
  await page.locator('#react-pitch canvas[role="img"]').waitFor({ timeout: 15000 });
  check('React sahası yeniden açıldığında yalnız bir erişilebilir kanvas oluşur',
    await page.locator('#react-pitch canvas').count() === 1 && await page.locator('#controlled-pitch canvas').count() === 1);
  const errorCount = errors.length;
  await fire({ kind: 'info', signal: 'backpass', side: 'home', path: 'C-M', actors: 'home-6' });
  await fire({ kind: 'info', signal: 'press', side: 'home', path: [null, 'C-M'], actors: ['home-6'] });
  await page.evaluate(() => window.__pitchFixture.reactEvent({ kind: 'info', side: 'home', path: 'C-M', actors: 'home-6', sequence: 900 }));
  await page.waitForTimeout(80);
  const malformed = await snapshot();
  check('Hatalı rota/aktör biçimi Phaser ve React sarmalayıcısında hata veya kısmi rota oluşturmaz',
    errors.length === errorCount && malformed.cueCount === 0 && malformed.trailProgress === 0
    && await page.locator('#react-pitch canvas').count() === 1);

  await update({ stepMs: 640 });
  const cancelled = await page.evaluate(() => {
    const fixture = window.__pitchFixture;
    fixture.event({ kind: 'goal', side: 'home', path: ['L-D', 'L-M', 'C-A'], actors: ['home-10'], sequence: 930 });
    const before = fixture.snapshot();
    fixture.update({ reduceMotion: true });
    return { before, after: fixture.snapshot(), resolved: fixture.resolvedSequences().includes(930) };
  });
  check('Az hareket rota başlangıcını iptal eder, topu geri getirir ve bekleyen golü kilitlemez',
    cancelled.before.routeRebasing && cancelled.resolved && !cancelled.after.cinematic && cancelled.after.ballAlpha === 1
    && cancelled.after.cueCount === 0 && cancelled.after.carrierKey === 'home:home-6');
  await update({ reduceMotion: false, stepMs: 90 });
  const beforeResize = await page.evaluate(() => {
    const fixture = window.__pitchFixture;
    fixture.event({ kind: 'goal', side: 'home', path: ['L-D', 'L-M', 'C-M', 'C-A'], actors: ['home-10'], sequence: 931 });
    const before = fixture.snapshot();
    fixture.resize(300, 420);
    return before;
  });
  await page.waitForTimeout(90); const resizedDuringCue = await snapshot();
  const resizeResolved = await page.evaluate(() => window.__pitchFixture.resolvedSequences().includes(931));
  check('Boyut değişimi eski koordinatlı efekti temizleyip topu güncel sahaya yerleştirir', beforeResize.routeRebasing && resizeResolved
    && resizedDuringCue.width === 300 && resizedDuringCue.height === 420 && resizedDuringCue.ballAlpha === 1
    && resizedDuringCue.cueCount === 0 && !resizedDuringCue.cinematic && resizedDuringCue.trailProgress === 0 && closeTo(resizedDuringCue.cameraZoom, 1, .001));
  await update({ completed: true, paused: true });
  // Phaser queues scene.pause(): wait for the actual paused scene, not an
  // assumed frame deadline on a loaded browser/CI machine.
  await page.waitForFunction(() => window.__pitchFixture.snapshot().paused, null, { timeout: 5000 });
  await fire({ kind: 'goal', side: 'home', path: ['L-D', 'C-A'], actors: ['home-10'] });
  await page.waitForTimeout(80); const completedCue = await snapshot();
  check('Tamamlanmış maça yeni saha animasyonu eklenmez', completedCue.cueCount === 0 && !completedCue.cinematic && completedCue.paused,
    JSON.stringify({ paused: completedCue.paused, cues: completedCue.cueCount, cinematic: completedCue.cinematic }));
  await update({ completed: false, paused: false, reduceMotion: false, stepMs: 260 });
  await page.evaluate(() => window.__pitchFixture.resize(320, 440));
  await page.waitForTimeout(80);

  await fire({ kind: 'goal', side: 'home', path: ['L-D', 'L-M', 'C-M', 'C-A'], actors: ['home-10'] });
  await page.waitForTimeout(70);
  await update({ reduceMotion: true });
  await page.waitForTimeout(80); const reduced1 = await snapshot();
  await page.waitForTimeout(240); const reduced2 = await snapshot();
  check('Azaltılmış hareket açılınca aktif kamera, efekt ve top hareketi durur', reduced1.reduced && !reduced1.cinematic && reduced1.cueCount === 0 && closeTo(reduced1.cameraZoom, 1, 0.001) && samePoint(reduced1.ball, reduced2.ball) && samePoint(reduced1.sprites['home-6'], reduced2.sprites['home-6']));
  check('Azaltılmış harekette top deseni sabit, kale efekti temizdir', reduced1.goalNets.length === 0 && closeTo(reduced1.ballDetail.rotation, reduced2.ballDetail.rotation, .001) && closeTo(reduced1.ballDetail.y, reduced1.ballY, .01));
  await update({ paused: true, completed: true }); await page.waitForTimeout(70);
  const ended1 = await snapshot(); await page.waitForTimeout(200); const ended2 = await snapshot();
  check('Son düdük sonrası saha sabit kalır ve incelenebilir', ended2.paused && samePoint(ended1.ball, ended2.ball) && ended2.count === 22);
  await page.evaluate(() => window.__pitchFixture.resize(280, 380));
  await page.waitForTimeout(100); const resized = await snapshot();
  check('Saha yeniden boyutlanınca top ve oyuncular yeni koordinatlara oturur', resized.width === 280 && resized.height === 380 && resized.ball.x > 15 && resized.ball.x < 270 && Object.values(resized.sprites).every((p) => p.x > 10 && p.y > 10), `${resized.width}×${resized.height}`);
  await page.evaluate(() => window.__pitchFixture.resizeReact(260, 360));
  await page.waitForFunction(() => { const canvas = document.querySelector('#react-pitch canvas'); return canvas?.width === 260 && canvas?.height === 360; }, null, { timeout: 1000 });
  check('Duraklatılmış React sahası pencere boyutuna hemen uyum sağlar', await page.locator('#react-pitch canvas').evaluate((canvas) => canvas.width === 260 && canvas.height === 360));
  check('Tarayıcıda yakalanmamış saha hatası yok', errors.length === 0, errors.join(' | '));
} catch (error) {
  failed++; console.error('❌ Phaser tarayıcı testi:', error);
} finally {
  if (browser) await browser.close();
  if (server) await server.close();
}
console.log(`\nPITCH-MOTION-BROWSER: ${total - failed}/${total}`);
if (failed) process.exitCode = 1;
