// Isolated synthetic old-save fixture in Chromium. Exercises the real UI,
// IndexedDB, season closure and archived scores; never touches a user save.
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const base = process.env.HM26_BASE_URL ?? 'http://127.0.0.1:4173';
const executablePath = process.env.HM26_CHROMIUM;
const launchOptions = executablePath ? { executablePath, headless: true, args: ['--no-sandbox', '--single-process', '--no-zygote', '--disable-gpu', '--disable-dev-shm-usage'] } : { headless: true };
let passed = 0, failed = 0;
const check = (name, ok, detail = '') => { if (ok) passed++; else failed++; console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ` | ${detail}` : ''}`); };
const read = (page) => page.evaluate(async () => {
  const db = await new Promise((resolve, reject) => { const req = indexedDB.open('manager26', 1); req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); });
  try { return await new Promise((resolve, reject) => { const req = db.transaction('saves').objectStore('saves').get(1); req.onsuccess = () => resolve(req.result ?? null); req.onerror = () => reject(req.error); }); }
  finally { db.close(); }
});
const waitSave = async (page, predicate) => {
  const until = Date.now() + 12_000;
  while (Date.now() < until) { const record = await read(page); if (predicate(record)) return record; await page.waitForTimeout(100); }
  throw new Error('Beklenen IndexedDB kaydı zamanında oluşmadı');
};
const notice = async (page) => { await page.getByRole('button', { name: 'Anladım' }).first().click({ timeout: 2000 }).catch(() => {}); };
const resume = async (page) => { await page.getByRole('button', { name: /Devam Et/ }).first().click(); await notice(page); };
const nav = (page, label) => page.locator('nav[aria-label="Ana gezinme"] button', { hasText: label });
const goCup = async (page) => {
  await nav(page, 'Daha').click();
  await page.getByRole('dialog', { name: 'Kulüp ve kariyer' }).getByRole('button', { name: 'Müsabakalar', exact: true }).click();
  await page.getByRole('button', { name: 'Eleme', exact: true }).click();
};
const screenshot = async (page, name) => {
  if (!process.env.HM26_SCREENSHOTS) return;
  mkdirSync(process.env.HM26_SCREENSHOTS, { recursive: true });
  await page.screenshot({ path: `${process.env.HM26_SCREENSHOTS}/${name}.png` });
};
const layout = (page) => page.evaluate(() => ({ width: document.documentElement.clientWidth, scroll: document.documentElement.scrollWidth,
  dialogs: [...document.querySelectorAll('[role="dialog"]')].map((dialog) => {
    const box = dialog.querySelector('.m26-sheet')?.getBoundingClientRect();
    return box ? { left: box.left, right: box.right } : null;
  }).filter(Boolean) }));
// Enter the startup page before the IDB edit so the previous provider cannot
// write over the test fixture. The monotonic metadata revision is also bumped.
const makeConflict = (page) => page.evaluate(async () => {
  const db = await new Promise((resolve, reject) => { const req = indexedDB.open('manager26', 1); req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); });
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('saves', 'readwrite'), store = tx.objectStore('saves'), req = store.get(1);
      let result;
      req.onsuccess = () => {
        try {
          const record = req.result, b = record?.blob;
          if (!b || !record.meta?.updatedAt) throw new Error('Başlangıç kaydı yok');
          const ids = Object.values(b.cup.groups).flat();
          if (ids.length < 4) throw new Error('Grup kurası yok');
          const played = (fixture) => ({ ...fixture, played: true, hg: fixture.hg ?? 1, ag: fixture.ag ?? 0 });
          b.career.day = 299; b.career.week = Math.ceil(299 / 7); b.day = 299; record.meta.day = 299;
          b.fixtures = b.fixtures.map(played); b.friendlies = b.friendlies.map(played); b.cup.fixtures = b.cup.fixtures.map(played);
          b.cup.rounds = [{ name: 'Yarı Final', day: 265, played: true, ties: [
            { id: 'old-semi-a', homeId: ids[0], awayId: ids[1], hg: 2, ag: 1, winner: ids[0] },
            { id: 'old-semi-b', homeId: ids[2], awayId: ids[0], hg: 1, ag: 3, winner: ids[0] },
          ] }];
          delete b.cup.champion;
          b.international.cups = b.international.cups.map((cup) => ({ ...cup, champion: ids[1], fixtures: cup.fixtures.map(played),
            rounds: [{ name: 'Final', day: 279, played: true, ties: [{ id: `${cup.id}-test-final`, homeId: ids[1], awayId: ids[2], hg: 1, ag: 0, winner: ids[1] }] }] }));
          b.career.pendingCultureIssue = undefined;
          result = { cup: JSON.stringify(b.cup), trophies: JSON.stringify(b.career.trophyCabinet ?? []), season: b.seasonNo };
          record.meta.updatedAt = Math.max(Date.now(), record.meta.updatedAt + 1); store.put(record);
        } catch (error) { reject(error); tx.abort(); }
      };
      tx.oncomplete = () => resolve(result); tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error ?? new Error('Fixture işlemi iptal'));
    });
  } finally { db.close(); }
});

for (const [width, theme] of [[320, 'light'], [390, 'dark']]) {
  const browser = await chromium.launch(launchOptions);
  const context = await browser.newContext({ viewport: { width, height: width === 320 ? 720 : 844 }, locale: 'tr', reducedMotion: 'reduce' });
  const page = await context.newPage(), errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addInitScript((preference) => { localStorage.setItem('manager26-theme', preference); localStorage.setItem('m26_audio', JSON.stringify({ master: 0, fx: 0, crowd: 0, music: 0 })); }, theme);
  try {
    await page.goto(base, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: /Başla|Kayıt Yuvaları/ }).first().click();
    await page.getByText('Yeni Kariyer — Yuva 1').first().click();
    await page.locator('input').first().fill(`Kupa Kurtarma ${width}`);
    await page.getByText('Eski Futbolcu').first().click();
    for (let i = 0; i < 6 && !(await page.getByText('Denizli Yeşilova').count()); i++) await page.getByRole('button', { name: 'Devam', exact: true }).first().click();
    await page.getByText('Denizli Yeşilova').first().click();
    await page.getByRole('button', { name: /Kulüp Brifingine Git/ }).click();
    await page.getByRole('button', { name: /Kariyeri Başlat/ }).click(); await notice(page);
    await waitSave(page, (record) => !!record?.blob);
    await page.goto(base, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: /Devam Et/ }).first().waitFor();
    const fixture = await makeConflict(page);
    await page.reload({ waitUntil: 'networkidle' }); await resume(page); await goCup(page);
    const review = page.getByRole('button', { name: 'İptal seçeneğini incele' });
    check(`${width}px ${theme}: eski çelişki ve seçenek görünür`, await page.getByRole('alert').filter({ hasText: 'aynı kulüp' }).isVisible() && await review.isVisible());
    await review.click();
    let dialog = page.getByRole('dialog', { name: 'Miras Kupası iptal edilsin mi?' });
    const warning = await dialog.innerText();
    check(`${width}px: onay öncesi kupa/lig sırası/yedek etkisi açıklanır`, /şampiyon ve finalist belirlenmeden/.test(warning) && /lig sırasından/.test(warning) && /Yedekleme/.test(warning));
    const bounds = await layout(page);
    check(`${width}px ${theme}: onay paneli ve sayfa yatay taşmaz`, bounds.scroll <= bounds.width && bounds.dialogs.every((box) => box.left >= -1 && box.right <= bounds.width + 1), JSON.stringify(bounds));
    await screenshot(page, `confirm-${width}-${theme}`);
    await dialog.getByRole('button', { name: 'Vazgeç' }).click();
    const afterBack = await read(page);
    check(`${width}px: Vazgeç kayıtlı kupayı değiştirmez`, JSON.stringify(afterBack.blob.cup) === fixture.cup && !afterBack.blob.inbox.some((item) => item.id === 'miras-cup-cancelled-1'));
    await review.focus(); await page.keyboard.press('Enter');
    dialog = page.getByRole('dialog', { name: 'Miras Kupası iptal edilsin mi?' }); await dialog.waitFor();
    await page.keyboard.press('Escape');
    check(`${width}px: Escape onay vermez`, await dialog.isHidden() && !(await read(page)).blob.inbox.some((item) => item.id === 'miras-cup-cancelled-1'));
    await review.click(); dialog = page.getByRole('dialog', { name: 'Miras Kupası iptal edilsin mi?' });
    await dialog.getByRole('button', { name: 'Kupayı İptal Et ve Devam Et' }).click();
    const saved = await waitSave(page, (record) => record?.blob?.inbox?.some((item) => item.id === 'miras-cup-cancelled-1'));
    const message = saved.blob.inbox.find((item) => item.id === 'miras-cup-cancelled-1');
    const archived = JSON.parse(message.body.split('\n\n[HM26_MIRAS_KUPASI_ARSIVI_V1]\n')[1]);
    check(`${width}px: yalnız onay v5 kayda tam kupayı arşivler; skor ve şampiyon değişmez`, saved.blob.version === 5
      && JSON.stringify(saved.blob.cup) === fixture.cup && JSON.stringify(archived) === fixture.cup && !saved.blob.cup.champion
      && saved.blob.inbox.filter((item) => item.id === message.id).length === 1);
    check(`${width}px: iptal durumu görünür ve tekrar düğmesi yok`, await page.getByRole('status').filter({ hasText: 'Miras Kupası onayınla iptal edildi' }).isVisible() && await review.count() === 0);
    await page.reload({ waitUntil: 'networkidle' }); await resume(page); await goCup(page);
    check(`${width}px: yeniden yüklemede iptal/sonuç korunur`, await page.getByRole('status').filter({ hasText: 'Miras Kupası onayınla iptal edildi' }).isVisible()
      && JSON.stringify((await read(page)).blob.cup) === fixture.cup && await review.count() === 0);
    if (process.env.HM26_OFFLINE === '1') {
      // Only enable this for a production build: wait for the installed shell,
      // then continue the same confirmed career with the network disconnected.
      await page.evaluate(() => Promise.race([
        navigator.serviceWorker.ready,
        new Promise((_, reject) => setTimeout(() => reject(new Error('Service worker 30 saniyede hazır olmadı')), 30_000)),
      ]));
      if (!await page.evaluate(() => !!navigator.serviceWorker.controller)) {
        await page.reload({ waitUntil: 'networkidle' }); await resume(page); await goCup(page);
      }
      check(`${width}px: üretim kabuğu etkin service worker tarafından yönetiliyor`, await page.evaluate(() => !!navigator.serviceWorker.controller));
      await context.setOffline(true);
      await page.reload({ waitUntil: 'load' }); await resume(page); await goCup(page);
      check(`${width}px: iptal ve özgün kupa çevrimdışı yeniden açılır`, await page.getByRole('status').filter({ hasText: 'Miras Kupası onayınla iptal edildi' }).isVisible()
        && JSON.stringify((await read(page)).blob.cup) === fixture.cup && await review.count() === 0);
    }
    await nav(page, 'Merkez').click();
    await page.getByRole('button', { name: /Sonraki Gün/ }).click();
    // The summary waits until the full-screen finale has been dismissed.
    // Exercise actual keyboard navigation, not merely pointer access.
    const summary = page.getByRole('dialog', { name: 'Gün Sonu Özeti' });
    const finale = page.getByRole('dialog', { name: 'Sezon Sonu' }); await finale.waitFor();
    check(`${width}px: sezon finali sırasında alttaki gün özeti klavye odağını kilitlemez`, !await summary.isVisible());
    await page.waitForFunction(() => document.querySelector('[aria-label="Sezon Sonu"]')?.contains(document.activeElement));
    const doneButton = finale.getByRole('button', { name: 'Kariyere Dön' });
    await doneButton.focus();
    check(`${width}px: sezon finalinin devam düğmesi klavyeyle odaklanabilir`, await doneButton.evaluate((button) => document.activeElement === button));
    await page.keyboard.press('Tab');
    check(`${width}px: Tab final içinde başa döner`, await finale.getByRole('region', { name: 'Sezon sonuçları' }).evaluate((region) => document.activeElement === region));
    await page.keyboard.press('Shift+Tab');
    check(`${width}px: Shift+Tab final düğmesine döner`, await doneButton.evaluate((button) => document.activeElement === button));
    await page.keyboard.press('Escape');
    check(`${width}px: Escape finali kullanıcı onayı olmadan kapatmaz`, await finale.isVisible());
    const end = await waitSave(page, (record) => record?.blob?.seasonNo === 2);
    check(`${width}px: yeni sezon şampiyon/finalist/kupa uydurmadan ve arşivle kaydedilir`, end.blob.seasonFinale?.cupWinnerId === null
      && end.blob.seasonFinale?.cupWon === false && end.blob.seasonFinale?.cup === 'İptal edildi'
      && JSON.stringify(end.blob.career.trophyCabinet ?? []) === fixture.trophies
      && end.blob.international.cups.flatMap((cup) => cup.qualifiers).every((row) => !/Miras Cup holder|Miras Cup finalist/.test(row.route))
      && JSON.stringify(JSON.parse(end.blob.inbox.find((item) => item.id === message.id).body.split('\n\n[HM26_MIRAS_KUPASI_ARSIVI_V1]\n')[1])) === fixture.cup);
    await page.keyboard.press('Enter');
    await summary.waitFor();
    await page.waitForFunction(() => [...document.querySelectorAll('[role="dialog"]')].some((dialog) => dialog.textContent?.includes('Gün Sonu Özeti') && dialog.contains(document.activeElement)));
    check(`${width}px: finalden sonra gün özeti odağı alır ve şampiyonsuz kapanışı açıklar`, /şampiyon ve finalist belirlenmedi/.test(await summary.innerText()));
    await summary.getByRole('button', { name: 'Tamam' }).focus();
    await page.keyboard.press('Enter');
    check(`${width}px: gün özeti klavyeyle kapatılır`, await summary.isHidden());
    await page.getByRole('button', { name: /Gelen kutusu/ }).click();
    await page.getByRole('button').filter({ hasText: '2026–27 Miras Kupası iptal edildi' }).first().click();
    const inboxDialog = page.getByRole('dialog', { name: '2026–27 Miras Kupası iptal edildi' });
    const archive = inboxDialog.getByTestId('cancelled-cup-archive');
    await archive.locator('summary').click();
    const archiveText = await archive.innerText(), box = await layout(page);
    check(`${width}px: sezon sonrası arşiv grup ve yarı final skor/günlerini gösterir, ham JSON gizli`, /Grup maçları/.test(archiveText)
      && /Yarı Final · 265\. gün/.test(archiveText) && /2–1/.test(archiveText) && /1–3/.test(archiveText)
      && !(await inboxDialog.innerText()).includes('HM26_MIRAS_KUPASI_ARSIVI'));
    check(`${width}px ${theme}: arşiv paneli yatay taşmaz`, box.scroll <= box.width && box.dialogs.every((item) => item.left >= -1 && item.right <= box.width + 1), JSON.stringify(box));
    await screenshot(page, `archive-${width}-${theme}`);
    if (process.env.HM26_OFFLINE === '1') {
      await waitSave(page, (record) => record?.blob?.seasonNo === 2 && record.blob.seasonFinale === null
        && record.blob.inbox.some((item) => item.id === message.id));
      await page.reload({ waitUntil: 'load' }); await resume(page);
      await page.getByRole('button', { name: /Gelen kutusu/ }).click();
      await page.getByRole('button').filter({ hasText: '2026–27 Miras Kupası iptal edildi' }).first().click();
      const offlineArchive = page.getByRole('dialog', { name: '2026–27 Miras Kupası iptal edildi' }).getByTestId('cancelled-cup-archive');
      await offlineArchive.locator('summary').click();
      check(`${width}px: çevrimdışı sezon kaydı ve eski skor arşivi yeniden açılır`, (await read(page)).blob.seasonNo === 2
        && /Yarı Final · 265\. gün/.test(await offlineArchive.innerText()) && /2–1/.test(await offlineArchive.innerText()));
    }
    check(`${width}px: tarayıcıda işlenmemiş JS hatası yok`, errors.length === 0, errors.join(' | '));
  } catch (error) { failed++; console.error(`❌ ${width}px ${theme}:`, error); }
  finally { await context.close(); await browser.close(); }
}
console.log(`DOMESTIC-CUP-BROWSER: ${passed}/${passed + failed} geçti`);
if (failed) process.exitCode = 1;
