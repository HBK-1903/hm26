// Readability guard for the live match screen: scoreboard digits, club names (every club in
// the data set), metric bars, momentum line, event band and the journal kind chip.
// Real React UI in Chromium; device emulation is not a physical device.
import { chromium, devices } from 'playwright';
import { createServer as createNetServer } from 'node:net';
import { createServer as createViteServer } from 'vite';
import { mkdirSync } from 'node:fs';

const probe = createNetServer();
await new Promise((resolve, reject) => { probe.once('error', reject); probe.listen(0, '127.0.0.1', resolve); });
const port = probe.address().port;
await new Promise((resolve) => probe.close(resolve));
const server = await createViteServer({ server: { host: '127.0.0.1', port, strictPort: true }, logLevel: 'silent' });
await server.listen();
const base = `http://127.0.0.1:${port}`;
const browser = await chromium.launch({ ...(process.env.HM26_CHROMIUM ? { executablePath: process.env.HM26_CHROMIUM } : {}), headless: true, args: ['--no-sandbox'] });
const { defaultBrowserType: _defaultBrowserType, ...iphone } = devices['iPhone 13'];
const shots = process.env.HM26_SCREENSHOTS;
if (shots) mkdirSync(shots, { recursive: true });
let passed = 0, failed = 0;
const check = (label, ok, detail = '') => { ok ? passed++ : failed++; console.log(`${ok ? '✅' : '❌'} ${label}${detail ? ` | ${detail}` : ''}`); };

// The assertions must hold for any system font (the app uses system-ui): they were run with Open Sans,
// Roboto and the wider DejaVu Sans. `tight`: at 320 px with large text a wide font may wrap the xG
// value onto a second line; that is the one tolerated difference. Mid-word breaks are reported only.
const PROFILES = [
  { name: '320×720', slug: '320', viewport: { width: 320, height: 720 }, safe: { top: 8, right: 5, bottom: 10, left: 5 }, barMin: 48, labelMin: 8.5, tight: true },
  { name: '390×844', slug: '390', viewport: { width: 390, height: 844 }, safe: { top: 47, right: 6, bottom: 34, left: 6 }, barMin: 60 },
  { name: '844×390 yatay', slug: '844x390', viewport: { width: 844, height: 390 }, safe: { top: 8, right: 47, bottom: 21, left: 47 }, barMin: 100 },
  { name: '768×1024 tablet', slug: '768x1024', viewport: { width: 768, height: 1024 }, safe: { top: 24, right: 0, bottom: 20, left: 0 }, barMin: 100 },
];

async function open(profile, textSize) {
  const context = await browser.newContext({ ...iphone, viewport: profile.viewport, screen: profile.viewport, locale: 'tr', reducedMotion: 'reduce' });
  const page = await context.newPage(); page.setDefaultTimeout(15000);
  const errors = []; page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(`${base}/tools/live-resume-fixture.html`);
  await page.waitForFunction(() => !!window.__liveStore);
  await page.evaluate((safe) => { for (const [side, amount] of Object.entries(safe)) document.documentElement.style.setProperty(`--m26-safe-${side}`, `${amount}px`); }, profile.safe);
  const notice = page.getByRole('button', { name: 'Anladım', exact: true });
  if (await notice.count()) await notice.tap();
  await page.evaluate((size) => window.__liveStore.setAppearance('dark', { textSize: size }), textSize);
  return { context, page, errors };
}

