// Production Chromium, isolated synthetic saves: real new-career finance,
// adjusted-cap signing, transfer-to-wage transaction, monthly posting and offline reload.
// A separate flow imports the unmodified historical v2 fixture.
import { chromium } from 'playwright';
import { readFileSync, mkdirSync } from 'node:fs';

const base = process.env.HM26_BASE_URL ?? 'http://127.0.0.1:4173';
const executablePath = process.env.HM26_CHROMIUM;
const launchOptions = executablePath ? { executablePath, headless: true, args: ['--no-sandbox', '--single-process', '--no-zygote', '--disable-gpu', '--disable-dev-shm-usage'] } : { headless: true };
let passed = 0, failed = 0;
const check = (name, ok, detail = '') => { if (ok) passed++; else failed++; console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ` | ${detail}` : ''}`); };
const read = (page) => page.evaluate(async () => {
  const db = await new Promise((resolve, reject) => { const r = indexedDB.open('manager26', 1); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
  try { return await new Promise((resolve, reject) => { const r = db.transaction('saves').objectStore('saves').get(1); r.onsuccess = () => resolve(r.result ?? null); r.onerror = () => reject(r.error); }); }
  finally { db.close(); }
});
const waitSave = async (page, predicate) => {
  const until = Date.now() + 12_000;
  while (Date.now() < until) { const record = await read(page); if (predicate(record)) return record; await page.waitForTimeout(100); }
  throw new Error('Beklenen IndexedDB kaydı zamanında oluşmadı');
};
const notice = async (page) => { await page.getByRole('button', { name: 'Anladım' }).first().click({ timeout: 2000 }).catch(() => {}); };
const nav = (page, label) => page.locator('nav[aria-label="Ana gezinme"]').getByRole('button', { name: label, exact: true });
const goFinance = async (page) => {
  await nav(page, 'Daha').click();
  await page.getByRole('dialog', { name: 'Kulüp ve kariyer' }).getByRole('button', { name: 'Kulüp', exact: true }).click();
  await page.getByRole('button', { name: 'Finans', exact: true }).click();
};
const resume = async (page) => { await page.getByRole('button', { name: /Devam Et/ }).first().click(); await notice(page); };
const gotoMenu = async (page) => { await page.goto(base, { waitUntil: 'networkidle' }); await page.getByRole('button', { name: /Devam Et/ }).first().waitFor(); };
const screenshot = async (page, name) => {
  if (!process.env.HM26_SCREENSHOTS) return;
  mkdirSync(process.env.HM26_SCREENSHOTS, { recursive: true });
  await page.screenshot({ path: `${process.env.HM26_SCREENSHOTS}/${name}.png` });
};
// Only an isolated browser-owned fixture is modified. Mutation + monotonic
// revision bump are one IDB transaction, preventing an old pagehide writer
// from silently replacing the scenario with stale game state.
const patchFixture = (page, input) => page.evaluate(async ({ kind, playerId }) => {
  const db = await new Promise((resolve, reject) => { const r = indexedDB.open('manager26', 1); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
  try {
    await new Promise((resolve, reject) => {
      const tx = db.transaction('saves', 'readwrite'), store = tx.objectStore('saves'), get = store.get(1);
      get.onsuccess = () => {
        try {
          const record = get.result, b = record?.blob;
          if (!b || !Number.isFinite(record.meta?.updatedAt)) throw new Error('Sentetik kayıt/sürüm yok');
          if (kind === 'month') {
            b.career.day = 29; b.career.week = 5; b.day = 29; record.meta.day = 29;
            const played = (f) => f.day <= 29 ? { ...f, played: true, hg: f.hg ?? 0, ag: f.ag ?? 0 } : f;
            b.fixtures = b.fixtures.map(played); b.friendlies = b.friendlies.map(played); b.cup.fixtures = b.cup.fixtures.map(played);
          } else if (kind === 'overcap') {
            if (!b.playerPatch?.[playerId] || b.playerClub?.[playerId] !== b.career.clubId) throw new Error('İmzalanmış oyuncu yok');
            // Synthetic high contract and low cash exercise legacy debt and
            // the advisory reserve warning without touching a user's save.
            b.playerPatch[playerId].wage = 2000;
            b.budget.tb = 2.103;
            b.version = 3;
          } else if (kind === 'debt-ffp') {
            // Synthetic issue and fractional historical balance; no real save is touched.
            b.budget.tb = -2.250123;
            b.career.pendingCultureIssue = { id: `ffp-${b.seasonNo}`, kind: 'ffp', day: b.career.day,
              headline: 'Mali uyum incelemesi', body: 'Sentetik yüksek maaş ve negatif kasa için test incelemesi.' };
          } else throw new Error('Bilinmeyen test değişikliği');
          record.meta.updatedAt = Math.max(Date.now(), record.meta.updatedAt + 1);
          store.put(record);
        } catch (error) { reject(error); tx.abort(); }
      };
      tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error ?? new Error('IDB işlemi iptal'));
    });
  } finally { db.close(); }
}, input);
const valueB = (text, label) => {
  const match = text.match(new RegExp(`${label}:\\s*₺([0-9.]+)M`));
  if (!match) throw new Error(`Finans tutarı okunamadı: ${label}; ${text}`);
  return Math.round(Number(match[1]) * 1000);
};
const balanceM = (amount) => Math.round((amount + Number.EPSILON) * 1000) / 1000;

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
    await page.locator('input').first().fill(`Ekonomi ${width}`);
    await page.getByText('Eski Futbolcu').first().click();
    for (let i = 0; i < 6 && !(await page.getByText('Denizli Yeşilova').count()); i++) await page.getByRole('button', { name: 'Devam', exact: true }).first().click();
    await page.getByRole('button', { name: 'S3', exact: true }).click();
    await page.getByText('Mardin Dara Gücü', { exact: true }).click();
    await page.getByRole('button', { name: /Kulüp Brifingine Git/ }).click();
    check(`${width}px ${theme}: başlangıç brifinginde düzeltilmiş ₺0,320M aylık maaş tavanı`,
      await page.getByText('Aylık Maaş Tavanı', { exact: true }).isVisible() && await page.getByText('₺0.320M', { exact: true }).isVisible());
    const briefLayout = await page.evaluate(() => ({ width: document.documentElement.clientWidth, scroll: document.documentElement.scrollWidth }));
    check(`${width}px brifing yatay taşmaz`, briefLayout.scroll <= briefLayout.width, JSON.stringify(briefLayout));
    await screenshot(page, `brief-${width}-${theme}`);
    await page.getByRole('button', { name: /Kariyeri Başlat/ }).click(); await notice(page);
    const original = await waitSave(page, (entry) => entry?.blob?.career?.clubId === 'mardin_dara');
    check(`${width}px: yeni kariyerde eski ₺3M kasa değiştirilmedi`, original.blob.budget.tb === 3 && original.blob.version === 5);
    await goFinance(page);
    const card = page.getByTestId('wage-budget-card'), projection = page.getByTestId('monthly-finance-projection');
    let cardText = await card.innerText(), projectionText = await projection.innerText();
    const payrollBefore = valueB(cardText, 'Kullanılan');
    const room = 320 - payrollBefore;
    // Expected rates are deliberately independent of the built app.
    const facilityB = Object.values(original.blob.career.clubFacilities ?? { training: 2, health: 2, academy: 4, analysis: 3 }).reduce((sum, value) => sum + value * 30, 0);
    const beforeNetB = 550 - payrollBefore - facilityB;
    check(`${width}px: eski ₺0,240M tavanda taşan bordro yeni tavanda görünür ve kullanılabilir alan doğrudur`,
      payrollBefore > 240 && payrollBefore < 320 && cardText.includes('Tavan: ₺0.320M')
      && cardText.includes(`Kullanılabilir maaş alanı: ₺${(room / 1000).toFixed(3)}M/ay`), `bordro=${payrollBefore}B, alan=${room}B`);
    check(`${width}px: aylık öngörü sponsor, maaş, tesis, net ve nakit/tavan farkını gösterir`,
      projectionText.includes('+₺0.550M') && projectionText.includes(`−₺${(payrollBefore / 1000).toFixed(3)}M`)
      && projectionText.includes(`−₺${(facilityB / 1000).toFixed(3)}M`)
      && projectionText.includes(`${beforeNetB < 0 ? '−' : '+'}₺${(Math.abs(beforeNetB) / 1000).toFixed(3)}M`)
      && projectionText.includes('Maaş tavanı para değildir') && projectionText.includes('bilet, ödül ve transferler ayrı'));
    const layout = await page.evaluate(() => {
      const elements = [...document.querySelectorAll('[data-testid="wage-budget-card"], [data-testid="monthly-finance-projection"]')];
      return { width: document.documentElement.clientWidth, scroll: document.documentElement.scrollWidth,
        cards: elements.map((el) => ({ scroll: el.scrollWidth, client: el.clientWidth, left: el.getBoundingClientRect().left, right: el.getBoundingClientRect().right })) };
    });
    check(`${width}px ${theme}: finans kartları yatay taşmaz`, layout.scroll <= layout.width && layout.cards.length === 2
      && layout.cards.every((c) => c.scroll <= c.client + 1 && c.left >= 0 && c.right <= layout.width + 1), JSON.stringify(layout));
    check(`${width}px: ücret çubuğunun erişilebilir değeri gerçek orandır`,
      (await page.getByRole('progressbar', { name: 'Maaş bütçesi kullanımı' }).getAttribute('aria-valuetext')).includes(`Yüzde ${Math.round(payrollBefore / 320 * 100)}`));
    await card.scrollIntoViewIfNeeded(); await screenshot(page, `finance-${width}-${theme}`);

    // Both kinds of project describe the completion-time monthly effect;
    // opening/closing a quote must not spend cash or start a project.
    await page.getByRole('button', { name: 'Tesisler', exact: true }).click();
    const projectCard = (name) => page.locator('.bg-surface').filter({ has: page.getByText(name, { exact: true }) }).last();
    await projectCard('Antrenman Tesisi').getByRole('button', { name: 'Proje', exact: true }).click();
    const trainingDialog = page.getByRole('dialog', { name: 'Antrenman Tesisi Proje Onayı' });
    const trainingForecast = await trainingDialog.getByTestId('project-finance-forecast').innerText();
    const projectNetB = beforeNetB - 30;
    check(`${width}px: tesis onayı yeni gideri, neti ve varsayım sınırlarını açıklar`,
      trainingForecast.includes(`₺${(facilityB / 1000).toFixed(3)}M → ₺${((facilityB + 30) / 1000).toFixed(3)}M`)
      && trainingForecast.includes(`${projectNetB < 0 ? '−' : '+'}₺${(Math.abs(projectNetB) / 1000).toFixed(3)}M/ay`)
      && trainingForecast.includes('bilet, ödül, transfer') && await trainingDialog.getByRole('button', { name: 'Başlatmayı Onayla' }).isEnabled());
    const quoteLayout = await page.evaluate(() => ({ width: document.documentElement.clientWidth, scroll: document.documentElement.scrollWidth }));
    check(`${width}px ${theme}: tesis onayı yatay taşmaz`, quoteLayout.scroll <= quoteLayout.width, JSON.stringify(quoteLayout));
    await screenshot(page, `project-forecast-${width}-${theme}`);
    await trainingDialog.getByRole('button', { name: 'Kapat' }).click();
    await projectCard('Stadyum').getByRole('button', { name: 'Proje', exact: true }).click();
    const stadiumDialog = page.getByRole('dialog', { name: 'Stadyum Proje Onayı' });
    const stadiumForecast = await stadiumDialog.getByTestId('project-finance-forecast').innerText();
    check(`${width}px: stadyumun ek tesis gideri olmadığı ve yetersiz bütçe ayrı görünür`,
      stadiumForecast.includes(`₺${(facilityB / 1000).toFixed(3)}M → ₺${(facilityB / 1000).toFixed(3)}M`)
      && stadiumForecast.includes('stadyum için ek tesis gideri yok')
      && await stadiumDialog.getByRole('button', { name: 'Başlatmayı Onayla' }).isDisabled());
    await stadiumDialog.getByRole('button', { name: 'Kapat' }).click();
    check(`${width}px: iki tekliften vazgeçmek kasayı ve projeyi değiştirmez`,
      (await read(page)).blob.budget.tb === 3 && !(await read(page)).blob.career.pending.activeProject);

    await nav(page, 'Piyasa').click();
    await page.getByRole('button', { name: 'Oyuncu Ara', exact: true }).click();
    await page.locator('button[data-filter="free"]').click();
    const candidate = page.getByTestId('market-player').filter({ hasText: 'Yerli oyuncu' }).filter({ hasText: 'Ücret referansı' }).first();
    const id = await candidate.getAttribute('data-player-id');
    await candidate.getByRole('button', { name: 'Teklif', exact: true }).click();
    await page.getByTestId('transfer-send-seller').click();
    const wage = Number(await page.getByRole('slider', { name: 'Aylık maaş teklifi' }).inputValue());
    const panelText = await page.getByTestId('transfer-wage-panel').innerText();
    await page.getByTestId('transfer-reply-player-calm').click();
    check(`${width}px: sözleşme masası gerçek yeni alanı kullanır ve varsayılan teklifi açar`, wage > 0 && wage <= room
      && panelText.includes(`Kullanılabilir maaş alanı: ₺${room} bin/ay`) && await page.getByTestId('transfer-send-player').isEnabled(), `aday=${id}, maaş=${wage}B`);
    await page.getByTestId('transfer-send-player').click();
    await page.getByTestId('transfer-review').click(); await page.getByTestId('transfer-sign').click();
    await page.getByTestId('transfer-signing').waitFor();
    const signed = await waitSave(page, (entry) => entry?.blob?.playerClub?.[id] === 'mardin_dara' && entry?.blob?.playerPatch?.[id]?.wage === wage);
    check(`${width}px: eski tavanı aşan başlangıçta gerçek bedelsiz imza yeni tavanla kaydedilir`,
      !!id && signed.blob.budget.tb === 3 && signed.blob.playerPatch[id].wage === wage && payrollBefore + wage <= 320);
    await page.getByTestId('transfer-open-reveal').click(); await page.getByRole('button', { name: 'Piyasada Kal' }).click();
    await goFinance(page);
    cardText = await card.innerText(); projectionText = await projection.innerText();
    check(`${width}px: gerçek imzadan sonra finans tavanı, bordro ve öngörü aynı maaşı içerir`,
      valueB(cardText, 'Kullanılan') === payrollBefore + wage
      && cardText.includes(`Kullanılabilir maaş alanı: ₺${((room - wage) / 1000).toFixed(3)}M/ay`)
      && projectionText.includes(`−₺${((payrollBefore + wage) / 1000).toFixed(3)}M`));
    const slider = page.getByRole('slider', { name: 'Maaş tavanına aktarılacak transfer bütçesi' });
    await slider.fill('1');
    check(`${width}px: aktarım önceden tek seferlik kasa gideri ve tavan artışı olarak açıklanır`,
      await page.getByText(/otomatik bitişi yoktur/).isVisible() && await page.getByText(/Gerçek maaşlar kasadan ayrıca ödenir/).isVisible());
    await page.getByRole('button', { name: 'Aktarımı Onayla' }).click({ clickCount: 2 });
    const moved = await waitSave(page, (entry) => entry?.blob?.budget?.tb === 2 && entry?.blob?.budget?.wbExtra === 0.05);
    check(`${width}px: çift tık tek işlem olarak gerçek IndexedDB'ye kaydolur`,
      moved.blob.inbox.filter((m) => m.title === 'Bütçe aktarımı onaylandı').length === 1
      && moved.blob.inbox.find((m) => m.title === 'Bütçe aktarımı onaylandı')?.body.includes('otomatik bitişi yoktur'));
    await page.reload({ waitUntil: 'networkidle' }); await resume(page); await goFinance(page);
    cardText = await card.innerText();
    check(`${width}px: yeniden açılan kariyerde ₺0,370M tavan ve imzalı ücret korunur`,
      cardText.includes('Tavan: ₺0.370M') && valueB(cardText, 'Kullanılan') === payrollBefore + wage
      && (await read(page)).blob.budget.tb === 2);

    await gotoMenu(page); await patchFixture(page, { kind: 'month', playerId: id });
    await page.reload({ waitUntil: 'networkidle' }); await resume(page);
    await page.getByRole('button', { name: /Sonraki Gün/ }).click();
    // Rutin ay sonu modal açmaz (P1.1); aylık net kısa gün bildiriminde görünür.
    const cashToast = page.getByRole('status').filter({ hasText: 'Nakit akışı:' }); await cashToast.waitFor();
    const actualNetB = 550 - payrollBefore - wage - facilityB;
    check(`${width}px: gerçek gün ilerletme imza sonrası aylık neti bildirir`, (await cashToast.innerText()).includes(`₺${(Math.abs(actualNetB) / 1000).toFixed(3)}M`));
    check(`${width}px: rutin ay sonu Gün Sonu Özeti modalını açmaz`, await page.getByRole('dialog', { name: 'Gün Sonu Özeti' }).count() === 0);
    const month = await waitSave(page, (entry) => entry?.blob?.career?.day === 30 && entry?.blob?.inbox?.some((m) => m.id === 'fin-30'));
    const monthReport = month.blob.inbox.find((m) => m.id === 'fin-30')?.body ?? '';
    check(`${width}px: ay sonu kayıtlı kasaya sponsor−gerçek maaş−tesisi binlik hassasiyetle uygular`,
      month.blob.budget.tb === balanceM(2 + actualNetB / 1000) && monthReport.includes('Sponsorluk: ₺0.550M')
      && monthReport.includes(`Maaş: ₺${((payrollBefore + wage) / 1000).toFixed(3)}M`)
      && month.blob.playerPatch[id].wage === wage);
    const worker = await page.evaluate(async () => { const registration = await navigator.serviceWorker.ready; return !!registration.active && !!navigator.serviceWorker.controller; });
    await context.setOffline(true); await page.reload({ waitUntil: 'domcontentloaded' }); await resume(page); await goFinance(page);
    check(`${width}px: çevrimdışı açılışta imza, tavan, öngörü ve kasa korunur`, worker
      && (await read(page)).blob.budget.tb === month.blob.budget.tb && (await read(page)).blob.playerPatch[id].wage === wage
      && (await card.innerText()).includes('Tavan: ₺0.370M') && valueB(await card.innerText(), 'Kullanılan') === payrollBefore + wage);
    await context.setOffline(false);
    await gotoMenu(page); await patchFixture(page, { kind: 'overcap', playerId: id });
    await page.reload({ waitUntil: 'networkidle' }); await resume(page);
    check(`${width}px: eski yüksek kontrat senaryosunda Hub yüzdesi ve aşım uyarısı kırpılmaz`,
      (await page.getByTestId('hub-wage-usage').innerText()).includes('Tavan aşıldı')
      && (await page.getByTestId('hub-wage-usage').innerText()).includes(`%${Math.round((payrollBefore + 2000) / 370 * 100)}`));
    await goFinance(page); cardText = await card.innerText(); projectionText = await projection.innerText();
    check(`${width}px: eski yüksek sözleşme değiştirilmez; aşım ve gerçek aylık yük görünür`,
      (await read(page)).blob.playerPatch[id].wage === 2000 && cardText.includes(`Tavan aşımı: ₺${((payrollBefore + 2000 - 370) / 1000).toFixed(3)}M/ay`)
      && projectionText.includes(`−₺${((payrollBefore + 2000) / 1000).toFixed(3)}M`)
      && (await page.getByRole('progressbar', { name: 'Maaş bütçesi kullanımı' }).getAttribute('aria-valuetext')).includes('tavan aşıldı'));
    await card.scrollIntoViewIfNeeded(); await screenshot(page, `overcap-${width}-${theme}`);
    await page.getByRole('button', { name: 'Tesisler', exact: true }).click();
    await projectCard('Antrenman Tesisi').getByRole('button', { name: 'Proje', exact: true }).click();
    const riskyDialog = page.getByRole('dialog', { name: 'Antrenman Tesisi Proje Onayı' });
    check(`${width}px: düşük rezerv uyarısı görünür ama oyuncunun onay hakkını engellemez`,
      (await riskyDialog.getByTestId('project-finance-forecast').innerText()).includes('önerilen rezervin altında')
      && await riskyDialog.getByRole('button', { name: 'Başlatmayı Onayla' }).isEnabled());
    await screenshot(page, `project-risk-${width}-${theme}`);
    await page.keyboard.press('Escape');
    check(`${width}px: Escape uyarılı projeyi ödeme yapmadan kapatır`, !(await riskyDialog.isVisible())
      && (await read(page)).blob.budget.tb === 2.103 && !(await read(page)).blob.career.pending.activeProject);

    // The previous fixture changed only a contract and the synthetic cash. Here
    // a synthetic pending decision and debt exercise the actual UI/save/reload.
    await gotoMenu(page); await patchFixture(page, { kind: 'debt-ffp', playerId: id });
    await page.reload({ waitUntil: 'networkidle' }); await resume(page); await goFinance(page);
    await page.getByRole('button', { name: 'Kültür', exact: true }).click();
    const auditOption = page.getByText('Bağımsız mali denetim', { exact: true }).locator('..');
    const appealOption = page.getByText('Kurula itiraz et', { exact: true }).locator('..');
    const freeButton = appealOption.getByRole('button', { name: 'Bu kararı uygula' });
    const debtBefore = await read(page), previousConfidence = debtBefore.blob.career.boardConfidence ?? 70;
    const freeEnabled = await freeButton.isEnabled();
    check(`${width}px: borçta ücretli denetim kapalı, ücretsiz itiraz seçilebilir`,
      debtBefore.blob.budget.tb === -2.250123 && await auditOption.getByRole('button', { name: 'Bütçe yetersiz' }).isDisabled()
      && await appealOption.getByText(/Ücretsiz/).isVisible() && freeEnabled);
    await appealOption.scrollIntoViewIfNeeded(); await screenshot(page, `debt-ffp-${width}-${theme}`);
    if (!freeEnabled) throw new Error('Ücretsiz FFP itirazı borçta hâlâ devre dışı');
    await freeButton.click();
    const decision = await waitSave(page, (entry) => entry?.blob?.career?.cultureHistory?.some((row) => row.id === `ffp-${entry.blob.seasonNo}` && row.choice === 'appeal'));
    check(`${width}px: ücretsiz itiraz tam bakiyeyi ve eski kontratı değiştirmeden otomatik kaydedilir`,
      decision.blob.budget.tb === -2.250123 && decision.blob.playerPatch[id].wage === 2000
      && !decision.blob.career.pendingCultureIssue && decision.blob.career.culture?.lastFfpReviewSeason === decision.blob.seasonNo
      && decision.blob.career.boardConfidence === Math.max(0, previousConfidence - 3));
    await context.setOffline(true); await page.reload({ waitUntil: 'domcontentloaded' }); await resume(page); await goFinance(page);
    await page.getByRole('button', { name: 'Kültür', exact: true }).click();
    const reopenedDecision = await read(page);
    check(`${width}px: çevrimdışı reload sonrası itiraz ve değişmemiş borç korunur`,
      reopenedDecision.blob.budget.tb === -2.250123 && reopenedDecision.blob.playerPatch[id].wage === 2000
      && reopenedDecision.blob.career.cultureHistory?.some((row) => row.id === `ffp-${reopenedDecision.blob.seasonNo}` && row.choice === 'appeal')
      && await page.getByText('Bekleyen kulüp kararı yok', { exact: true }).isVisible());
    await context.setOffline(false);
    check(`${width}px: yakalanmamış uygulama hatası yok`, errors.length === 0, errors.join(' | '));
  } catch (error) {
    failed++; console.error(`❌ ${width}px ${theme} finans akışı:`, error?.stack ?? error);
    await screenshot(page, `failure-${width}-${theme}`).catch(() => {});
  } finally { await context.close(); await browser.close(); }
}

