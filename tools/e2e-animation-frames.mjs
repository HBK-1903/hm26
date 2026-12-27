// Frame-by-frame motion check for the live-moment ball flights (Real Chromium, development fixture).
// Animations are paused and seeked with the Web Animations API, so every sample is deterministic.
// Measures: continuity (no teleporting frame), anticipation hold before the corner kick, and settle time.
// Set HM26_SCREENSHOTS to save a filmstrip of frames for review.
import { chromium } from 'playwright';
import { createServer as createNetServer } from 'node:net';
import { createServer as createViteServer } from 'vite';
import { mkdirSync } from 'node:fs';

async function freePort() {
  const probe = createNetServer();
  await new Promise((resolve, reject) => { probe.once('error', reject); probe.listen(0, '127.0.0.1', resolve); });
  const port = probe.address().port;
  await new Promise((resolve) => probe.close(resolve));
  return port;
}

let server, browser, passed = 0, failed = 0;
const check = (name, ok, detail = '') => { ok ? passed++ : failed++; console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ` | ${detail}` : ''}`); };
const out = process.env.HM26_SCREENSHOTS;
if (out) mkdirSync(out, { recursive: true });
const STEP = 20;
const END = 1500;

try {
  const port = await freePort();
  server = await createViteServer({ server: { host: '127.0.0.1', port, strictPort: true }, logLevel: 'silent' });
  await server.listen();
  const executablePath = process.env.HM26_CHROMIUM;
  browser = await chromium.launch(executablePath ? { executablePath, args: ['--no-sandbox', '--single-process', '--no-zygote', '--disable-gpu', '--disable-dev-shm-usage'] } : {});

  // Sample one scene: pause every animation, seek to t, read the ball centre.
  // One page for the whole run: the single-process Chromium used in CI crashes when a second context opens.
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, locale: 'tr' });
  const page = await context.newPage();
  async function sample(query, label) {
    await page.goto(`http://127.0.0.1:${port}/tools/live-moments-art-fixture.html?${query}`, { waitUntil: 'networkidle' });
    await page.waitForSelector('.live-moment__ball', { timeout: 15000 });
    const result = await page.evaluate(async ({ step, end }) => {
      const ball = document.querySelector('.live-moment__ball');
      const name = getComputedStyle(ball).animationName;
      const anims = document.getAnimations();
      anims.forEach((a) => a.pause());
      // Position = translation part of the computed transform. A bounding box would drift while the ball spins (the contact shadow turns with it).
      const centre = () => { const t = getComputedStyle(ball).transform; const m = new DOMMatrix(t === 'none' ? undefined : t); return [m.e, m.f]; };
      const points = [];
      for (let t = 0; t <= end; t += step) {
        anims.forEach((a) => { a.currentTime = t; });
        const [x, y] = centre();
        points.push({ t, x, y });
      }
      const finalPoint = points[points.length - 1];
      let settleAt = end;
      for (let i = points.length - 1; i >= 0; i--) {
        const d = Math.hypot(points[i].x - finalPoint.x, points[i].y - finalPoint.y);
        if (d > 0.5) { settleAt = points[Math.min(i + 1, points.length - 1)].t; break; }
        settleAt = points[i].t;
      }
      // Holds: longest run of frames that do not move (more than 0.5 px between samples).
      let hold = 0, bestHold = 0, bestStart = 0, runStart = 0;
      for (let i = 1; i < points.length; i++) {
        const d = Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
        if (d <= 0.5) { if (hold === 0) runStart = points[i - 1].t; hold += step; if (hold > bestHold) { bestHold = hold; bestStart = runStart; } }
        else hold = 0;
      }
      let maxStep = 0;
      for (let i = 1; i < points.length; i++) maxStep = Math.max(maxStep, Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y));
      const travel = Math.hypot(points[0].x - finalPoint.x, points[0].y - finalPoint.y);
      return { name, maxStep, travel, settleAt, bestHold, bestStart, errors: [] };
    }, { step: STEP, end: END });
    if (out) {
      for (const t of [0, 120, 240, 360, 480, 600, 800]) {
        await page.evaluate((time) => { document.getAnimations().forEach((a) => { a.pause(); a.currentTime = time; }); }, t);
        await page.locator('.live-moment').first().screenshot({ path: `${out}/${label}-${String(t).padStart(4, '0')}.png` });
      }
    }
    return result;
  }

  const goal = await sample('moment=goal', 'goal');
  check('goal ball has its flight keyframe', goal.name === 'moment-ball-goal', goal.name);
  check('goal ball flight is continuous (no teleporting frame)', goal.maxStep < 0.45 * goal.travel + 2,
    `maxStep=${goal.maxStep.toFixed(1)}px travel=${goal.travel.toFixed(1)}px`);
  check('goal ball settles within the animation window (<= 900 ms)', goal.settleAt <= 900, `settle=${goal.settleAt}ms`);

  const save = await sample('moment=save', 'save');
  check('save ball has its deflection keyframe', save.name === 'moment-ball-save', save.name);
  check('save ball flight is continuous', save.maxStep < 0.45 * save.travel + 2,
    `maxStep=${save.maxStep.toFixed(1)}px travel=${save.travel.toFixed(1)}px`);

  const corner = await sample('moment=corner&shot=goal', 'corner');
  check('corner ball has its kick keyframe', corner.name === 'moment-ball-corner', corner.name);
  // 200 ms lead-in (animation delay) + 360 ms anticipation (30% of 1.2 s): the ball waits, then the kick starts.
  check('corner kick waits 450–650 ms (lead-in + anticipation) before it moves', corner.bestHold >= 450 && corner.bestHold <= 650,
    `hold=${corner.bestHold}ms from ${corner.bestStart}ms`);
  check('corner ball flight is continuous', corner.maxStep < 0.45 * corner.travel + 2,
    `maxStep=${corner.maxStep.toFixed(1)}px travel=${corner.travel.toFixed(1)}px`);
  check('corner ball settles by 1300 ms (kick ends at 88% of 1.2 s plus the 200 ms lead-in)', corner.settleAt <= 1300, `settle=${corner.settleAt}ms`);
  // Penalty: the ball waits on the spot while the taker runs up, then leaves at the foot contact (0.73 s).
  for (const [query, label, name] of [['moment=penalty&shot=goal', 'penalty-goal', 'moment-ball-penalty-goal'],
    ['moment=penalty&shot=save', 'penalty-save', 'moment-ball-penalty-save'], ['moment=penalty&shot=miss', 'penalty-miss', 'moment-ball-penalty-miss']]) {
    const shot = await sample(query, label);
    check(`${label} ball has its flight keyframe`, shot.name === name, shot.name);
    check(`${label} ball waits on the spot until the foot contact (650–800 ms)`, shot.bestHold >= 650 && shot.bestHold <= 800,
      `hold=${shot.bestHold}ms from ${shot.bestStart}ms`);
    check(`${label} ball flight is continuous`, shot.maxStep < 0.45 * shot.travel + 2,
      `maxStep=${shot.maxStep.toFixed(1)}px travel=${shot.travel.toFixed(1)}px`);
    // The save settles later: the ball leaves the glove after the keeper's touch (0.76 s), then drops and rolls.
    const settleLimit = label === 'penalty-save' ? 1400 : 1300;
    check(`${label} ball settles by ${settleLimit} ms`, shot.settleAt <= settleLimit, `settle=${shot.settleAt}ms`);
  }

  // Comparison: how far the goal shot has travelled at the middle of its flight window. A linear flight is exactly 0.5
  // (theory); the chosen ease-out front-loads the shot, so it leaves the foot fast and arrives softly.
  await page.goto(`http://127.0.0.1:${port}/tools/live-moments-art-fixture.html?moment=goal`, { waitUntil: 'networkidle' });
  await page.waitForSelector('.live-moment__ball', { timeout: 15000 });
  const share = await page.evaluate(() => {
    const ball = document.querySelector('.live-moment__ball');
    const anims = document.getAnimations().filter((a) => a.animationName === 'moment-ball-goal');
    anims.forEach((a) => a.pause());
    const at = (t) => { anims.forEach((a) => { a.currentTime = t; }); const tf = getComputedStyle(ball).transform; const m = new DOMMatrix(tf === 'none' ? undefined : tf); return [m.e, m.f]; };
    // Flight window: 150 ms delay to the net contact at 570 ms (60% of 700 ms). Middle at 360 ms.
    const [x0, y0] = at(150), [xf, yf] = at(570), [xm, ym] = at(360);
    return +(Math.hypot(xm - x0, ym - y0) / (Math.hypot(xf - x0, yf - y0) || 1)).toFixed(2);
  });
  console.log(`ℹ️  goal shot: travelled ${share} of the flight at its midpoint (linear = 0.50 by theory)`);
  check('goal shot front-loads the flight (travelled >= 0.7 at the midpoint, linear would be 0.50)', share >= 0.7, `share=${share}`);
} catch (error) {
  failed++;
  console.log(`❌ frame harness crashed | ${error.message}`);
} finally {
  if (browser) await browser.close();
  if (server) await server.close();
}
console.log(`\n${passed}/${passed + failed} hareket karesi kontrolü geçti.`);
process.exit(failed ? 1 : 0);
