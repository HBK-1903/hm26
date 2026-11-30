// Production loan sheet, real provider and isolated IndexedDB in Chromium.
// Phone sizes and safe insets are emulated, not physical-device/Safari tests.
import { chromium } from 'playwright';
import { createServer as createNetServer } from 'node:net';
import { preview } from 'vite';
import { mkdirSync } from 'node:fs';
import { waitForCareerSave } from './qa-browser-save.mjs';

const probe = createNetServer();
await new Promise((resolve, reject) => { probe.once('error', reject); probe.listen(0, '127.0.0.1', resolve); });
const port = probe.address().port;
await new Promise((resolve) => probe.close(resolve));
const server = await preview({ preview: { host: '127.0.0.1', port, strictPort: true }, logLevel: 'silent' });
const browser = await chromium.launch({ ...(process.env.HM26_CHROMIUM ? { executablePath: process.env.HM26_CHROMIUM } : {}), headless: true, args: ['--no-sandbox'] });
const context = await browser.newContext({ viewport: { width: 320, height: 568 }, locale: 'tr', reducedMotion: 'reduce' });
const page = await context.newPage();
page.setDefaultTimeout(15000);
const errors = [];
page.on('pageerror', (error) => errors.push(error.message));
const shots = process.env.HM26_SCREENSHOTS;
if (shots) mkdirSync(shots, { recursive: true });
let passed = 0, failed = 0;
const check = (name, ok, detail = '') => { ok ? passed++ : failed++; console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ` | ${detail}` : ''}`); };
const nav = (name) => page.locator('nav[aria-label="Ana gezinme"] button', { hasText: name });
const sheet = () => page.getByRole('dialog', { name: 'Kiralama Koşulları' });
const readSave = () => page.evaluate(async () => {
  const db = await new Promise((resolve, reject) => { const r = indexedDB.open('manager26', 1); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
  try {
    const entry = await new Promise((resolve, reject) => { const r = db.transaction('saves').objectStore('saves').get(1); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
    return entry?.blob ?? null;
  } finally { db.close(); }
});
const waitForSave = async (predicate) => {
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    const saved = await readSave();
    if (predicate(saved)) return saved;
    await page.waitForTimeout(100);
  }
  throw new Error('Beklenen kiralık işlemi IndexedDB’ye yazılmadı.');
};
const setInsets = (safe) => page.evaluate((values) => {
  for (const [side, value] of Object.entries(values)) document.documentElement.style.setProperty(`--m26-safe-${side}`, `${value}px`);
}, safe);
const waitForCloseFocus = () => page.waitForFunction(() => {
  const dialog = [...document.querySelectorAll('[role="dialog"]')].find((node) => node.querySelector('h2')?.textContent === 'Kiralama Koşulları');
  return !!dialog && dialog.querySelector('button[aria-label="Kapat"]') === document.activeElement;
});
// This only measures; it must not scroll or change focus. In particular,
// getBoundingClientRect alone can include a button clipped by its scroller.
const measureSheet = async (safe) => sheet().locator('.m26-sheet').evaluate((panel, insets) => {
  const content = panel.querySelector('.m26-sheet-content');
  const contentBox = content.getBoundingClientRect();
  const title = panel.querySelector('h2').getBoundingClientRect();
  const close = panel.querySelector('button[aria-label="Kapat"]');
  const confirm = panel.querySelector('[data-testid="loan-confirm"]');
  const cancel = [...panel.querySelectorAll('button')].find((button) => button.textContent.trim() === 'Vazgeç');
  const box = panel.getBoundingClientRect();
  const withinScreen = (r) => r.width >= 43 && r.height >= 43 && r.left >= insets.left - 1 && r.right <= innerWidth - insets.right + 1 && r.top >= insets.top - 1 && r.bottom <= innerHeight - insets.bottom + 1;
  const action = (node) => {
    const r = node.getBoundingClientRect();
    return { top: r.top, bottom: r.bottom, focused: node === document.activeElement,
      safe: withinScreen(r) && r.top >= contentBox.top - 1 && r.bottom <= contentBox.bottom + 1 };
  };
  return { viewport: [innerWidth, innerHeight], panel: { top: box.top, bottom: box.bottom },
    preferences: { size: document.documentElement.dataset.textSize, highContrast: document.documentElement.classList.contains('m26-hc') },
    content: { top: contentBox.top, bottom: contentBox.bottom, scrollTop: content.scrollTop, scrollHeight: content.scrollHeight, clientHeight: content.clientHeight },
    close: { focused: close === document.activeElement, safe: withinScreen(close.getBoundingClientRect()) },
    confirm: action(confirm), cancel: action(cancel),
    noOverflow: document.documentElement.scrollWidth <= innerWidth + 1 && content.scrollWidth <= content.clientWidth + 1,
    frameSafe: box.top >= insets.top - 1 && box.left >= insets.left - 1 && box.right <= innerWidth - insets.right + 1 && title.top >= insets.top - 1 && contentBox.bottom <= innerHeight - insets.bottom + 1 };
}, safe);

try {
  await page.goto(`http://127.0.0.1:${port}`, { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'Başla', exact: true }).click();
  await page.getByText('Yeni Kariyer — Yuva 1').first().click();
  await page.locator('input').first().fill('Kiralık Tarayıcı Testi');
  await page.getByText('Eski Futbolcu').first().click();
  for (let i = 0; i < 6 && !(await page.getByText('Denizli Yeşilova').count()); i++) await page.getByRole('button', { name: 'Devam', exact: true }).first().click();
  await page.getByText('Denizli Yeşilova').first().click();
  await page.getByRole('button', { name: /Kulüp Brifingine Git/ }).click();
  await page.getByRole('button', { name: /Kariyeri Başlat/ }).click();
  const notice = page.getByRole('button', { name: 'Anladım', exact: true });
  if (await notice.count()) await notice.click();
  await waitForCareerSave(page, 'Kiralık Tarayıcı Testi');
  const baseline = await readSave();
  await nav('Piyasa').click();
  await page.getByRole('button', { name: 'Oyuncu Ara', exact: true }).click();
  const opener = page.getByTestId('loan-open').first();
  await opener.waitFor();
  const candidateId = await opener.locator('xpath=ancestor::article').getAttribute('data-player-id');
  await opener.focus(); await opener.press('Enter'); await sheet().waitFor();
  await waitForCloseFocus();
  let trapped = true;
  for (let i = 0; i < 5; i++) { await page.keyboard.press('Tab'); trapped &&= await sheet().locator('.m26-sheet').evaluate((panel) => panel.contains(document.activeElement)); }
  await page.keyboard.press('Escape');
  await sheet().waitFor({ state: 'hidden' });
  await page.waitForFunction((id) => document.activeElement?.closest('[data-player-id]')?.getAttribute('data-player-id') === id && document.activeElement?.getAttribute('data-testid') === 'loan-open', candidateId);
  check('Kiralama penceresi klavye odağını tutar; Escape işlemsiz kapatıp odağı geri verir', trapped && !(await sheet().count()) && JSON.stringify((await readSave()).loans ?? []) === JSON.stringify(baseline.loans ?? []));

  await opener.click(); await sheet().waitFor();
  const text = await sheet().innerText();
  check('Gerçek kiralama penceresi ücret payını, bonservisi, sözleşme bitişini ve emekliliği gösterir', /Bonservis:\s*₺0/.test(text) && /maaş payı:\s*₺\d+B\/ay/.test(text) && text.includes('sözleşmesi biterse serbest kalır') && text.includes('emekli olmazsa') && await sheet().getByRole('button', { name: 'Vazgeç', exact: true }).isVisible());
  await page.keyboard.press('Escape'); await sheet().waitFor({ state: 'hidden' });
  for (const size of [
    { label: '320×568', width: 320, height: 568, safe: { top: 20, right: 0, bottom: 24, left: 0 } },
    { label: '390×844', width: 390, height: 844, safe: { top: 47, right: 6, bottom: 34, left: 6 } },
    { label: '390×664 büyük yazı/yüksek kontrast', width: 390, height: 664, safe: { top: 47, right: 6, bottom: 34, left: 6 }, large: true },
    { label: '844×390 yatay', width: 844, height: 390, safe: { top: 8, right: 47, bottom: 21, left: 47 } },
    { label: '750×342 kısa yatay', width: 750, height: 342, safe: { top: 8, right: 47, bottom: 21, left: 47 } },
  ]) {
    await page.setViewportSize({ width: size.width, height: size.height });
    await setInsets(size.safe);
    await page.evaluate((large) => {
      document.documentElement.dataset.textSize = large ? 'buyuk' : 'normal';
      document.documentElement.classList.toggle('m26-hc', large);
    }, !!size.large);
    // Reopen at this size and measure the natural state before any programmatic
    // scroll or action focus. The focus trap should select the close button.
    await opener.click(); await sheet().waitFor(); await waitForCloseFocus();
    const initial = await measureSheet(size.safe);
    check(`${size.label}: ilk açılışta başlık/odak ve kaydırma alanı güvenli, yatay taşma yok`, initial.noOverflow && initial.frameSafe && initial.close.safe && initial.close.focused && initial.content.scrollTop <= 1 && initial.preferences.size === (size.large ? 'buyuk' : 'normal') && initial.preferences.highContrast === !!size.large, JSON.stringify(initial));
    // Let the browser's native Tab focus perform its own scrolling; measuring
    // both the viewport and the scroller prevents clipped buttons passing.
    await page.keyboard.press('Tab');
    const cancelFocus = await measureSheet(size.safe);
    await page.keyboard.press('Tab');
    const confirmFocus = await measureSheet(size.safe);
    check(`${size.label}: Tab ile iki eylem kaydırma alanında ve güvenli bölgede`, cancelFocus.cancel.focused && cancelFocus.cancel.safe && confirmFocus.confirm.focused && confirmFocus.confirm.safe, JSON.stringify({ cancel: cancelFocus.cancel, confirm: confirmFocus.confirm, scrollTop: confirmFocus.content.scrollTop }));
    await sheet().locator('.m26-sheet-content').evaluate((content) => { content.scrollTop = content.scrollHeight; });
    const bottom = await measureSheet(size.safe);
    check(`${size.label}: elle sona kaydırmada eylemler tam ve güvenli görünür`, bottom.noOverflow && bottom.frameSafe && bottom.cancel.safe && bottom.confirm.safe, JSON.stringify(bottom));
    if (shots) await page.screenshot({ path: `${shots}/loan-${size.width}x${size.height}.png`, animations: 'disabled' });
    await sheet().getByRole('button', { name: 'Vazgeç', exact: true }).click();
    await sheet().waitFor({ state: 'hidden' });
  }
  // Reload first so that an accidental asynchronous write cannot be missed.
  await page.reload({ waitUntil: 'domcontentloaded' });
  const cancelled = await readSave();
  check('Vazgeçme sonrasında yeniden yüklenen kariyerin kiralık ve bütçe kayıtları değişmez', JSON.stringify(cancelled.loans ?? []) === JSON.stringify(baseline.loans ?? []) && JSON.stringify(cancelled.budget) === JSON.stringify(baseline.budget) && JSON.stringify(cancelled.playerClub) === JSON.stringify(baseline.playerClub));
  await page.getByRole('button', { name: /Devam Et —/ }).click();
  const afterCancelNotice = page.getByRole('button', { name: 'Anladım', exact: true });
  if (await afterCancelNotice.count()) await afterCancelNotice.click();
  await nav('Piyasa').click();
  await page.getByRole('button', { name: 'Oyuncu Ara', exact: true }).click();
  await page.setViewportSize({ width: 320, height: 568 });
  await setInsets({ top: 20, right: 0, bottom: 24, left: 0 });
  let accepted = null;
  const rejected = [];
  // Acceptance depends on the real world squad, wages and quota. Search actual
  // domestic clubs and walk visible candidates; never patch over a refusal.
  const rows = page.getByTestId('market-player');
  const search = page.getByRole('textbox', { name: 'Oyuncu veya kulüp ara' });
  for (const clubQuery of ['Haliç', 'Boğaz', 'Manisa', 'Sakarya']) {
    await search.fill(clubQuery);
    const count = await rows.count();
    for (let i = 0; i < count && !accepted; i++) {
      const row = rows.nth(i), open = row.getByTestId('loan-open');
      if (!(await open.count())) continue;
      const id = await row.getAttribute('data-player-id');
      await open.click(); await sheet().waitFor();
      const details = await sheet().innerText();
      const name = (await sheet().locator('.m26-sheet-content p').first().innerText()).split(' · ')[0];
      const share = Number(details.match(/maaş payı:\s*₺(\d+)B\/ay/)?.[1]);
      const confirm = sheet().getByTestId('loan-confirm');
      if (await confirm.isDisabled()) { rejected.push(`${id}: maaş alanı`); await sheet().getByRole('button', { name: 'Vazgeç', exact: true }).click(); continue; }
      await confirm.click();
      await page.waitForFunction(() => {
        const dialog = [...document.querySelectorAll('[role="dialog"]')].find((node) => node.querySelector('h2')?.textContent === 'Kiralama Koşulları');
        return !dialog || !!dialog.querySelector('[role="alert"]');
      });
      if (await sheet().count()) {
        const reason = await sheet().getByRole('alert').first().innerText();
        rejected.push(`${id}: ${reason}`);
        await sheet().getByRole('button', { name: 'Vazgeç', exact: true }).click();
      } else accepted = { id, name, share };
    }
    if (accepted) break;
  }
  if (!accepted) throw new Error(`Kiralama kabul eden oyuncu bulunamadı: ${rejected.join(' | ')}`);
  const stored = await waitForSave((blob) => blob?.loans?.some((loan) => loan.playerId === accepted.id));
  const loan = stored.loans.find((item) => item.playerId === accepted.id);
  const patch = stored.playerPatch[accepted.id];
  check('Açık onay gerçek kiralamayı bir kez, gösterilen ücret payı ve asıl maaşla kaydeder', stored.loans.filter((item) => item.playerId === accepted.id).length === 1 && loan.fromClub !== stored.career.clubId && loan.toClub === stored.career.clubId && Number.isFinite(loan.parentWage) && accepted.share === Math.max(1, Math.round(loan.parentWage / 2)) && patch?.wage === accepted.share && stored.playerClub[accepted.id] === stored.career.clubId && stored.inbox.some((item) => item.body.includes(accepted.name) && item.body.includes(`₺${accepted.share}B/ay`) && item.body.includes('emekli olmazsa')), JSON.stringify({ accepted, parentWage: loan.parentWage, rejected: rejected.length }));
  check('Kiralama bonservis veya transfer bütçesinden para düşürmez', JSON.stringify(stored.budget) === JSON.stringify(baseline.budget));
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: /Devam Et —/ }).click();
  const afterNotice = page.getByRole('button', { name: 'Anladım', exact: true });
  if (await afterNotice.count()) await afterNotice.click();
  await nav('Kadro').click();
  const ownRow = page.locator(`[data-squad-player-id="${accepted.id}"]`);
  await ownRow.waitFor();
  const reopened = await readSave();
  check('Yeniden açılan gerçek kariyerde kiralık oyuncu kadrodadır ve aynı kayıt korunur', await ownRow.count() === 1 && reopened.playerClub[accepted.id] === reopened.career.clubId && reopened.loans.some((item) => item.playerId === accepted.id && item.parentWage === loan.parentWage) && reopened.playerPatch[accepted.id].wage === accepted.share);
  await ownRow.click();
  const quickProfile = page.getByRole('dialog', { name: 'Açılır panel' });
  await quickProfile.waitFor();
  check('Kiralık oyuncunun gerçek kadro profilinde tekrar kiraya verme seçeneği yoktur', (await ownRow.innerText()).includes('KİRALIK') && (await quickProfile.innerText()).includes(accepted.name) && await quickProfile.getByRole('button', { name: /Kiraya Ver/ }).count() === 0 && !(await quickProfile.innerText()).includes('Kiraya verilirse'));
  await quickProfile.getByRole('button', { name: 'Kapat', exact: true }).click();
  const ownedRow = page.locator(`[data-squad-player-id]:not([data-squad-player-id="${accepted.id}"])`).first();
  await ownedRow.click(); await quickProfile.waitFor();
  const ownedProfileText = await quickProfile.innerText();
  const disclosedWage = ownedProfileText.match(/Kiraya verilirse ₺(\d+)B\/ay maaşı kiralayan kulüp karşılar/)?.[1];
  check('Gerçek kadro hızlı profili dış kiralamanın maaş, sözleşme ve emeklilik koşullarını gösterir', !!disclosedWage && ownedProfileText.includes('sözleşmesi biterse serbest kalır') && ownedProfileText.includes('emekli olmazsa') && await quickProfile.getByRole('button', { name: /Kiraya Ver/ }).count() === 1);
  await quickProfile.getByRole('button', { name: 'Sözleşmeyi İncele', exact: true }).click();
  const fullProfile = page.getByRole('dialog', { name: /tam profili$/ });
  await fullProfile.waitFor();
  const fullWage = await fullProfile.getByText('Aylık maaş', { exact: true }).locator('..').innerText();
  check('Kiralama açıklamasındaki maaş aynı oyuncunun tam profilindeki gerçek maaşla eşleşir', !!disclosedWage && fullWage.includes(`₺${disclosedWage}B`), fullWage.replace(/\s+/g, ' '));
  await page.keyboard.press('Escape'); await fullProfile.waitFor({ state: 'hidden' });
  for (const size of [
    { label: '320×568', width: 320, height: 568, safe: { top: 20, right: 0, bottom: 24, left: 0 } },
    { label: '390×844', width: 390, height: 844, safe: { top: 47, right: 6, bottom: 34, left: 6 } },
    { label: '750×342', width: 750, height: 342, safe: { top: 8, right: 47, bottom: 21, left: 47 } },
  ]) {
    await page.setViewportSize({ width: size.width, height: size.height });
    await setInsets(size.safe);
    const plan = page.getByTestId('squad-planning').getByRole('button').first();
    await plan.click();
    const expanded = await plan.getAttribute('aria-expanded') === 'true';
    // Real pointer click, not force: the row must be scrollable above navigation.
    await ownRow.click(); await quickProfile.waitFor();
    const rowBounds = await ownRow.evaluate((node) => {
      const row = node.getBoundingClientRect();
      const header = document.querySelector('header').getBoundingClientRect();
      const nav = document.querySelector('nav[aria-label="Ana gezinme"]').getBoundingClientRect();
      return { top: row.top, bottom: row.bottom, headerBottom: header.bottom, navTop: nav.top, ok: row.top >= header.bottom - 1 && row.bottom <= nav.top + 1 };
    });
    check(`${size.label}: kadro planı açıkken oyuncuya kaydırıp gerçek profilini açmak mümkün`, expanded && rowBounds.ok && (await quickProfile.innerText()).includes(accepted.name), JSON.stringify(rowBounds));
    await quickProfile.getByRole('button', { name: 'Kapat', exact: true }).click();
    await plan.click();
    check(`${size.label}: kadro planı yeniden kapanır`, await plan.getAttribute('aria-expanded') === 'false');
  }
  await page.setViewportSize({ width: 320, height: 568 });
  await setInsets({ top: 20, right: 0, bottom: 24, left: 0 });
  const rotation = page.getByTestId('rotation-desk').getByRole('button').first();
  await rotation.click();
  await ownRow.click(); await quickProfile.waitFor();
  check('320×568: rotasyon masası açıkken de oyuncu profili açılır', await rotation.getAttribute('aria-expanded') === 'true' && (await quickProfile.innerText()).includes(accepted.name));
  await quickProfile.getByRole('button', { name: 'Kapat', exact: true }).click();
  await rotation.click();
  check('Üretim kiralama akışında yakalanmamış tarayıcı hatası yok', errors.length === 0, errors.join(' | '));
} catch (error) {
  failed++; console.error(`❌ Kiralık tarayıcı testi: ${error?.stack ?? error}`);
  const layout = await page.evaluate(() => {
    const chain = [];
    for (let node = document.querySelector('[data-testid="loan-open"]'); node; node = node.parentElement) {
      const r = node.getBoundingClientRect(), style = getComputedStyle(node);
      chain.push({ tag: node.tagName, className: String(node.className), top: r.top, bottom: r.bottom, scrollTop: node.scrollTop, clientHeight: node.clientHeight, scrollHeight: node.scrollHeight, overflowY: style.overflowY });
    }
    const nav = document.querySelector('nav[aria-label="Ana gezinme"]')?.getBoundingClientRect();
    return { windowScroll: [scrollX, scrollY], nav: nav && { top: nav.top, bottom: nav.bottom }, chain };
  }).catch(() => null);
  console.error('Yerleşim tanısı:', JSON.stringify(layout));
  if (shots) await page.screenshot({ path: `${shots}/loan-failure.png`, animations: 'disabled' }).catch(() => {});
}
finally {
  await context.close(); await browser.close();
  await new Promise((resolve, reject) => server.httpServer.close((error) => error ? reject(error) : resolve()));
}
console.log(`\n${passed}/${passed + failed} kiralık Chromium kontrolü geçti.`);
if (failed) process.exitCode = 1;
