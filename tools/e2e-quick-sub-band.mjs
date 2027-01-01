// Focused decision-support checks using the real React UI, IndexedDB and
// replayable engine sessions. Chromium iPhone emulation is not iOS Safari.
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
const cp = (page) => page.evaluate(() => window.__liveStore.snapshot().liveMatchCheckpoint);
const subCommands = (checkpoint) => checkpoint.commands.filter((command) => command.type === 'SUB_REQUEST');
const safeAction = (locator, safe) => locator.evaluate((node, insets) => {
  const r = node.getBoundingClientRect();
  return { ok: r.height >= 43.5 && r.width >= 43.5 && r.top >= insets.top - 1 && r.bottom <= innerHeight - insets.bottom + 1 && r.left >= insets.left - 1 && r.right <= innerWidth - insets.right + 1, x: r.x, y: r.y, right: r.right, bottom: r.bottom, width: r.width, height: r.height, viewport: [innerWidth, innerHeight] };
}, safe);
async function acknowledged(page) {
  const deadline = Date.now() + 15000;
  let last;
  while (Date.now() < deadline) {
    const result = await page.evaluate(async () => {
      const before = window.__liveStore?.snapshot().liveMatchCheckpoint;
      const saved = await window.__liveStore?.read();
      const after = window.__liveStore?.snapshot().liveMatchCheckpoint;
      const status = document.querySelector('[data-testid="live-checkpoint-status"]')?.textContent ?? '';
      const stable = before && after && before.checksum === after.checksum && saved?.blob?.liveMatchCheckpoint?.checksum === after.checksum && status.includes('kaydedildi');
      return { checkpoint: stable ? after : null, detail: { before: before?.checksum, after: after?.checksum, stored: saved?.blob?.liveMatchCheckpoint?.checksum, status } };
    });
    if (result.checkpoint) return result.checkpoint;
    last = result.detail;
    await page.waitForTimeout(50);
  }
  throw new Error(`Canlı kayıt onaylanmadı: ${JSON.stringify(last)}`);
}
const PHONE_390 = { viewport: { width: 390, height: 844 }, safe: { top: 47, right: 6, bottom: 34, left: 6 } };
const PHONE_320 = { viewport: { width: 320, height: 720 }, safe: { top: 8, right: 5, bottom: 10, left: 5 } };
const LANDSCAPE = { viewport: { width: 844, height: 390 }, safe: { top: 8, right: 47, bottom: 21, left: 47 } };
async function setup({ profile = PHONE_390, appearance = null, reducedMotion = 'reduce' } = {}) {
  const context = await browser.newContext({ ...iphone, viewport: profile.viewport, screen: profile.viewport, locale: 'tr', reducedMotion });
  await context.addInitScript(() => { Object.defineProperty(navigator, 'vibrate', { configurable: true, writable: true, value: undefined }); });
  const page = await context.newPage(); page.setDefaultTimeout(12000);
  const errors = []; page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(`${base}/tools/live-resume-fixture.html`);
  await page.waitForFunction(() => !!window.__liveStore);
  await page.evaluate((safe) => { for (const [side, amount] of Object.entries(safe)) document.documentElement.style.setProperty(`--m26-safe-${side}`, `${amount}px`); }, profile.safe);
  const notice = page.getByRole('button', { name: 'Anladım', exact: true });
  if (await notice.count()) await notice.tap();
  if (appearance) await page.evaluate(([theme, settings]) => window.__liveStore.setAppearance(theme, settings), [appearance.theme ?? 'light', appearance.settings ?? {}]);
  return { context, page, errors, safe: profile.safe };
}
async function resume(page) {
  await page.getByRole('button', { name: 'Maça Devam Et', exact: true }).tap();
  await page.getByRole('timer').waitFor();
  return acknowledged(page);
}
// ---- Değişiklik Karar Masası yardımcıları ----
const DESK = 'Oyuncu Değişikliği';
const commands = async (page) => (await cp(page)).commands;
// Motorun ham verisi (masanın görünüm yardımcılarından bağımsız): test, masanın göstermesi gerekeni buradan yeniden türetir.
const oracle = (page) => page.evaluate(() => window.__liveStore.inspectSubDesk());
// Karne sekmesiyle aynı canlı maç notu: taban not − yorgunluk − sarı kart, 5–10 arası, tek ondalık.
const expectedRating = (slot) => {
  const raw = (slot.rating ?? 6.2) - (slot.liveFitness < 40 ? 0.45 : slot.liveFitness < 55 ? 0.2 : 0) - (slot.yellows ? 0.15 : 0);
  return Math.max(5, Math.min(10, Math.round(raw * 10) / 10)).toFixed(1);
};
const percent = (value) => `%${Math.round(Math.max(0, Math.min(100, value)))}`;
const signed = (value) => `${value >= 0 ? '+' : ''}${value.toFixed(1)}`;
const fitOf = (player, slotGroup) => player.group === slotGroup ? 'Doğal' : player.secondary.includes(slotGroup) ? 'Yakın' : 'Uyumsuz';
const benchName = (player) => `${player.shirt !== null ? `#${player.shirt} ` : ''}${player.name}`;
async function openBand(page) {
  await page.getByRole('button', { name: 'Kenar Talimatı', exact: true }).tap();
  const band = page.getByTestId('quick-sub-band');
  await band.waitFor();
  await band.tap();
  const drawer = page.getByRole('dialog', { name: DESK });
  await drawer.waitFor();
  return drawer;
}
async function openConsoleDesk(page) {
  await page.getByRole('tab', { name: DESK }).tap();
  const drawer = page.getByRole('dialog', { name: DESK });
  await drawer.waitFor();
  return drawer;
}
async function tapCard(drawer, side, id) {
  const card = drawer.locator(`[data-sub-${side}-id="${id}"]`);
  await card.evaluate((node) => node.scrollIntoView({ block: 'center' }));
  await card.tap();
}
// Aynı noktaya art arda iki dokunuş (çift tıklama / titreyen parmak).
// Dönen değer iki dokunuş arasındaki süredir (ms): masa yalnız 600 ms içindeki tekrarı yutar, yavaş bir
// makinede aralık bunu aşarsa başarısızlık ayrıntısında görünür.
async function doubleTap(page, locator) {
  const box = await locator.boundingBox();
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  const started = Date.now();
  await page.touchscreen.tap(x, y);
  const gap = Date.now() - started;
  await page.touchscreen.tap(x, y);
  return gap;
}
// HM26_SCREENSHOTS=<klasör> verilirse masanın ana durumları kanıt olarak kaydedilir; verilmezse hiçbir şey yapmaz.
// Kart çekimi kaydırmayı eski yerine koyar, yani ardından gelen kontrolleri etkilemez.
const shot = async (page, name) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png`, timeout: 30000 }); };
const shotCard = async (page, drawer, side, id, name) => {
  if (!shots) return;
  const previous = await drawer.evaluate((node, [which, cardId]) => {
    const content = node.querySelector('.live-drawer-panel') ?? node.querySelector('.match-drawer__content');
    const card = node.querySelector(`[data-sub-${which}-id="${cardId}"]`), top = content.scrollTop;
    content.scrollTop += card.getBoundingClientRect().top - content.getBoundingClientRect().top - 34;
    return top;
  }, [side, id]);
  await page.waitForTimeout(120);
  await shot(page, name);
  await drawer.evaluate((node, top) => { (node.querySelector('.live-drawer-panel') ?? node.querySelector('.match-drawer__content')).scrollTop = top; }, previous);
};
const openDialogs = (page) => page.evaluate(() => [...document.querySelectorAll('[role="dialog"]')].map((dialog) => dialog.querySelector('h2')?.textContent?.trim() ?? dialog.getAttribute('aria-label') ?? '?'));
const readDesk = (drawer) => drawer.evaluate((node) => {
  const text = (selector) => node.querySelector(selector)?.textContent?.trim() ?? null;
  const shown = (el) => { const r = el.getBoundingClientRect(), style = getComputedStyle(el); return r.width > 0 && r.height > 0 && style.visibility !== 'hidden' && Number(style.opacity) > 0; };
  const cards = (attribute) => [...node.querySelectorAll(`[${attribute}]`)].map((card) => {
    const chips = [...card.querySelectorAll('.sub-chip')].filter(shown);
    const badge = chips.find((chip) => chip.textContent.trim() === 'ÖNERİLEN');
    return { id: card.getAttribute(attribute), pressed: card.getAttribute('aria-pressed') === 'true', suggested: card.getAttribute('data-suggested') === 'true',
      // Rozet: görünen metin + ikon; renk tek başına taşıyıcı değildir.
      badge: !!badge && !!badge.querySelector('svg'), label: card.getAttribute('aria-label') ?? '', fit: card.getAttribute('data-fit'),
      chips: chips.map((chip) => chip.textContent.trim()), disabled: card.disabled, name: card.querySelector('span')?.textContent?.trim() ?? '' };
  });
  const summary = node.querySelector('[data-testid="sub-summary"]');
  const confirm = [...node.querySelectorAll('button')].find((button) => button.textContent.trim() === 'Onayla');
  return {
    pitch: cards('data-sub-out-id'), bench: cards('data-sub-in-id'),
    summary: summary ? { state: summary.dataset.state, suggestedPair: summary.dataset.suggestedPair, outId: summary.dataset.outPlayerId ?? null, inId: summary.dataset.inPlayerId ?? null,
      text: summary.innerText, shown: shown(summary), outName: text('[data-summary="out-name"]'), outRating: text('[data-summary="out-rating"]'), outFitness: text('[data-summary="out-fitness"]'),
      inName: text('[data-summary="in-name"]'), inGen: text('[data-summary="in-gen"]'), inFitness: text('[data-summary="in-fitness"]'), estimate: text('[data-summary="estimate"]') } : null,
    stale: text('[data-testid="sub-suggestion-stale"]'), context: text('[data-testid="sub-bench-context"]'),
    linked: node.querySelector('[data-testid="sub-ai-suggestion"]')?.getAttribute('data-linked') ?? null,
    suggestionCard: !!node.querySelector('[data-testid="sub-ai-suggestion"]'), confirmDisabled: confirm ? confirm.disabled : null,
    availability: text('[data-testid="sub-availability"]'), queued: text('.live-sub__queued'),
  };
});
// Taşma, güvenli alan, dokunma hedefi, en küçük yazı ve rozet kontrastı.
const deskLayout = (drawer, safe) => drawer.evaluate((node, insets) => {
  const doc = document.documentElement;
  const content = node.querySelector('.live-drawer-panel') ?? node.querySelector('.match-drawer__content');
  const box = content.getBoundingClientRect();
  const inside = (el, vertical = true) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.left >= insets.left - 1 && r.right <= innerWidth - insets.right + 1 && (!vertical || (r.top >= insets.top - 1 && r.bottom <= innerHeight - insets.bottom + 1)); };
  const desk = [...node.querySelectorAll('.sub-desk *')].filter((el) => !el.closest('.sr-only'));
  const spill = desk.filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && (r.right > box.right + 1 || r.left < box.left - 1); }).length;
  const fonts = desk.filter((el) => [...el.childNodes].some((child) => child.nodeType === 3 && child.textContent.trim())).map((el) => parseFloat(getComputedStyle(el).fontSize));
  const buttons = [...node.querySelectorAll('.sub-picker__actions button')];
  const cards = [...node.querySelectorAll('[data-sub-out-id], [data-sub-in-id]')];
  const suggestion = node.querySelector('[data-testid="sub-ai-suggestion"]');
  const channel = (value) => { const v = value / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const luminance = (color) => { const [r, g, b] = color.match(/[\d.]+/g).map(Number); return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b); };
  const contrast = (el) => { const style = getComputedStyle(el); const a = luminance(style.color), b = luminance(style.backgroundColor); return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05); };
  // Rozet zemini opaktır; metin/zemin kontrastı doğrudan hesaplanabilir.
  const chips = [...node.querySelectorAll('.sub-card .sub-chip, .sub-summary .sub-chip')].filter((chip) => chip.getBoundingClientRect().height > 0);
  return {
    pageOverflow: doc.scrollWidth - doc.clientWidth, drawerOverflow: content.scrollWidth - content.clientWidth, spill,
    dock: inside(node.querySelector('.sub-desk__dock')), summary: inside(node.querySelector('[data-testid="sub-summary"]')),
    actions: buttons.length === 2 && buttons.every((button) => { const r = button.getBoundingClientRect(); return inside(button) && r.width >= 43.5 && r.height >= 43.5; }),
    suggestion: !suggestion || inside(suggestion, false),
    cards: cards.length > 0 && cards.every((card) => { const r = card.getBoundingClientRect(); return r.width >= 44 && r.height >= 44 && inside(card, false); }),
    minFont: Math.min(...fonts), chipContrast: chips.length ? Math.round(Math.min(...chips.map(contrast)) * 100) / 100 : null, chips: chips.length,
    listWindow: Math.round(node.querySelector('.sub-desk__dock').getBoundingClientRect().top - box.top),
  };
}, safe);
const layoutOk = (m, minFont = 10) => m.pageOverflow <= 0 && m.drawerOverflow <= 0 && m.spill === 0 && m.dock && m.summary && m.actions && m.suggestion && m.cards && m.minFont >= minFont;
// Klavye odağı (focus() tarayıcının kendi kaydırmasını kullanır): odaklanan kartın adı sabit alt alanın arkasında kalmamalı.
const focusClearance = (drawer) => drawer.evaluate((node) => {
  const content = node.querySelector('.live-drawer-panel') ?? node.querySelector('.match-drawer__content');
  const dock = node.querySelector('.sub-desk__dock');
  const cards = [...node.querySelectorAll('[data-sub-out-id]:not([disabled]), [data-sub-in-id]:not([disabled])')];
  let covered = 0, nameHidden = 0;
  content.scrollTop = 0;
  for (const card of [...cards, ...[...cards].reverse()]) {
    card.focus();
    const c = card.getBoundingClientRect(), d = dock.getBoundingClientRect(), box = content.getBoundingClientRect(), name = card.querySelector('span').getBoundingClientRect();
    covered = Math.max(covered, Math.round(c.bottom - d.top), Math.round(box.top - c.top));
    if (name.bottom > d.top + 1 || name.top < box.top - 1) nameHidden++;
  }
  content.scrollTop = 0;
  return { cards: cards.length, covered, nameHidden };
});
async function scenario(name, options, run) {
  const session = await setup(options);
  try {
    await run(session);
    check(`${name}: tarayıcı hatası yok`, session.errors.length === 0, session.errors.join(' | '));
  } catch (error) {
    check(`${name}: senaryo tamamlandı`, false, String(error).split('\n')[0]);
  } finally {
    await session.context.close();
  }
}
async function seedYellowRisk(page) {
  await page.evaluate(() => window.__liveStore.seedQuickSub('sarı kart riski', {}));
  await resume(page);
  const truth = await oracle(page);
  const outSlot = truth.slots.find((slot) => slot.id === truth.suggestion?.outId), inPlayer = truth.bench.find((player) => player.id === truth.suggestion?.inId);
  if (!outSlot || !inPlayer) throw new Error('Motor bu durumda öneri üretmedi');
  return { truth, suggestion: truth.suggestion, outSlot, inPlayer };
}
const marked = (cards) => cards.filter((card) => card.suggested);
// Öneri vurgusu harekete dayanmaz: kartta animasyon yoktur, rozet ve kesik/dolu kenarlık sabittir.
const staticEmphasis = (drawer) => drawer.evaluate((node) => [...node.querySelectorAll('[data-suggested="true"]')].map((card) => {
  const style = getComputedStyle(card), chip = [...card.querySelectorAll('.sub-chip')].find((item) => item.textContent.trim() === 'ÖNERİLEN');
  return { animation: style.animationName, border: style.borderTopStyle, borderWidth: parseFloat(style.borderTopWidth), chip: !!chip && chip.getBoundingClientRect().height > 0 && getComputedStyle(chip).animationName === 'none' };
}));
// Hızlı Değişiklik band: a real engine state opens the substitution desk with the suggested
// pair pre-selected, without confirming it. kondisyon (<%55) uses a fixture-only squad copy
// whose outfield fitness starts at 45 (the threshold and career squad are unchanged); it is
// a test-data path, not a claim that the seeded real match reaches <%55 on its own.
try {
  for (const [reason, opts] of [['sarı kart riski', {}], ['kondisyon', { testFatigue: true }]]) {
    const { context, page, errors } = await setup();
    try {
      await page.evaluate(([r, o]) => window.__liveStore.seedQuickSub(r, o), [reason, opts]);
      await resume(page);
      await page.getByRole('button', { name: 'Kenar Talimatı', exact: true }).tap();
      const band = page.getByTestId('quick-sub-band');
      await band.waitFor();
      const label = (await band.getAttribute('aria-label')) ?? '';
      check(`${reason}: bant koşulu gerçek motor durumundan gösterir`, await band.count() === 1 && label.includes(reason), label);
      check(`${reason}: bant açılışta komut göndermez`, subCommands(await cp(page)).length === 0);
      await band.tap();
      const drawer = page.getByRole('dialog', { name: 'Oyuncu Değişikliği' });
      await drawer.waitFor();
      const pressed = await drawer.locator('[aria-pressed="true"]').count();
      check(`${reason}: bant önerilen çifti önceden seçer`, pressed >= 2, `pressed=${pressed}`);
      check(`${reason}: önceden seçim onay değildir`, subCommands(await cp(page)).length === 0);
      // Escape closes only the picker; the touchline sheet (which holds the band and the
      // ordinary substitution control) stays open underneath.
      await page.keyboard.press('Escape');
      await drawer.waitFor({ state: 'detached' });
      const deskButton = page.getByRole('button', { name: /^Değişiklik · \d+ hak$|^Oyuncu değişikliği$/ }).first();
      await deskButton.waitFor({ state: 'visible' });
      await deskButton.tap();
      const fresh = page.getByRole('dialog', { name: 'Oyuncu Değişikliği' });
      await fresh.waitFor();
      const freshPressed = await fresh.locator('[aria-pressed="true"]').count();
      check(`${reason}: normal açılış önceden seçim yapmaz`, freshPressed === 0, `pressed=${freshPressed}`);
      await page.keyboard.press('Escape');
      check(`${reason}: tarayıcı hatası yok`, errors.length === 0, errors.join(' | '));
    } finally {
      await context.close();
    }
  }

  // ---- Oyuncu Değişikliği Karar Masası ----
  // 1) Banttan açılış (390×844): işaretler, özet = motor verisi, tahmin yalnız gerçek çiftte, tek komut.
  await scenario('Masa · bant 390', {}, async ({ page, safe }) => {
    const { truth, suggestion, outSlot, inPlayer } = await seedYellowRisk(page);
    const drawer = await openBand(page);
    let desk = await readDesk(drawer);
    await shot(page, 'masa-390-bant-1-ust');
    await shotCard(page, drawer, 'out', suggestion.outId, 'masa-390-bant-2-onerilen-cikan');
    await shotCard(page, drawer, 'in', suggestion.inId, 'masa-390-bant-3-onerilen-giren');
    check('Bant: motorun önerdiği saha ve yedek kartı ÖNERİLEN rozeti (metin + ikon) ve erişilebilir adla işaretli; ikisi de seçili ve bağlı',
      marked(desk.pitch).length === 1 && marked(desk.pitch)[0].id === suggestion.outId && marked(desk.bench).length === 1 && marked(desk.bench)[0].id === suggestion.inId
      && [...marked(desk.pitch), ...marked(desk.bench)].every((card) => card.badge && card.pressed && card.label.includes('akıllı öneri'))
      && [...desk.pitch, ...desk.bench].filter((card) => card.badge).length === 2 && [...desk.pitch, ...desk.bench].filter((card) => card.pressed).length === 2 && desk.linked === 'true',
      JSON.stringify({ pitch: marked(desk.pitch).map((card) => card.name), bench: marked(desk.bench).map((card) => card.name), linked: desk.linked }));
    const expected = { outName: `#${outSlot.shirt} ${outSlot.name}`, outRating: expectedRating(outSlot), outFitness: percent(outSlot.liveFitness), inName: benchName(inPlayer), inGen: String(inPlayer.gen), inFitness: percent(inPlayer.fitness) };
    check('Bant: özet şeridindeki ad, maç notu, GEN ve kondisyon motorun önerdiği iki oyuncunun verisidir',
      desk.summary?.state === 'pair' && desk.summary.shown && desk.summary.outId === suggestion.outId && desk.summary.inId === suggestion.inId
      && Object.entries(expected).every(([key, value]) => desk.summary[key] === value), JSON.stringify({ expected, shown: desk.summary }));
    check('Bant: maç notu ile GEN ayrı etiketlenir; tahmini profil motorun değerleriyle ve "tahmindir" notuyla görünür',
      /maç notu/.test(desk.summary.text) && /GEN/.test(desk.summary.text) && /giriş/.test(desk.summary.text) && desk.summary.suggestedPair === 'true'
      && !!desk.summary.estimate && desk.summary.estimate.includes(`hücum ${signed(suggestion.attackChange)}`) && desk.summary.estimate.includes(`savunma ${signed(suggestion.defenceChange)}`)
      && /tahmindir, garanti değildir/.test(desk.summary.estimate), desk.summary.estimate ?? '');
    const layout = await deskLayout(drawer, safe);
    check('390 px: çekmece, özet + onay alanı, öneri kartı ve kartlar güvenli alanda; yatay taşma yok, en küçük yazı ≥10 px', layoutOk(layout), JSON.stringify(layout));
    check('390 px: kart ve özet rozetleri zeminlerinde en az 4.5:1 kontrastla okunur', layout.chips > 0 && layout.chipContrast >= 4.5, `min ${layout.chipContrast} · ${layout.chips} rozet`);
    const focus = await focusClearance(drawer);
    check('390 px: klavye odağı alan kartın adı sabit özet + onay alanının arkasında kalmaz', focus.cards > 0 && focus.nameHidden === 0 && focus.covered <= 4, JSON.stringify(focus));
    // Kullanıcı öneri dışı bir saha oyuncusuna geçer: öneri uydurulmaz, tahmin yanlış çift için görünmez.
    const other = truth.slots.find((slot) => slot.id !== suggestion.outId && !slot.sentOff && !slot.injured && slot.slotGroup !== outSlot.slotGroup) ?? truth.slots.find((slot) => slot.id !== suggestion.outId && !slot.sentOff);
    await tapCard(drawer, 'out', other.id);
    desk = await readDesk(drawer);
    await shotCard(page, drawer, 'in', suggestion.inId, 'masa-390-bant-4-eski-oneri');
    const staleBench = desk.bench.find((card) => card.id === suggestion.inId), secondaryPitch = desk.pitch.find((card) => card.id === suggestion.outId);
    check('Öneri dışı saha oyuncusu seçilince tahmin metni görünmez ve masa "Bu öneri … içindi" der',
      desk.summary.estimate === null && desk.summary.suggestedPair === 'false' && desk.linked === 'false' && desk.summary.outId === other.id && desk.summary.outName === `#${other.shirt} ${other.name}`
      && !!desk.stale && desk.stale.includes(`Bu öneri ${outSlot.name} içindi`), JSON.stringify({ stale: desk.stale, estimate: desk.summary.estimate, out: desk.summary.outName }));
    check('Öneri dışı seçimde yedek kartı yeni çıkış için önerilmiş gibi sunulmaz; eski öneri ikincil ve açık etiketle kalır',
      !!staleBench && !staleBench.suggested && !staleBench.badge && staleBench.chips.includes(`Öneri ${outSlot.name} içindi`) && staleBench.label.includes(`akıllı öneri ${outSlot.name} içindi`)
      && !!secondaryPitch && secondaryPitch.suggested && secondaryPitch.badge && !secondaryPitch.pressed, JSON.stringify({ bench: staleBench?.chips, pitch: secondaryPitch?.chips }));
    check('Saha oyuncusu değişince yedeklerin mevki uyumu yeni göreve göre anında güncellenir (kelime + ikon + erişilebilir ad)',
      desk.bench.length === truth.bench.length && desk.bench.every((card) => { const player = truth.bench.find((item) => item.id === card.id); const fit = fitOf(player, other.slotGroup); return card.fit === fit && card.chips.includes(fit) && card.label.includes(`mevki uyumu ${fit}`); })
      && !!desk.context && desk.context.includes(other.name), desk.context ?? '');
    // Önerilen saha oyuncusuna dönüş: gerçek çift yeniden bağlanır.
    await tapCard(drawer, 'out', suggestion.outId);
    desk = await readDesk(drawer);
    check('Önerilen çifte dönülünce bağ ve tahmin geri gelir; arada hiçbir komut oluşmaz',
      desk.linked === 'true' && !!desk.summary.estimate && desk.stale === null && [...desk.pitch, ...desk.bench].filter((card) => card.badge && card.pressed).length === 2 && (await commands(page)).length === 0);
    // Çift dokunuş: tek komut; ikinci dokunuş kapanan masanın altındaki Kenar Talimatı denetimine düşmez.
    const tapGapMs = await doubleTap(page, drawer.getByRole('button', { name: 'Onayla', exact: true }));
    await drawer.waitFor({ state: 'detached' });
    await page.waitForFunction(() => window.__liveStore.snapshot().liveMatchCheckpoint.commands.length > 0);
    await page.waitForTimeout(800);
    const log = await commands(page), dialogs = await openDialogs(page);
    check('Bant: Onayla\'ya çift dokunuş tek SUB_REQUEST üretir ve alttaki denetime düşmez',
      log.length === 1 && log[0].type === 'SUB_REQUEST' && log[0].payload.outId === suggestion.outId && log[0].payload.inId === suggestion.inId && dialogs.length === 1 && dialogs[0] === 'Kenar Talimatı',
      JSON.stringify({ commands: log.map((command) => command.type), dialogs, tapGapMs }));
    // Sıradaki değişiklik masada görünür kalır ve aynı oyuncular yeniden seçilemez.
    const deskButton = page.getByRole('button', { name: /^Değişiklik · \d+ hak$|^Oyuncu değişikliği$/ }).first();
    await deskButton.waitFor({ state: 'visible' });
    await deskButton.tap();
    const reopened = page.getByRole('dialog', { name: DESK });
    await reopened.waitFor();
    desk = await readDesk(reopened);
    await shot(page, 'masa-390-bant-5-sirada');
    const queuedOut = desk.pitch.find((card) => card.id === suggestion.outId), queuedIn = desk.bench.find((card) => card.id === suggestion.inId);
    check('Onaydan sonra değişiklik sırada görünür; sıradaki iki kart kilitli ve "Sırada" etiketli, masa boş seçimle açılır',
      !!desk.queued && desk.queued.includes(outSlot.name) && desk.queued.includes(inPlayer.name) && /1\s*Sırada/.test(desk.availability ?? '')
      && queuedOut?.disabled && queuedOut.chips.includes('Sırada') && queuedIn?.disabled && queuedIn.chips.includes('Sırada')
      && [...desk.pitch, ...desk.bench].filter((card) => card.pressed).length === 0 && desk.confirmDisabled === true, JSON.stringify({ queued: desk.queued, availability: desk.availability }));
  });

  // 2) Elle seçim (sekmeden açılış): kimse seçili gelmez; önerilen yedeği elle seçmek işareti korur.
  await scenario('Masa · elle seçim 390', {}, async ({ page }) => {
    const { truth, suggestion, outSlot, inPlayer } = await seedYellowRisk(page);
    const drawer = await openConsoleDesk(page);
    let desk = await readDesk(drawer);
    await shot(page, 'masa-390-elle-1-bos');
    check('Normal açılış: kimse seçili değil, Onayla kapalı, özet tam olarak "Önce sahadan çıkacak oyuncuyu seç." der',
      [...desk.pitch, ...desk.bench].filter((card) => card.pressed).length === 0 && desk.confirmDisabled === true && desk.summary?.state === 'empty' && desk.summary.text.trim() === 'Önce sahadan çıkacak oyuncuyu seç.', desk.summary?.text ?? '');
    check('Normal açılış: öneri kartları seçilmeden de ÖNERİLEN ile işaretlidir; yedeklerde henüz mevki uyumu yoktur',
      marked(desk.pitch).map((card) => card.id).join() === suggestion.outId && marked(desk.bench).map((card) => card.id).join() === suggestion.inId
      && [...marked(desk.pitch), ...marked(desk.bench)].every((card) => card.badge && !card.pressed) && desk.bench.every((card) => card.fit === null) && desk.context === null);
    const manualOut = truth.slots.find((slot) => slot.id !== suggestion.outId && !slot.sentOff && !slot.injured);
    await tapCard(drawer, 'out', manualOut.id);
    desk = await readDesk(drawer);
    await shotCard(page, drawer, 'in', truth.bench[0].id, 'masa-390-elle-2-cikan-secili');
    check('Saha oyuncusu seçilince yedeklerin mevki uyumu (Doğal / Yakın / Uyumsuz) görünür; Onayla hâlâ kapalı',
      desk.summary.state === 'out' && desk.summary.text.includes('Şimdi yedekten girecek oyuncuyu seç.') && desk.confirmDisabled === true
      && desk.bench.every((card) => { const fit = fitOf(truth.bench.find((item) => item.id === card.id), manualOut.slotGroup); return card.fit === fit && card.chips.includes(fit); }),
      JSON.stringify(desk.bench.map((card) => card.fit)));
    const manualIn = truth.bench.find((player) => player.id !== suggestion.inId);
    await tapCard(drawer, 'in', manualIn.id);
    desk = await readDesk(drawer);
    await shotCard(page, drawer, 'in', manualIn.id, 'masa-390-elle-3-cift-secili');
    check('Elle seçilen çift için tahmin üretilmez; özet seçilen iki oyuncunun kendi verisini gösterir',
      desk.summary.state === 'pair' && desk.summary.estimate === null && desk.summary.suggestedPair === 'false' && desk.confirmDisabled === false
      && desk.summary.outName === `#${manualOut.shirt} ${manualOut.name}` && desk.summary.outRating === expectedRating(manualOut) && desk.summary.outFitness === percent(manualOut.liveFitness)
      && desk.summary.inName === benchName(manualIn) && desk.summary.inGen === String(manualIn.gen) && desk.summary.inFitness === percent(manualIn.fitness), JSON.stringify(desk.summary));
    // Önerilen çıkış + önerilen yedek elle seçilir: işaret korunur, tahmin "garanti değildir" notuyla gelir.
    await tapCard(drawer, 'out', suggestion.outId);
    await tapCard(drawer, 'in', suggestion.inId);
    desk = await readDesk(drawer);
    check('Önerilen yedek elle seçilince öneri işareti korunur ve garanti gibi sunulmaz',
      desk.linked === 'true' && desk.bench.find((card) => card.id === suggestion.inId)?.badge === true && !!desk.summary.estimate && /tahmindir, garanti değildir/.test(desk.summary.estimate)
      && desk.summary.outName === `#${outSlot.shirt} ${outSlot.name}` && desk.summary.inName === benchName(inPlayer) && (await commands(page)).length === 0, desk.summary.estimate ?? '');
    const tapGapMs = await doubleTap(page, drawer.getByRole('button', { name: 'Onayla', exact: true }));
    await drawer.waitFor({ state: 'detached' });
    await page.waitForFunction(() => window.__liveStore.snapshot().liveMatchCheckpoint.commands.length > 0);
    await page.waitForTimeout(800);
    const log = await commands(page), dialogs = await openDialogs(page);
    check('Sekme masası: Onayla\'ya çift dokunuş tek SUB_REQUEST üretir; ikinci dokunuş alttaki sekmeyi (Maç Günlüğü) açmaz',
      log.length === 1 && log[0].type === 'SUB_REQUEST' && log[0].payload.outId === suggestion.outId && log[0].payload.inId === suggestion.inId && dialogs.length === 0,
      JSON.stringify({ commands: log.map((command) => command.type), dialogs, tapGapMs }));
  });

  // 3) İptal, bant ön-seçimini bir sonraki sıradan açılışa taşımaz.
  await scenario('Masa · İptal', {}, async ({ page }) => {
    await seedYellowRisk(page);
    const drawer = await openBand(page);
    await drawer.getByRole('button', { name: 'İptal', exact: true }).tap();
    await drawer.waitFor({ state: 'detached' });
    const deskButton = page.getByRole('button', { name: /^Değişiklik · \d+ hak$|^Oyuncu değişikliği$/ }).first();
    await deskButton.waitFor({ state: 'visible' });
    // İptal'in hemen ardından aynı noktaya gelen dokunuş yutulur; sıradaki açılış ondan sonra yapılır.
    await page.waitForTimeout(700);
    await deskButton.tap();
    const fresh = page.getByRole('dialog', { name: DESK });
    await fresh.waitFor();
    const desk = await readDesk(fresh);
    check('İptal sonrası sıradan açılış ön-seçim taşımaz ve komut üretmez',
      [...desk.pitch, ...desk.bench].filter((card) => card.pressed).length === 0 && desk.summary?.state === 'empty' && desk.confirmDisabled === true && (await commands(page)).length === 0);
  });

  // 4) Sakatlık kararından açılış: yalnız güvenilir sakat oyuncu seçili gelir; bu bir komut değildir.
  // RETIRED (Tur 151): the Sakatlık Kararı sheet and its 'Oyuncuyu hemen değiştir' button were removed.
  console.log('⏭ EMEKLİ (Tur 151): Masa · sakatlık');
  if (false) await scenario('Masa · sakatlık', {}, async ({ page }) => {
    await page.evaluate(() => window.__liveStore.seedDecision('injury'));
    await page.getByRole('button', { name: 'Maça Devam Et', exact: true }).tap();
    const decision = page.getByRole('dialog', { name: 'Sakatlık Kararı' });
    await decision.waitFor();
    const truth = await oracle(page);
    const injured = truth.slots.filter((slot) => slot.injured && !slot.sentOff);
    await decision.getByRole('button', { name: /Oyuncuyu hemen değiştir/ }).tap();
    const drawer = page.getByRole('dialog', { name: DESK });
    await drawer.waitFor();
    let desk = await readDesk(drawer);
    const pressed = [...desk.pitch, ...desk.bench].filter((card) => card.pressed);
    await shot(page, 'masa-390-sakatlik-1-ust');
    if (injured[0]) await shotCard(page, drawer, 'out', injured[0].id, 'masa-390-sakatlik-2-sakat-kart');
    check('Sakatlık açılışı yalnız sakat oyuncuyu ön-seçer; yedek seçilmez, Onayla kapalı kalır ve komut oluşmaz',
      injured.length === 1 && pressed.length === 1 && pressed[0].id === injured[0].id && pressed[0].label.includes('sakat') && pressed[0].chips.includes('Sakat')
      && desk.confirmDisabled === true && desk.summary?.state === 'out' && desk.summary.outId === injured[0].id && desk.summary.text.includes('Sakat') && (await commands(page)).length === 0,
      JSON.stringify({ injured: injured.map((slot) => slot.name), pressed: pressed.map((card) => card.name), summary: desk.summary?.state }));
    const other = truth.slots.find((slot) => !slot.injured && !slot.sentOff);
    await tapCard(drawer, 'out', other.id);
    desk = await readDesk(drawer);
    check('Sakatlık ön-seçimi bağlayıcı değildir: kullanıcı başka bir saha oyuncusuna geçebilir',
      desk.pitch.filter((card) => card.pressed).map((card) => card.id).join() === other.id && desk.summary.outId === other.id && (await commands(page)).length === 0);
  });

  // 5) 320 px genişlik: normal ve Büyük metin + yüksek kontrast.
  for (const [name, appearance, minFont] of [['320 px', null, 10], ['320 px · büyük metin + yüksek kontrast', { theme: 'dark', settings: { textSize: 'buyuk', highContrast: true } }, 11]]) {
    await scenario(`Masa · ${name}`, { profile: PHONE_320, appearance }, async ({ page, safe }) => {
      const { suggestion } = await seedYellowRisk(page);
      const drawer = await openBand(page);
      const desk = await readDesk(drawer), layout = await deskLayout(drawer, safe);
      const shotName = appearance ? 'masa-320-buyuk-metin-yuksek-kontrast' : 'masa-320-bant';
      await shot(page, `${shotName}-1-ust`);
      await shotCard(page, drawer, 'in', suggestion.inId, `${shotName}-2-onerilen-giren`);
      check(`${name}: çekmece, özet + onay alanı, öneri kartı ve kartlar güvenli alanda; yatay taşma yok`, layoutOk(layout, minFont), JSON.stringify(layout));
      check(`${name}: öneri rozetleri görünür ve en az 4.5:1 kontrastlıdır; liste için yer kalır`,
        marked(desk.pitch)[0]?.id === suggestion.outId && marked(desk.bench)[0]?.id === suggestion.inId && [...marked(desk.pitch), ...marked(desk.bench)].every((card) => card.badge)
        && layout.chipContrast >= 4.5 && layout.listWindow >= 180, `kontrast ${layout.chipContrast} · liste penceresi ${layout.listWindow}px`);
      const focus = await focusClearance(drawer);
      check(`${name}: klavye odağı alan kartın adı sabit alanın arkasında kalmaz`, focus.nameHidden === 0, JSON.stringify(focus));
    });
  }

  // 6) Hareket tercihi: vurgu animasyona dayanmaz; azaltılmış harekette de, hareket açıkken de aynı sabit işaret.
  for (const [name, options] of [['azaltılmış hareket', { reducedMotion: 'reduce', appearance: { theme: 'light', settings: { reduceMotion: true } } }], ['hareket açık', { reducedMotion: 'no-preference', appearance: { theme: 'light', settings: { reduceMotion: false } } }]]) {
    await scenario(`Masa · ${name}`, options, async ({ page }) => {
      await seedYellowRisk(page);
      const selected = await staticEmphasis(await openBand(page));
      await page.keyboard.press('Escape');
      const deskButton = page.getByRole('button', { name: /^Değişiklik · \d+ hak$|^Oyuncu değişikliği$/ }).first();
      await deskButton.waitFor({ state: 'visible' });
      await deskButton.tap();
      const fresh = page.getByRole('dialog', { name: DESK });
      await fresh.waitFor();
      const idle = await staticEmphasis(fresh);
      check(`${name}: öneri vurgusu statik görünür (rozet + kenarlık); kartlarda animasyon yok`,
        selected.length === 2 && idle.length === 2 && [...selected, ...idle].every((card) => card.animation === 'none' && card.chip && card.borderWidth >= 1)
        && selected.every((card) => card.border === 'solid') && idle.every((card) => card.border === 'dashed'), JSON.stringify({ selected, idle }));
    });
  }

  // 7) Öneriler kapalı: işaret ve tahmin yok; mevki uyumu (olgu verisi) yine görünür.
  await scenario('Masa · öneriler kapalı', { appearance: { theme: 'light', settings: { suggestions: false } } }, async ({ page }) => {
    const { truth } = await seedYellowRisk(page);
    const drawer = await openConsoleDesk(page);
    let desk = await readDesk(drawer);
    const first = truth.slots.find((slot) => !slot.sentOff && !slot.injured);
    await tapCard(drawer, 'out', first.id);
    await tapCard(drawer, 'in', truth.bench[0].id);
    const picked = await readDesk(drawer);
    check('Öneriler kapalıyken öneri kartı, ÖNERİLEN rozeti ve tahmin yoktur; mevki uyumu ve özet yine çalışır',
      !desk.suggestionCard && [...desk.pitch, ...desk.bench].every((card) => !card.suggested && !card.badge) && picked.summary.state === 'pair' && picked.summary.estimate === null
      && picked.bench.every((card) => card.fit === fitOf(truth.bench.find((item) => item.id === card.id), first.slotGroup)) && !(await drawer.innerText()).includes('ÖNERİLEN'));
  });

  // 8) Kısa yatay ekran: yatay taşma yok, onay güvenli alanda, özet tek sıra hâlinde görünür.
  await scenario('Masa · 844×390 yatay', { profile: LANDSCAPE }, async ({ page, safe }) => {
    const { suggestion } = await seedYellowRisk(page);
    const drawer = await openBand(page);
    const desk = await readDesk(drawer), layout = await deskLayout(drawer, safe);
    await shot(page, 'masa-844x390-bant-1-ust');
    await shotCard(page, drawer, 'out', suggestion.outId, 'masa-844x390-bant-2-onerilen-cikan');
    check('844×390: yatay taşma yok; özet ve İptal / Onayla güvenli alanda, öneri çifti işaretli ve seçili',
      layoutOk(layout) && desk.summary?.shown && desk.summary.outId === suggestion.outId && desk.summary.inId === suggestion.inId && [...desk.pitch, ...desk.bench].filter((card) => card.badge && card.pressed).length === 2, JSON.stringify(layout));
    const focus = await focusClearance(drawer);
    check('844×390: klavye odağı alan kartın adı sabit alanın arkasında kalmaz', focus.nameHidden === 0, JSON.stringify(focus));
  });
} finally {
  await browser.close();
  await server.close();
}
console.log(`\n${passed}/${passed + failed} Hızlı Değişiklik bandı ve Değişiklik Karar Masası Chromium kontrolü geçti.`);
if (failed) process.exitCode = 1;
