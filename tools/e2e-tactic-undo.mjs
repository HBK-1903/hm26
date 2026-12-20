// P2.1 · İlk Maç Planı'nda geri alınabilir taktik kararı (production Chromium).
// Yeni kariyerde Taktik ekranında diziliş değiştirilir; Merkez'deki ilk plan kartında "Geri al" düğmesi
// görünmeli ve dizilişi eski haline döndürmelidir. Geri alındıktan sonra düğme kaybolmalıdır.
// Her bağlam izole tarayıcı verisi kullanır.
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
await page.addInitScript(() => { if (!sessionStorage.getItem('hm26-old-version-set')) { localStorage.setItem('m26-seen-version', '0.9.13'); sessionStorage.setItem('hm26-old-version-set', '1'); } });

// Diziliş düğmeleri: "4-3-3" gibi metinli kısa düğmeler; aktif olan bg-amber sınıfını taşır.
const formationButtons = () => page.locator('button').filter({ hasText: /^\d(-\d)+$/ });
const activeFormation = async () => {
  const buttons = formationButtons();
  const n = await buttons.count();
  for (let i = 0; i < n; i++) {
    const cls = (await buttons.nth(i).getAttribute('class')) ?? '';
    if (/\bbg-amber\b/.test(cls)) return (await buttons.nth(i).textContent())?.trim() ?? null;
  }
  return null;
};

try {
  await page.goto(base, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: /Başla|Kayıt Yuvaları/ }).first().click();
  await page.getByText('Yeni Kariyer — Yuva 1').first().click();
  await page.locator('input').first().fill('Taktik Geri Al');
  await page.getByText('Eski Futbolcu').first().click();
  for (let i = 0; i < 6 && !(await page.getByText('Denizli Yeşilova').count()); i++) await page.getByRole('button', { name: 'Devam', exact: true }).first().click();
  await page.getByText('Denizli Yeşilova').first().click();
  await page.getByRole('button', { name: /Kulüp Brifingine Git/ }).click();
  await page.getByRole('button', { name: /Kariyeri Başlat/ }).click();
  await page.waitForTimeout(1200);
  await page.getByRole('button', { name: 'Anladım' }).first().click({ timeout: 2500 }).catch(() => {});
  const nav = page.getByRole('navigation', { name: 'Ana gezinme' });
  await nav.waitFor();

  const undoBefore = await page.getByTestId('first-plan-tactic-undo').count();
  check('değişiklik yapılmadan geri alma düğmesi yok', undoBefore === 0);

  await nav.getByRole('button', { name: 'Taktik', exact: true }).click();
  await page.getByText('Ekran yükleniyor…').waitFor({ state: 'detached', timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(300);
  const original = await activeFormation();
  check('Taktik ekranında aktif diziliş okunabiliyor', !!original, `aktif=${original}`);
  const target = await (async () => {
    const buttons = formationButtons();
    const n = await buttons.count();
    for (let i = 0; i < n; i++) {
      const text = (await buttons.nth(i).textContent())?.trim();
      if (text && text !== original) return { text, button: buttons.nth(i) };
    }
    return null;
  })();
  check('farklı bir diziliş seçeneği var', !!target, target?.text ?? '');
  if (target) await target.button.click();
  await page.waitForTimeout(400);
  check('diziliş değişti', (await activeFormation()) === target?.text, `şimdi=${await activeFormation()}`);

  await nav.getByRole('button', { name: 'Merkez', exact: true }).click();
  await page.getByText('Ekran yükleniyor…').waitFor({ state: 'detached', timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(500);
  const undoPanel = page.getByTestId('first-plan-tactic-undo');
  check('Merkez\'de "Geri al" düğmesi görünür', (await undoPanel.count()) === 1);
  await undoPanel.getByRole('button', { name: 'Geri al', exact: true }).click();
  await page.waitForTimeout(500);
  check('geri alma sonrası düğme kaybolur', (await page.getByTestId('first-plan-tactic-undo').count()) === 0);

  await nav.getByRole('button', { name: 'Taktik', exact: true }).click();
  await page.getByText('Ekran yükleniyor…').waitFor({ state: 'detached', timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(400);
  check('diziliş geri alındı', (await activeFormation()) === original, `şimdi=${await activeFormation()}, önce=${original}`);
  check('uygulama hatası yok', errors.length === 0, errors.join(' | '));
} catch (error) {
  failed++; console.error('❌ Taktik geri alma akışı:', error?.stack ?? error);
} finally {
  await saveFailureShot(page, 'tactic-undo', failed > 0);
  await stopTrace(context, 'tactic-undo', failed > 0);
  await context.close();
  await browser.close();
}
console.log(`\nTACTIC-UNDO-BROWSER: ${passed}/${passed + failed}`);
if (failed) process.exitCode = 1;