// Historical file is imported as-is; this checks migration but does not claim
// to represent every possible old career or natural multi-season behaviour.
{
  const browser = await chromium.launch(launchOptions);
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'tr', reducedMotion: 'reduce' });
  const page = await context.newPage(), errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  try {
    const legacy = JSON.parse(readFileSync('tools/fixtures/save-v2-original.json', 'utf8'));
    const originalMoney = legacy.blob.budget.tb;
    const originalPatches = JSON.stringify(legacy.blob.playerPatch ?? {});
    await page.goto(base, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'Başla', exact: true }).click();
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Buraya dosya içe aktar' }).first().click();
    await (await chooser).setFiles({ name: 'eski-v2-kariyer.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(legacy)) });
    const imported = await waitSave(page, (entry) => entry?.blob?.career?.manager?.name === legacy.blob.career.manager.name);
    check('Değiştirilmemiş tarihî v2 yedeği gerçek tarayıcıda kasası ve oyuncu yamaları korunarak açılır',
      imported.blob.version === 5 && imported.blob.budget.tb === originalMoney && JSON.stringify(imported.blob.playerPatch ?? {}) === originalPatches);
    const card = page.locator('.bg-surface').filter({ hasText: legacy.blob.career.manager.name }).first();
    await card.getByRole('button', { name: 'Devam Et' }).click(); await notice(page); await goFinance(page);
    const finance = await page.getByTestId('monthly-finance-projection').innerText();
    check('Tarihî kariyer finansında yeni lig sponsor ve mevcut bordro açık; kasa geri dönük değiştirilmez',
      finance.includes('₺1.188M') && finance.includes('Mevcut maaşlar') && (await read(page)).blob.budget.tb === originalMoney
      && JSON.stringify((await read(page)).blob.playerPatch ?? {}) === originalPatches);
    check('Tarihî yedek akışında yakalanmamış uygulama hatası yok', errors.length === 0, errors.join(' | '));
  } catch (error) { failed++; console.error('❌ Tarihî v2 tarayıcı akışı:', error?.stack ?? error); await screenshot(page, 'failure-v2').catch(() => {}); }
  finally { await context.close(); await browser.close(); }
}
console.log(`\nCLUB-ECONOMY-BROWSER: ${passed}/${passed + failed} geçti`);
if (failed) process.exitCode = 1;