// Everything is measured from the rendered DOM. Club names are swapped into the two scoreboard
// blocks one by one so every name in the data set is laid out by the real CSS.
const measure = (page) => page.evaluate(async () => {
  const { CLUBS } = await import('/src/data/clubs.ts');
  const rgb = (value) => (value.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
  const luminance = ([r, g, b]) => { const f = (c) => { const v = c / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const contrast = (a, b) => { const [hi, lo] = [luminance(rgb(a)), luminance(rgb(b))].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
  const header = document.querySelector('.live-score');
  const blocks = [...document.querySelectorAll('[data-score-club] b')];
  const original = blocks.map((block) => block.textContent);
  const meter = document.createElement('span'); meter.style.cssText = 'position:absolute;visibility:hidden;white-space:nowrap;'; document.body.appendChild(meter);
  const cut = [], midWord = [], outside = [];
  for (const club of CLUBS) {
    blocks.forEach((block) => { block.textContent = club.name; });
    for (const block of blocks) {
      const style = getComputedStyle(block), lineHeight = parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.2;
      const range = document.createRange(); range.selectNodeContents(block);
      const text = range.getBoundingClientRect(), box = block.getBoundingClientRect(), head = header.getBoundingClientRect();
      if ((block.scrollHeight > block.clientHeight + 0.6 * lineHeight || block.scrollWidth > block.clientWidth + 1 || text.right > box.right + 1 || text.left < box.left - 1) && !cut.includes(club.name)) cut.push(club.name);
      if ((box.top < head.top - 1 || box.bottom > head.bottom + 1) && !outside.includes(club.name)) outside.push(club.name);
      meter.style.font = style.font;
      const widestWord = Math.max(...club.name.split(' ').map((word) => { meter.textContent = word; return meter.getBoundingClientRect().width; }));
      if (style.whiteSpace !== 'nowrap' && widestWord > block.clientWidth + 0.5 && !midWord.includes(club.name)) midWord.push(club.name);
    }
  }
  blocks.forEach((block, index) => { block.textContent = original[index]; });
  meter.remove();
  const digits = [...document.querySelectorAll('.live-score__digit')];
  const cells = [...document.querySelectorAll('.live-match__metrics > div')].map((cell) => {
    const bar = cell.querySelector('.live-match__bar'), label = cell.querySelector('span'), value = cell.querySelector('strong');
    const c = cell.getBoundingClientRect(), r = bar?.getBoundingClientRect();
    const range = document.createRange(); range.selectNodeContents(value);
    const overlaps = !!r && [label, value].some((node) => { const t = node.getBoundingClientRect(); return !(t.bottom <= r.top + 0.5 || t.top >= r.bottom - 0.5 || t.right <= r.left || t.left >= r.right); });
    return { label: label?.textContent ?? '', labelPx: parseFloat(getComputedStyle(label).fontSize), valuePx: parseFloat(getComputedStyle(value).fontSize),
      valueLines: Math.round(range.getBoundingClientRect().height / (parseFloat(getComputedStyle(value).lineHeight) || parseFloat(getComputedStyle(value).fontSize) * 1.2)),
      bar: r ? { width: Math.round(r.width), height: Math.round(r.height * 10) / 10, inside: r.left >= c.left - 0.5 && r.right <= c.right + 0.5 && r.bottom <= c.bottom + 0.5, overlaps,
        segments: [...bar.children].map((part) => Math.round(part.getBoundingClientRect().width)) } : null };
  });
  const momentum = document.querySelector('.live-momentum strong');
  const momentumCut = () => {
    const range = document.createRange(); range.selectNodeContents(momentum);
    const text = range.getBoundingClientRect(), box = momentum.getBoundingClientRect(), tools = document.querySelector('.live-stage__tools')?.getBoundingClientRect();
    // One-line ellipsis shows as horizontal scroll; a clipped wrapped line as text taller than its box.
    return momentum.scrollWidth > momentum.clientWidth + 1 || text.right > box.right + 1 || text.left < box.left - 1 || text.height > box.height + 6
      || (!!tools && document.querySelector('.live-momentum').getBoundingClientRect().right > tools.left + 1);
  };
  const band = document.querySelector('[aria-label="Son maç gelişmesi"]');
  return {
    clubs: CLUBS.length, cut, midWord, outside, headerHeight: Math.round(header.getBoundingClientRect().height),
    digits: digits.map((digit) => digit.textContent), digitContrast: digits.length ? Math.min(...digits.map((digit) => contrast(getComputedStyle(digit).color, getComputedStyle(header).backgroundColor))) : 0,
    cells, momentum: momentum ? { text: momentum.textContent, cut: momentumCut() } : null,
    band: band ? { tone: band.dataset.kindTone ?? null, kind: band.dataset.broadcastKind ?? null, text: band.innerText, icon: !!band.querySelector('svg') } : null,
    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
  };
});

try {
  for (const profile of PROFILES) for (const textSize of ['normal', 'buyuk']) {
    const name = `${profile.name}${textSize === 'buyuk' ? ' büyük metin' : ''}`;
    const { context, page, errors } = await open(profile, textSize);
    try {
      await page.evaluate(() => window.__liveStore.seedDecision('goal'));
      await page.getByRole('button', { name: 'Maça Devam Et', exact: true }).tap();
      await page.getByRole('timer').waitFor();
      await page.locator('[aria-label="Son maç gelişmesi"][data-broadcast-kind="goal"]').waitFor();
      const m = await measure(page);
      if (shots) await page.screenshot({ path: `${shots}/canli-${profile.slug}${textSize === 'buyuk' ? '-buyuk-metin' : ''}.png` });
      check(`${name}: ${m.clubs} kulüp adının hiçbiri kırpılmaz ve skor satırının içinde kalır`,
        m.clubs >= 30 && m.cut.length === 0 && m.outside.length === 0,
        JSON.stringify({ cut: m.cut.slice(0, 4), cutCount: m.cut.length, outside: m.outside.length, midWordCount: m.midWord.length, midWord: m.midWord.slice(0, 3), header: m.headerHeight }));
      // The dimmed separator tone is about 7.8:1; the digits themselves must stay well above it.
      check(`${name}: skor rakamları soluk ayraç tonunda değil, başlık zemininde en az 12:1 kontrastla okunur`, m.digits.join(':') === '1:0' && m.digitContrast >= 12, `${m.digits.join(':')} · ${m.digitContrast.toFixed(1)}:1`);
      const bars = m.cells.map((cell) => cell.bar);
      check(`${name}: dört istatistiğin barı görünür, hücresinin içinde ve yazıyla çakışmaz`,
        m.cells.length === 4 && bars.every((bar) => bar && bar.width >= profile.barMin && bar.height >= 2 && bar.inside && !bar.overlaps && bar.segments.length === 2 && bar.segments[0] + bar.segments[1] >= bar.width - 3),
        JSON.stringify(bars.map((bar) => bar && `${bar.width}×${bar.height} [${bar.segments}]`)));
      const labelMin = profile.labelMin ?? 9, valueLinesMax = profile.tight && textSize === 'buyuk' ? 2 : 1;
      check(`${name}: istatistik etiketi ≥${String(labelMin).replace('.', ',')} px, değeri ≥12 px ve değer ${valueLinesMax === 1 ? 'tek satırdadır' : 'en çok iki satırdadır'}`,
        m.cells.every((cell) => cell.labelPx >= labelMin && cell.valuePx >= 12 && cell.valueLines <= valueLinesMax) && ['BEKLENEN GOL (xG)', 'ŞUT', 'İSABETLİ ŞUT', 'KORNER'].every((label, index) => m.cells[index]?.label === label),
        JSON.stringify(m.cells.map((cell) => `${cell.labelPx}/${cell.valuePx}px ×${cell.valueLines}`)));
      check(`${name}: baskı satırında iki yüzde de kırpılmadan görünür`, !!m.momentum && !m.momentum.cut && /Ev sahibi\s%\d+/.test(m.momentum.text) && /Deplasman\s%\d+/.test(m.momentum.text), JSON.stringify(m.momentum));
      check(`${name}: olay bandı golü metin + ikon + tonla adlandırır`, !!m.band && m.band.kind === 'goal' && m.band.tone === 'goal' && m.band.icon && /(^|\s)GOL(\s|$)/.test(m.band.text), JSON.stringify(m.band && { tone: m.band.tone, text: m.band.text.replace(/\s+/g, ' ').slice(0, 60) }));
      check(`${name}: yatay taşma ve tarayıcı hatası yok`, m.overflow <= 0 && errors.length === 0, `overflow=${m.overflow} ${errors.join(' | ')}`);
    } catch (error) {
      check(`${name}: senaryo tamamlandı`, false, String(error).split('\n')[0]);
    } finally {
      await context.close();
    }
  }
  // The journal names the kind of a critical line with a word and an icon; ordinary commentary stays unmarked.
  {
    const { context, page, errors } = await open(PROFILES[1], 'normal');
    try {
      await page.evaluate(() => window.__liveStore.seedDecision('injury'));
      await page.getByRole('button', { name: 'Maça Devam Et', exact: true }).tap();
      await page.getByRole('dialog', { name: 'Sakatlık Kararı' }).getByRole('button', { name: /Dönüşünü bekle/ }).tap();
      await page.getByRole('tab', { name: 'Spiker ve Maç Günlüğü' }).tap();
      const log = page.getByRole('log', { name: 'Maç olay akışı' });
      await log.waitFor();
      const chips = await log.locator('[data-feed-kind]').evaluateAll((nodes) => nodes.map((node) => ({ tone: node.dataset.feedKind, text: node.textContent.trim(), icon: !!node.querySelector('svg'), px: parseFloat(getComputedStyle(node).fontSize) })));
      const rows = await log.locator(':scope > div > div').count();
      if (shots) await page.screenshot({ path: `${shots}/canli-390-gunluk.png` });
      check('Maç günlüğü: sakatlık satırı SAKATLIK rozeti (metin + ikon, ≥10 px) taşır; sıradan anlatım satırları işaretsizdir',
        chips.some((chip) => chip.tone === 'injury' && chip.text === 'SAKATLIK' && chip.icon && chip.px >= 10) && chips.length < rows, JSON.stringify({ chips, rows }));
      check('Maç günlüğü: tarayıcı hatası yok', errors.length === 0, errors.join(' | '));
    } catch (error) {
      check('Maç günlüğü: senaryo tamamlandı', false, String(error).split('\n')[0]);
    } finally {
      await context.close();
    }
  }
} finally {
  await browser.close();
  await server.close();
}
console.log(`\nLIVE-READABILITY: ${passed}/${passed + failed}`);
if (failed) process.exitCode = 1;
