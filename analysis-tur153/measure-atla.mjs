import { chromium } from 'playwright';
import { createServer as createViteServer } from 'vite';
const server = await createViteServer({ server: { host: '127.0.0.1', port: 0, allowedHosts: true }, logLevel: 'silent' });
await server.listen();
const base = `http://127.0.0.1:${server.httpServer.address().port}`;
const browser = await chromium.launch({ ...(process.env.HM26_CHROMIUM ? { executablePath: process.env.HM26_CHROMIUM } : {}), args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const profiles = [{ name: '320x480', width: 320, height: 480 }, { name: '390x844', width: 390, height: 844 }, { name: '844x390', width: 844, height: 390 }, { name: '1280x800', width: 1280, height: 800 }];
for (const profile of profiles) {
  const context = await browser.newContext({ viewport: { width: profile.width, height: profile.height }, locale: 'tr', reducedMotion: 'reduce' });
  const page = await context.newPage(); page.setDefaultTimeout(20000);
  const errors = []; page.on('pageerror', (e) => errors.push(e.message)); page.on('dialog', (d) => d.accept());
  await page.goto(`${base}/tools/live-resume-fixture.html?strict=1`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!window.__liveStore && !!document.querySelector('[data-testid="matchday-prep"]'));
  const notice = page.getByRole('button', { name: 'Anladım' }); if (await notice.count()) await notice.first().click();
  await page.evaluate(() => window.__liveStore.setAppearance('dark', { reduceMotion: true }));
  await page.evaluate(async () => {
    const blob = window.__liveStore.snapshot(), club = blob.career.clubId, day = blob.career.day, league = blob.leagueOf[club];
    const fixture = blob.fixtures.filter((i) => i.comp === 'lig' && i.league === league && i.homeId === club && !i.played).sort((a, b) => a.day - b.day)[0];
    fixture.day = day;
    for (const prior of [...blob.friendlies, ...blob.cup.fixtures]) if ((prior.homeId === club || prior.awayId === club) && prior.day <= day) prior.played = true;
    blob.career.clubDevelopments = { ...(blob.career.clubDevelopments ?? {}), [club]: { stadiumUpgrades: 1 } };
    await window.__liveStore.restore(blob);
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!window.__liveStore && !!document.querySelector('[data-testid="matchday-prep"]'));
  await page.evaluate(() => window.__liveStore.seedBroadcast('goal'));
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!window.__liveStore);
  await page.getByRole('button', { name: 'Maça Devam Et', exact: true }).click();
  await page.getByTestId('matchday-live').waitFor();
  await page.locator('[data-testid="live-phaser"] canvas').waitFor({ timeout: 30000 }).catch(() => {});
  await page.getByRole('button', { name: 'Maça devam et', exact: true }).click();
  await page.waitForFunction(() => !!document.querySelector('[data-testid="live-moment"]'), undefined, { timeout: 40000 }).catch(() => {});
  const rects = await page.evaluate(() => {
    const r = (sel) => { const el = document.querySelector(sel); if (!el) return null; const b = el.getBoundingClientRect(); return { x: Math.round(b.left), y: Math.round(b.top), w: Math.round(b.width), h: Math.round(b.height), r: Math.round(b.right), b: Math.round(b.bottom) }; };
    const ov = (a, b) => a && b && !(a.r <= b.x || b.r <= a.x || a.b <= b.y || b.b <= a.y);
    const out = { bar: r('.live-stage__bar'), skipBar: r('.live-stage__bar [data-testid="moment-skip"]'), skipInScene: r('.live-moment-wrap [data-testid="moment-skip"]'), paused: r('.live-pitch-paused > span'), canvas: r('[data-testid="live-phaser"] canvas'), scene: r('[data-testid="live-moment"]'), toggle: r('[data-testid="moment-toggle"]'), vw: innerWidth, vh: innerHeight };
    out.skipOverPitch = ov(out.skipBar, out.canvas);
    out.pitchH = out.canvas ? Math.round(out.canvas.h / innerHeight * 1000) / 10 : null;
    out.pausedOverflow = out.paused ? out.paused.r > innerWidth : null;
    return out;
  });
  console.log(profile.name, JSON.stringify(rects), 'errors', errors.length);
  await context.close();
}
await browser.close(); await server.close();
