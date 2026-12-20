// Production Chromium (P1 · hızlı sonuç → maç raporu): hızlı sonuç ekranından "Maç raporu ve karar
// değerlendirmesi" açılır; rapor salt okunur kapanır (kaydetme düğmesi yok), Karar → Kanıt → Sonuç kartı
// görünür, geri dönüşte hızlı sonuç korunur ve maç sonucu kayda yalnızca bir kez işlenir.
// Her bağlam izole sentetik IndexedDB kullanır; gerçek kullanıcı kaydına dokunmaz.
import { chromium } from 'playwright';
import { saveFailureShot, startTrace, stopTrace } from './e2e-failure-shot.mjs';

const base = process.env.HM26_BASE_URL || 'http://127.0.0.1:4173';
const executablePath = process.env.HM26_CHROMIUM;
const browser = await chromium.launch(executablePath
  ? { executablePath, headless: true, args: ['--no-sandbox', '--single-process', '--no-zygote', '--disable-dev-shm-usage'] }
  : { headless: true });
let passed = 0, failed = 0;
const check = (name, condition, detail = '') => { condition ? passed++ : failed++; console.log(`${condition ? '✅' : '❌'} ${name}${detail ? ` | ${detail}` : ''}`); };

const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
await startTrace(context);
const page = await context.newPage();
page.setDefaultTimeout(15000);
const errors = [];
page.on('pageerror', (error) => errors.push(error.message));
await page.addInitScript(() => { localStorage.setItem('m26_audio', JSON.stringify({ master: 0, fx: 0, crowd: 0, music: 0 })); });

