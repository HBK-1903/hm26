// Framing check for live-moment close-ups (real Chromium, development fixture).
// Every figure and ball must sit above the safe line (SAFE_LINE, scene units) and above the caption strip,
// so the close-up never shows a cut-off body. Decorative halos (ellipses) are not counted: they may sit under the caption.
// Reduced motion is on, so the rest pose is measured (no transforms in flight).
import { chromium } from 'playwright';
import { createServer as createNetServer } from 'node:net';
import { createServer as createViteServer } from 'vite';

async function freePort() {
  const probe = createNetServer();
  await new Promise((resolve, reject) => { probe.once('error', reject); probe.listen(0, '127.0.0.1', resolve); });
  const port = probe.address().port;
  await new Promise((resolve) => probe.close(resolve));
  return port;
}

const SCENES = [
  ['goal', 'moment=goal'],
  ['save', 'moment=save'],
  ['sub', 'moment=sub'],
  ['card-yellow', 'moment=card&color=yellow'],
  ['card-red', 'moment=card&color=red'],
  ['injury', 'moment=injury'],
  ['penalty-save', 'moment=penalty&shot=save'],
  ['penalty-goal', 'moment=penalty&shot=goal'],
  ['corner', 'moment=corner&shot=goal'],
  ['freekick', 'moment=freekick'],
  ['fulltime-win', 'moment=fulltime&outcome=win'],
  ['fulltime-loss', 'moment=fulltime&outcome=loss'],
  ['fulltime-draw', 'moment=fulltime&outcome=draw'],
];
// Ground line: figures stand on it; a diving keeper may rest its hip on it. The caption starts at 128 or lower.
const SAFE_LINE = 126;
const FIGURE_SELECTOR = '[data-testid="moment-player"], [data-testid="moment-referee"], [data-testid="moment-medical"], .live-moment__bench-person, [data-testid="moment-ball"]';

let server, browser, passed = 0, failed = 0;
const check = (name, ok, detail = '') => { ok ? passed++ : failed++; console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ` | ${detail}` : ''}`); };

try {
  const port = await freePort();
  server = await createViteServer({ server: { host: '127.0.0.1', port, strictPort: true }, logLevel: 'silent' });
  await server.listen();
  const executablePath = process.env.HM26_CHROMIUM;
  browser = await chromium.launch(executablePath ? { executablePath, args: ['--no-sandbox', '--single-process', '--no-zygote', '--disable-gpu', '--disable-dev-shm-usage'] } : {});
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, locale: 'tr' });
  const page = await context.newPage();
  page.setDefaultTimeout(20000);

  for (const [name, query] of SCENES) {
    await page.goto(`http://127.0.0.1:${port}/tools/live-moments-art-fixture.html?${query}&reduce=1`, { waitUntil: 'networkidle' });
    await page.waitForSelector('[data-testid="live-moment"] .live-moment__caption', { timeout: 15000 });
    const report = await page.evaluate((figureSelector) => {
      const svg = document.querySelector('[data-testid="live-moment"] > svg');
      const caption = document.querySelector('[data-testid="live-moment"] .live-moment__caption');
      const r = svg.getBoundingClientRect();
      // preserveAspectRatio="xMidYMid slice": uniform scale, centred overflow, on the scene's own viewBox.
      // Tur 149: close scenes crop to their own viewBox (framing), so read the real one; scene units stay the same.
      const vb = svg.viewBox.baseVal;
      const s = Math.max(r.width / vb.width, r.height / vb.height);
      const ox = (r.width - vb.width * s) / 2, oy = (r.height - vb.height * s) / 2;
      const toUnits = (y) => (y - r.top - oy) / s + vb.y;
      const captionTop = toUnits(caption.getBoundingClientRect().top);
      const items = [...document.querySelectorAll(figureSelector)].map((el) => {
        // Drawn shapes only: halos and contact ellipses are atmosphere, not the figure.
        const parts = [...el.querySelectorAll('path, circle, rect')].map((node) => node.getBoundingClientRect()).filter((b) => b.width > 0 && b.height > 0);
        const box = parts.length ? { top: Math.min(...parts.map((b) => b.top)), bottom: Math.max(...parts.map((b) => b.bottom)) } : el.getBoundingClientRect();
        return { id: el.getAttribute('data-testid') || el.getAttribute('class') || el.tagName, top: toUnits(box.top), bottom: toUnits(box.bottom) };
      });
      return { captionTop, items };
    }, FIGURE_SELECTOR);
    const limit = Math.min(report.captionTop, SAFE_LINE);
    const cut = report.items.filter((item) => item.bottom > limit - 1 || item.top < 0);
    check(`${name}: figures above caption`, report.items.length > 0 && cut.length === 0,
      `caption ${report.captionTop.toFixed(1)}, safe ${SAFE_LINE}; lowest ${Math.max(...report.items.map((i) => i.bottom)).toFixed(1)}; n=${report.items.length}${cut.length ? `; cut: ${cut.map((c) => `${c.id}@${c.bottom.toFixed(1)}`).join(', ')}` : ''}`);
    // Tur 140: shot close-ups carry the camera class; the full-time line-up is three discs (our player, referee, opponent).
    const shape = await page.evaluate(() => ({
      shot: !!document.querySelector('[data-testid="live-moment"] > svg.live-moment__shot'),
      bench: document.querySelectorAll('[data-testid="moment-bench"] .live-moment__bench-person').length,
      referee: document.querySelectorAll('[data-testid="moment-referee"]').length,
    }));
    if (name.startsWith('fulltime')) check(`${name}: son düdük üçlüsü (bizim oyuncu, hakem, rakip) ve kamera sınıfı yok`, shape.bench === 2 && shape.referee === 1 && !shape.shot, JSON.stringify(shape));
    if (['goal', 'save', 'penalty-save', 'penalty-goal', 'corner', 'freekick'].includes(name)) check(`${name}: şut yakınlaştırması yok (sabit kadraj, live-moment__shot yok)`, !shape.shot, JSON.stringify(shape));
  }
  await context.close();
} finally {
  if (browser) await browser.close();
  if (server) await server.close();
}
console.log(`\n${passed} geçti, ${failed} kaldı`);
if (failed) process.exitCode = 1;
