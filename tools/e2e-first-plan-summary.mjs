// P2 · İlk sezon planı özeti (production Chromium): ilk maç planındaki tamamlanan adımlar Merkez'de gerçek
// kadro/plan verisiyle özetlenir. Kadro ve Taktik ekranlarını gezen oyuncu, Merkez'e döndüğünde
// "first-plan-summary" satırlarını görmeli; özet "undefined/NaN" içermemeli. Her bağlam izole tarayıcı verisi kullanır.
import { chromium } from 'playwright';
import { saveFailureShot, startTrace, stopTrace } from './e2e-failure-shot.mjs';

const base = process.env.HM26_BASE_URL || 'http://127.0.0.1:4173';
const executablePath = process.env.HM26_CHROMIUM;
const browser = await chromium.launch(executablePath
  ? { executablePath, headless: true, args: ['--no-sandbox', '--single-process', '--no-zygote', '--disable-dev-shm-usage'] }
  : { headless: true });
let passed = 0, failed = 0;
const check = (name, condition, detail = '') => { condition ? passed++ : failed++; console.log(`${condition ? '✅' : '❌'} ${name}${detail ? ` | ${detail}` : ''}`); };

const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'tr' });
await startTrace(context);
const page = await context.newPage();
page.setDefaultTimeout(15000);
const errors = [];
page.on('pageerror', (error) => errors.push(error.message));
await page.addInitScript(() => { localStorage.setItem('m26_audio', JSON.stringify({ master: 0, fx: 0, crowd: 0, music: 0 })); });
// Güncelleme simülasyonu: önceki sürüm görüldü kaydı (sekme başına bir kez).
await page.addInitScript(() => { if (!sessionStorage.getItem('hm26-old-version-set')) { localStorage.setItem('m26-seen-version', '0.9.13'); sessionStorage.setItem('hm26-old-version-set', '1'); } });

try {
  await page.goto(base, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: /Başla|Kayıt Yuvaları/ }).first().click();
  await page.getByText('Yeni Kariyer — Yuva 1').first().click();
  await page.locator('input').first().fill('Plan Özeti');
  await page.getByText('Eski Futbolcu').first().click();
  for (let i = 0; i < 6 && !(await page.getByText('Denizli Yeşilova').count()); i++) await page.getByRole('button', { name: 'Devam', exact: true }).first().click();
  await page.getByText('Denizli Yeşilova').first().click();
  await page.getByRole('button', { name: /Kulüp Brifingine Git/ }).click();
  await page.getByRole('button', { name: /Kariyeri Başlat/ }).click();
  // Sürüm notu otomatik açıldıysa genel "Anladım" adımı onu kapatmadan önce yakala.
  await page.waitForTimeout(1200);
  const autoOpenedAtStart = (await page.getByRole('dialog', { name: /Yenilikler/ }).count()) > 0;
  await page.getByRole('button', { name: 'Anladım' }).first().click({ timeout: 2500 }).catch(() => {});
  const nav = page.getByRole('navigation', { name: 'Ana gezinme' });
  await nav.waitFor();

  const hubPlanBefore = await page.getByText(/İlk maç planı|İlk Maç Planı/).count();
  check('Merkez ilk maç planı kartını gösterir', hubPlanBefore > 0);
  check('tamamlanmadan özet satırı yok (ipucu gösterilir)', (await page.getByTestId('first-plan-summary').count()) === 0);

  await nav.getByRole('button', { name: 'Kadro', exact: true }).click();
  await page.getByText('Ekran yükleniyor…').waitFor({ state: 'detached', timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(300);
  await nav.getByRole('button', { name: 'Taktik', exact: true }).click();
  await page.getByText('Ekran yükleniyor…').waitFor({ state: 'detached', timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(300);
  await nav.getByRole('button', { name: 'Merkez', exact: true }).click();
  await page.getByText('Ekran yükleniyor…').waitFor({ state: 'detached', timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(500);

  const summaries = page.getByTestId('first-plan-summary');
  const count = await summaries.count();
  check('Kadro ve Taktik gözden geçirildikten sonra özet satırları görünür', count >= 2, `${count} satır`);
  const texts = count ? (await summaries.allTextContents()).map((t) => t.replace(/\s+/g, ' ').trim()) : [];
  check('kadro özeti gerçek sayıları taşır (ör. "21/24 oyuncu uygun")', texts.some((t) => /\d+\s*\/\s*\d+\s*oyuncu/i.test(t)), texts.join(' | '));
  check('plan özeti oyuncuya görünen plan adını taşır', texts.some((t) => /plan|diziliş|\d-\d-\d/i.test(t)));
  check('özet içinde "undefined" veya "NaN" yok', texts.every((t) => !/undefined|NaN/.test(t)));
  // Sürüm notu: ilk plan açıkken otomatik açılmaz; "Neler yeni?" bağlantısıyla okunur.
  await page.waitForTimeout(800);
  check('ilk plan açıkken sürüm notu otomatik açılmaz', !autoOpenedAtStart);
  const whatsNew = page.getByTestId('whats-new-link');
  check('ilk plan kartında "Neler yeni?" bağlantısı var', (await whatsNew.count()) === 1);
  await whatsNew.click();
  const noteSheet = page.getByRole('dialog', { name: /Yenilikler/ });
  await noteSheet.waitFor();
  check('"Neler yeni?" güncel sürüm notunu açar', /Tam sürüm|HM26|Kariyer|kulüp/i.test(await noteSheet.textContent()));
  await noteSheet.getByRole('button', { name: 'Anladım' }).click();
  const seenAfter = await page.evaluate(() => localStorage.getItem('m26-seen-version'));
  check('sürüm notu kapatılınca güncel sürüm görüldü sayılır', seenAfter === '1.0.0', `seen=${seenAfter}`);
  check('uygulama hatası yok', errors.length === 0, errors.join(' | '));
} catch (error) {
  failed++; console.error('❌ İlk plan özeti akışı:', error?.stack ?? error);
} finally {
  await saveFailureShot(page, 'first-plan-summary', failed > 0);
  await stopTrace(context, 'first-plan-summary', failed > 0);
  await context.close();
  await browser.close();
}
console.log(`\nFIRST-PLAN-SUMMARY-BROWSER: ${passed}/${passed + failed}`);
if (failed) process.exitCode = 1;
