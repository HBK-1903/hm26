// Production Chromium: new planning, stadium and career-opportunity screens.
// Each viewport uses an isolated IndexedDB. Only the waiting time and the
// league table/reports are controlled fixtures; clicks and saves are real.
import { chromium } from 'playwright';
import { preview } from 'vite';

const executablePath = process.env.HM26_CHROMIUM;
const widths = process.env.HM26_VIEWPORT_WIDTH ? [Number(process.env.HM26_VIEWPORT_WIDTH)] : [320, 390];
let passed = 0, failed = 0;
const check = (name, condition, detail = '') => { condition ? passed++ : failed++; console.log(`${condition ? '✅' : '❌'} ${name}${detail ? ` | ${detail}` : ''}`); };

for (const width of widths) {
  // A dedicated production origin can actually be shut down for the offline
  // phase, without disrupting the shared QA preview used by other suites.
  const server = await preview({ preview: { host: '127.0.0.1', port: 0, strictPort: true }, logLevel: 'silent' });
  const base = `http://127.0.0.1:${server.httpServer.address().port}`;
  let originOpen = true;
  const stopOrigin = async () => {
    if (!originOpen) return;
    originOpen = false;
    await new Promise((resolve, reject) => {
      server.httpServer.close((error) => error ? reject(error) : resolve());
      server.httpServer.closeAllConnections?.();
    });
  };
  // In constrained Chromium runtimes closing the final context may terminate a
  // single-process browser. Give each isolated viewport its own browser.
  const browser = await chromium.launch(executablePath ? { executablePath, headless: true, args: ['--no-sandbox', '--single-process', '--no-zygote', '--disable-gpu', '--disable-dev-shm-usage'] } : {});
  const context = await browser.newContext({ viewport: { width, height: width === 320 ? 720 : 844 }, locale: 'tr', reducedMotion: 'reduce' });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const nav = (name) => page.locator('nav[aria-label="Ana gezinme"]').getByRole('button', { name, exact: true });
  const read = () => page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => { const r = indexedDB.open('manager26', 1); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
    const data = await new Promise((resolve, reject) => { const r = db.transaction('saves').objectStore('saves').get(1); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
    db.close(); return data ?? null;
  });
  const waitForSave = async (predicate) => {
    const deadline = Date.now() + 12_000;
    while (Date.now() < deadline) { const record = await read(); if (predicate(record?.blob)) return record.blob; await page.waitForTimeout(100); }
    throw new Error('Beklenen IndexedDB kaydı oluşmadı');
  };
  const noOverflow = async (label) => {
    const size = await page.evaluate(() => ({ width: document.documentElement.clientWidth, scroll: document.documentElement.scrollWidth }));
    check(`${width}px ${label}: yatay taşma yok`, size.scroll <= size.width, `${size.scroll}/${size.width}`);
  };
  const notice = async () => page.getByRole('button', { name: 'Anladım' }).first().click({ timeout: 1800 }).catch(() => {});
  const resume = async () => { await page.getByRole('button', { name: /Devam Et/ }).first().click(); await notice(); };
  const goClub = async () => { await nav('Daha').click(); await page.getByRole('dialog', { name: 'Kulüp ve kariyer' }).getByRole('button', { name: 'Kulüp', exact: true }).click(); };
  const gotoMenu = async () => { await page.goto(base, { waitUntil: 'networkidle' }); await page.getByRole('button', { name: /Devam Et/ }).first().waitFor(); };
  const editSave = async (phase) => page.evaluate(async (phaseName) => {
    const db = await new Promise((resolve, reject) => { const r = indexedDB.open('manager26', 1); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
    const record = await new Promise((resolve, reject) => { const r = db.transaction('saves').objectStore('saves').get(1); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
    const b = record.blob;
    if (phaseName === 'project') {
      if (b.career.pending.activeProject?.kind !== 'stadium') throw new Error('Stadyum projesi kaydedilmemiş');
      b.career.pending.activeProject.daysLeft = 1;
    } else {
      b.career.day = 80; b.career.week = 12; b.career.boardConfidence = 70; b.day = 80;
      const id = b.career.clubId;
      b.table.gecit = b.table.gecit.map((row) => ({ ...row, p: 5, pts: row.clubId === id ? 15 : 3, gf: row.clubId === id ? 9 : 2, ga: row.clubId === id ? 1 : 5 })).sort((a, c) => c.pts - a.pts);
      b.matchReports = [27, 34, 41, 48, 55].map((day, i) => ({ id: `browser-evidence-${i}`, seasonNo: 1, day, comp: 'lig', homeId: id, awayId: 'manisa_spil', hg: 1, ag: 0, xgHome: 1, xgAway: 0.5, playerRows: {}, playerClubIds: {} }));
      b.fixtures = b.fixtures.map((f) => f.day <= 80 ? { ...f, played: true, hg: 1, ag: 0 } : f);
      b.friendlies = b.friendlies.map((f) => ({ ...f, played: true, hg: 1, ag: 0 }));
      b.cup.fixtures = b.cup.fixtures.map((f) => f.day <= 80 ? { ...f, played: true, hg: 1, ag: 0 } : f);
    }
    await new Promise((resolve, reject) => { const tx = db.transaction('saves', 'readwrite'); tx.objectStore('saves').put(record); tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); });
    db.close();
  }, phase);

  try {
    await page.goto(base, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: /Başla|Kayıt Yuvaları/ }).first().click();
    await page.getByText('Yeni Kariyer — Yuva 1').first().click();
    await page.locator('input').first().fill(`Tarayıcı Testi ${width}`);
    await page.getByText('Eski Futbolcu').first().click();
    for (let i = 0; i < 6 && !(await page.getByText('Denizli Yeşilova').count()); i++) await page.getByRole('button', { name: 'Devam', exact: true }).first().click();
    await page.getByText('Denizli Yeşilova').first().click();
    await page.getByRole('button', { name: /Kulüp Brifingine Git/ }).click();
    await page.getByRole('button', { name: /Kariyeri Başlat/ }).click();
    await notice();
    await waitForSave((blob) => blob?.career?.clubId === 'denizli_yesilova');
    check(`${width}px yeni kariyerde kanıtsız iş fırsatı sunulmaz`, await page.getByTestId('career-pulse').isVisible() && await page.getByRole('button', { name: /Fırsatları incele/ }).isDisabled());
    await noOverflow('Merkez');

    await nav('Kadro').click();
    const plan = page.getByTestId('squad-planning');
    const planButton = plan.locator('button').first();
    await planButton.focus(); await planButton.press('Enter');
    check(`${width}px kadro planı klavyeyle açılır ve gerçek mevki hedeflerini gösterir`, await planButton.getAttribute('aria-expanded') === 'true' && (await plan.locator('[data-need]').count()) > 0 && await plan.getByText(/İkinci mevkiler gruplar arasında çakışabilir/).isVisible());
    await noOverflow('kadro planı');
    await plan.getByRole('button', { name: /Gerekçeli piyasa önerilerine git/ }).click();
    await page.getByTestId('market-needs').waitFor();
    await page.getByTestId('market-player').first().waitFor();
    check(`${width}px piyasa kartlarında gerekçeli model değeri görünür`, await page.getByTestId('market-needs').isVisible() && (await page.getByTestId('market-player').count()) > 0 && await page.getByTestId('market-player').first().getByText(/Model değer/).isVisible());
    await noOverflow('piyasa');

    await goClub();
    await page.getByRole('button', { name: 'Tesisler', exact: true }).click();
    const stadiumCard = page.getByText('Stadyum', { exact: true }).locator('xpath=ancestor::div[.//button[normalize-space()="Proje"]][1]');
    check(`${width}px özgün kapasite ve bilet modeli görünür`, (await stadiumCard.innerText()).includes('14.000 koltuk') && (await stadiumCard.innerText()).includes('model bilet geliri'));
    await stadiumCard.getByRole('button', { name: 'Proje', exact: true }).click();
    const projectDialog = page.getByRole('dialog', { name: 'Stadyum Proje Onayı' });
    check(`${width}px stadyum onayı gerçek maliyet ve kapasite etkisini açıklar`, (await projectDialog.innerText()).includes('14.000 → 17.500') && (await projectDialog.innerText()).includes('%65 doluluk'));
    await noOverflow('stadyum onayı');
    await projectDialog.getByRole('button', { name: 'Başlatmayı Onayla' }).click();
    const started = await waitForSave((blob) => blob?.career?.pending?.activeProject?.kind === 'stadium');
    check(`${width}px stadyum projesi otomatik ve tek ücretle kaydedilir`, started.career.pending.activeProject.daysLeft > 1 && started.budget.tb < 10);

    // Accelerate only the remaining days; completion uses the real UI action.
    await gotoMenu(); await editSave('project'); await page.reload({ waitUntil: 'networkidle' }); await resume();
    await page.getByRole('button', { name: /Sonraki Gün/ }).click();
    check(`${width}px bir günlük kontrollü proje kullanıcı günü ilerletince tamamlanır`, await page.getByRole('dialog', { name: 'Gün Sonu Özeti' }).getByText(/Stadyum.*tamamlandı|tamamlandı.*Stadyum/i).isVisible());
    await page.getByRole('dialog', { name: 'Gün Sonu Özeti' }).getByRole('button', { name: 'Tamam' }).click();
    await waitForSave((blob) => blob?.career?.clubDevelopments?.denizli_yesilova?.stadiumUpgrades === 1 && !blob.career.pending.activeProject);
    await gotoMenu(); await resume(); await goClub();
    await page.getByRole('button', { name: 'Tesisler', exact: true }).click();
    check(`${width}px yeniden açılan kulüpte kapasite kalıcıdır`, await page.getByText(/17\.500 koltuk/).isVisible());
    await noOverflow('tesisler');

    // Controlled table/archive creates a career-eligible state; UI confirmation,
    // asset handover, automatic save and timeline remain production code.
    await gotoMenu(); await editSave('career'); await page.reload({ waitUntil: 'networkidle' }); await resume();
    await page.getByRole('button', { name: /Fırsatları incele/ }).click();
    const opportunities = page.getByTestId('career-opportunities');
    const first = opportunities.locator('[data-job-club]').first();
    const targetId = await first.getAttribute('data-job-club');
    const targetName = (await first.innerText()).split('\n')[0];
    check(`${width}px fırsatlar kaynaklarını ve simülasyon sınırını belirtir`, (await opportunities.innerText()).includes('görüşme sonucu simüle edilmez') && (await opportunities.locator('[data-job-club]').count()) === 3);
    await noOverflow('kariyer fırsatları');
    await first.getByRole('button', { name: 'Bu görevi değerlendir' }).click();
    check(`${width}px görev değişimi ayrı onay bekler ve varlık devrini açıklar`, await page.getByTestId('career-job-confirm').isVisible() && (await page.getByTestId('career-job-confirm').innerText()).includes('devam eden projesi') && (await read()).blob.career.clubId === 'denizli_yesilova');
    await page.getByRole('button', { name: 'Vazgeç', exact: true }).click();
    check(`${width}px vazgeçme görevi değiştirmez`, (await read()).blob.career.clubId === 'denizli_yesilova');
    await opportunities.locator(`[data-job-club="${targetId}"]`).getByRole('button', { name: 'Bu görevi değerlendir' }).click();
    await page.getByRole('button', { name: 'Görevi kabul et' }).click();
    const moved = await waitForSave((blob) => blob?.career?.clubId === targetId && blob.career.jobCooldownDays === 30);
    check(`${width}px onaylanan görev ve önceki stadyum kalıcı kayda geçer`, moved.career.clubDevelopments?.denizli_yesilova?.stadiumUpgrades === 1 && moved.inbox.some((m) => m.id === `job-v1:1:80:${targetId}`));
    await gotoMenu(); await resume();
    await nav('Daha').click();
    await page.getByRole('dialog', { name: 'Kulüp ve kariyer' }).getByRole('button', { name: 'Kariyer Profili' }).click();
    const story = page.getByTestId('career-timeline');
    const job = story.locator('[data-moment-kind="job"]');
    await story.waitFor(); await job.first().waitFor();
    check(`${width}px yeniden açılan kariyer hikâyesi gerçek görev kaydını gösterir`, await job.count() === 1 && (await job.innerText()).includes(targetName));
    await noOverflow('kariyer hikâyesi');

    // The production service worker must have installed before the network is
    // removed. Resume the real saved career and make a durable offline update.
    await page.waitForFunction(() => !!navigator.serviceWorker?.controller, null, { timeout: 15000 });
    await context.setOffline(true);
    const offlineBeforeReload = await page.evaluate(() => !navigator.onLine);
    await stopOrigin(); // no network fallback, even if Chromium resets emulation on navigation
    const reloadOffline = async () => {
      await page.reload({ waitUntil: 'domcontentloaded' });
      // Some headless runtimes lose their network-emulation state on reload.
      // The origin remains stopped throughout this reapplication.
      await context.setOffline(false); await context.setOffline(true);
    };
    await reloadOffline();
    const offlineProbe = await page.evaluate(async () => {
      try { await fetch(`/uncached-offline-probe-${Date.now()}`, { cache: 'no-store' }); return false; } catch { return true; }
    });
    check(`${width}px önbellekteki uygulama sunucu kapalıyken çevrimdışı yenilemede açılır`, offlineBeforeReload && offlineProbe && await page.evaluate(() => !navigator.onLine && !!navigator.serviceWorker.controller));
    await resume();
    const offlineCareer = await read();
    check(`${width}px çevrimdışında görev, bekleme sayacı ve önceki kulübün stadyumu geri açılır`, offlineCareer.blob.career.clubId === targetId && offlineCareer.blob.career.jobCooldownDays === 30 && offlineCareer.blob.career.clubDevelopments?.denizli_yesilova?.stadiumUpgrades === 1);
    await nav('Kadro').click();
    await page.getByTestId('squad-planning').locator('button').first().click();
    check(`${width}px kadro planı bağlantısız da çalışır`, await page.getByTestId('squad-planning').locator('[data-need]').count() > 0 && await page.evaluate(() => !navigator.onLine));
    await nav('Merkez').click();
    await page.getByRole('button', { name: /Sonraki Gün/ }).click();
    await page.getByRole('dialog', { name: 'Gün Sonu Özeti' }).getByRole('button', { name: 'Tamam' }).click();
    const offlineDay = await waitForSave((blob) => blob?.career?.clubId === targetId && blob.career.day === 81 && blob.career.jobCooldownDays === 29);
    check(`${width}px çevrimdışı gün ilerlemesi ve bekleme sayacı IndexedDB'ye yazılır`, offlineDay.career.clubDevelopments?.denizli_yesilova?.stadiumUpgrades === 1 && await page.evaluate(() => !navigator.onLine));
    await reloadOffline(); await resume();
    check(`${width}px bağlantısız ikinci açılışta gün ve görev korunur`, (await read()).blob.career.day === 81 && (await read()).blob.career.clubId === targetId && await page.evaluate(() => !navigator.onLine));
    check(`${width}px yakalanmamış tarayıcı hatası yok`, errors.length === 0, errors.join(' | '));
  } catch (error) { failed++; console.error(`${width}px test hatası:`, error?.stack || error); }
  finally { await context.close(); await browser.close(); await stopOrigin(); }
}
console.log(`\nCLUB-CAREER-PLANNING BROWSER: ${passed}/${passed + failed} geçti (${widths.map((width) => `${width}px`).join(' + ')})`);
process.exit(failed ? 1 : 0);