// Kayıttaki maç raporu sayısı (matchReports). Kayıt şeması: IndexedDB manager26 → saves → { slot, meta, blob };
// blob, PersistedState'in kopyasıdır (snapshotForBackup), dolayısıyla matchReports üst düzeydedir.
const readReportState = () => page.evaluate(async () => {
  const db = await new Promise((resolve, reject) => { const r = indexedDB.open('manager26'); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
  const all = await new Promise((resolve, reject) => { const r = db.transaction('saves').objectStore('saves').getAll(); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
  db.close();
  const rec = all.find((x) => x?.blob?.career);
  return { count: rec ? (rec.blob.matchReports ?? []).length : -1, records: all.length, keys: rec ? Object.keys(rec.blob).slice(0, 12) : [] };
});
const reportCount = async () => (await readReportState()).count;
// Kayıt gecikmeli yazıldığı için beklenen sayıya kadar kısa süre yokla.
const waitReportCount = async (expected, ms = 10000) => {
  const until = Date.now() + ms;
  let state = await readReportState();
  while (state.count !== expected && Date.now() < until) { await page.waitForTimeout(400); state = await readReportState(); }
  return state;
};
// Görünen metin CSS uppercase ile büyük harfe çevrilebilir; Türkçe yerel ayarla karşılaştır.
const norm = (text) => text.toLocaleLowerCase('tr-TR').replace(/\s+/g, ' ');

try {
  await page.goto(base, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: /Başla|Kayıt Yuvaları/ }).first().click();
  await page.getByText('Yeni Kariyer — Yuva 1').first().click();
  await page.locator('input').first().fill('Rapor Testi');
  await page.getByText('Eski Futbolcu').first().click();
  for (let i = 0; i < 6 && !(await page.getByText('Denizli Yeşilova').count()); i++) await page.getByRole('button', { name: 'Devam', exact: true }).first().click();
  await page.getByText('Denizli Yeşilova').first().click();
  await page.getByRole('button', { name: /Kulüp Brifingine Git/ }).click();
  await page.getByRole('button', { name: /Kariyeri Başlat/ }).click();
  await page.getByRole('button', { name: 'Anladım' }).first().click({ timeout: 2500 }).catch(() => {});
  await page.getByRole('navigation', { name: 'Ana gezinme' }).waitFor();

  // İlk maç gününe kadar ilerle: "Maça kadar" olaysız günleri toplu işler; maç günü değilse bir gün ilerler.
  // Maç günü, hazırlık ekranında hızlı sonuç düğmesinin etkin olmasıyla doğrulanır.
  const quickSel = /Simüle Et \(hızlı sonuç\)/;
  const goHub = async () => {
    const nav = page.getByRole('navigation', { name: 'Ana gezinme' }).getByRole('button', { name: 'Merkez', exact: true });
    if (await nav.count()) { if ((await nav.getAttribute('aria-current')) !== 'page') await nav.click(); }
    else await page.getByRole('button', { name: /Ana Merkez.e dön/i }).first().click().catch(() => {});
    await page.getByText('Ekran yükleniyor…').waitFor({ state: 'detached', timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(200);
    const stop = page.getByRole('dialog', { name: /Gün Sonu Özeti/ });
    if (await stop.count()) await page.getByRole('button', { name: 'Tamam', exact: true }).click().catch(() => {});
  };
  let onMatchday = false;
  for (let step = 0; step < 30 && !onMatchday; step++) {
    await goHub();
    const runBtn = page.getByRole('button', { name: /Maça kadar \(\d+ gün\)/ });
    if (await runBtn.count()) {
      await runBtn.first().click();
      await page.getByRole('button', { name: /Maç Merkezine Git|Sonraki Gün/ }).first().waitFor({ timeout: 90000 }).catch(() => {});
      await page.waitForTimeout(300);
      await goHub();
    }
    const toPrep = page.getByRole('button', { name: /Maç Merkezine Git/ });
    if (await toPrep.count()) {
      await toPrep.first().click();
      await page.getByText('Ekran yükleniyor…').waitFor({ state: 'detached', timeout: 15000 }).catch(() => {});
      await page.waitForTimeout(300);
      const quickNow = page.getByRole('button', { name: quickSel });
      if ((await quickNow.count()) > 0 && !(await quickNow.first().isDisabled())) { onMatchday = true; break; }
      await goHub();
    }
    const nextDay = page.getByRole('button', { name: /Sonraki Gün\s*→/ });
    if (await nextDay.count()) { await nextDay.first().click(); await page.waitForTimeout(400); }
  }
  check('ilk maç gününe ulaşıldı', onMatchday);
  if (!onMatchday) throw new Error('Maç günü bulunamadı');
  await page.getByRole('button', { name: /Maç Merkezine Git/ }).first().click().catch(() => {});
  await page.getByText('Ekran yükleniyor…').waitFor({ state: 'detached', timeout: 15000 }).catch(() => {});
  const quickBtn = page.getByRole('button', { name: quickSel });
  await quickBtn.first().waitFor();
  const before = await reportCount();
  await quickBtn.first().click();

  const quickDialog = page.getByRole('dialog', { name: 'Hızlı Simülasyon Sonucu' });
  await quickDialog.waitFor();
  const reportBtn = page.getByTestId('quick-open-report');
  check('hızlı sonuçta "ne öğrendim" satırı nedensellik iddiası yapmadan sınır notu taşır', (await page.getByTestId('quick-lesson').count()) === 1 && /nedenlediğini göstermez/.test(await page.getByTestId('quick-lesson').textContent()));
  check('hızlı sonuçta "Maç raporu ve karar değerlendirmesi" düğmesi var', (await reportBtn.count()) === 1);
  await reportBtn.click();
  await page.getByTestId('matchday-report').waitFor();
  const reportText = norm(await page.getByTestId('matchday-report').textContent());
  check('rapor "SONUÇ İŞLENDİ" durumunda açılır', /sonuç işlendi/.test(reportText));
  check('rapor "Karar → Kanıt → Sonuç" kartını gösterir', (await page.getByTestId('plan-evidence-card').count()) === 1);
  check('rapor kaydetme düğmesi içermez (salt okunur)', (await page.getByRole('button', { name: /Sonucu Kaydet|Kaydet ve Günü Bitir/ }).count()) === 0);
  check('rapor kapanışı açıklar: sonuç zaten işlendi', /sonuç işlendi/.test(reportText));

  await page.getByTestId('quick-report-back').click();
  await quickDialog.waitFor();
  check('rapordan dönüşte hızlı sonuç korunur', (await page.getByTestId('quick-open-report').count()) === 1);

  await page.getByRole('button', { name: "Ana Merkez'e Dön" }).click();
  await page.getByRole('navigation', { name: 'Ana gezinme' }).waitFor();
  await page.waitForTimeout(1500);
  const afterState = await waitReportCount(before + 1);
  const afterCommit = afterState.count;
  check('sonuç kayda tek kez işlendi (rapor incelemesi dahil)', afterCommit === before + 1, `${before} → ${afterCommit} | kayıt=${afterState.records} alanlar=${afterState.keys.join(',')}`);
  check('Ana Merkez\'e dönüş çalışır', (await page.getByRole('navigation', { name: 'Ana gezinme' }).count()) === 1);
  check('uygulama hatası yok', errors.length === 0, errors.join(' | '));
} catch (error) {
  failed++; console.error('❌ Hızlı sonuç raporu akışı:', error?.stack ?? error);
} finally {
  await saveFailureShot(page, 'quick-report', failed > 0);
  await stopTrace(context, 'quick-report', failed > 0);
  await context.close();
  await browser.close();
}
console.log(`\nQUICK-REPORT-BROWSER: ${passed}/${passed + failed}`);
if (failed) process.exitCode = 1;
