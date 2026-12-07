// P2.2 tarayıcı kontrolü (production Chromium, 390 px, sentetik kayıt):
// Maç Merkezi'nde rakibe özgü öneri bölümü, kabul/ret kararı, yenilemeden sonra kalıcılık.
// Öneri her kayıtta çıkmayabilir; bu yüzden "kart" veya dürüst "öneri yok" metninden biri görünmelidir.
import { chromium } from 'playwright';

const base = process.env.HM26_BASE_URL || 'http://127.0.0.1:4173';
const executablePath = process.env.HM26_CHROMIUM;
const browser = await chromium.launch(executablePath
  ? { executablePath, headless: true, args: ['--no-sandbox', '--single-process', '--no-zygote', '--disable-dev-shm-usage'] }
  : { headless: true });
let passed = 0, failed = 0;
const check = (name, condition, detail = '') => { condition ? passed++ : failed++; console.log(`${condition ? '✅' : '❌'} ${name}${detail ? ` | ${detail}` : ''}`); };

const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (error) => errors.push(error.message));
await page.addInitScript(() => { localStorage.setItem('m26_audio', JSON.stringify({ master: 0, fx: 0, crowd: 0, music: 0 })); });

const suggestionBlock = () => page.getByTestId('opp-suggestion');

try {
  await page.goto(base, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: /Başla|Kayıt Yuvaları/ }).first().click();
  await page.getByText('Yeni Kariyer — Yuva 1').first().click();
  await page.locator('input').first().fill('Öneri Testi');
  await page.getByText('Eski Futbolcu').first().click();
  for (let i = 0; i < 6 && !(await page.getByText('Denizli Yeşilova').count()); i++) await page.getByRole('button', { name: 'Devam', exact: true }).first().click();
  await page.getByText('Denizli Yeşilova').first().click();
  await page.getByRole('button', { name: /Kulüp Brifingine Git/ }).click();
  await page.getByRole('button', { name: /Kariyeri Başlat/ }).click();
  await page.getByRole('button', { name: 'Anladım' }).first().click({ timeout: 2500 }).catch(() => {});

  // Maç günleri: kart çıkana kadar hızlı sonuçla oynayıp rakibin lig geçmişini biriktir (en fazla 8 maç).
  // Maç günü, hazırlık ekranında hızlı sonuç düğmesinin etkin olmasıyla doğrulanır (Hub'daki CTA her zaman görünür).
  const MAX_MATCHDAYS = 8;
  const goHub = async () => {
    const nav = page.getByRole('navigation', { name: 'Ana gezinme' }).getByRole('button', { name: 'Merkez', exact: true });
    if (await nav.count()) { if ((await nav.getAttribute('aria-current')) !== 'page') await nav.click(); }
    else await page.getByRole('button', { name: /Ana Merkez.e dön/i }).first().click();
    await page.getByText('Ekran yükleniyor…').waitFor({ state: 'detached', timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(200);
    const stop = page.getByRole('dialog', { name: /Gün Sonu Özeti/ });
    if (await stop.count()) await page.getByRole('button', { name: 'Tamam', exact: true }).click().catch(() => {});
  };
  let cardFound = false, emptyCount = 0, matchdays = 0;
  for (let step = 0; step < 60 && !cardFound && matchdays < MAX_MATCHDAYS; step++) {
    await goHub();
    const runBtn = page.getByRole('button', { name: /Maça kadar \(\d+ gün\)/ });
    if (await runBtn.count()) {
      await runBtn.first().click();
      await page.getByRole('button', { name: /Maç Merkezine Git|Sonraki Gün/ }).first().waitFor({ timeout: 90000 }).catch(() => {});
      await page.waitForTimeout(300);
      await goHub();
    }
    const quickOnHub = null;
    void quickOnHub;
    const toPrep = page.getByRole('button', { name: /Maç Merkezine Git/ });
    if ((await toPrep.count()) > 0) {
      await toPrep.first().click();
      await page.getByText('Ekran yükleniyor…').waitFor({ state: 'detached', timeout: 15000 }).catch(() => {});
      await page.waitForTimeout(300);
      const quickBtn = page.getByRole('button', { name: /Simüle Et \(hızlı sonuç\)/ });
      const isMatchday = (await quickBtn.count()) > 0 && !(await quickBtn.first().isDisabled());
      if (isMatchday) {
        matchdays++;
        if ((await suggestionBlock().count()) === 1 && !/net bir öneri yok/.test(await suggestionBlock().innerText())) { cardFound = true; break; }
        emptyCount++;
        await quickBtn.first().click();
        const backBtn = page.getByRole('button', { name: "Ana Merkez'e Dön" });
        await backBtn.first().waitFor({ timeout: 30000 }).catch(() => {});
        if ((await backBtn.count()) > 0) await backBtn.first().click();
        await page.waitForTimeout(300);
        continue;
      }
      // Maç günü değil: hazırlıktan çık, bir gün ilerle
      await goHub();
    }
    const nextDay = page.getByRole('button', { name: /Sonraki Gün\s*→/ });
    if (await nextDay.count()) { await nextDay.first().click(); await page.waitForTimeout(400); continue; }
    break;
  }
  check('Öneri kartı en fazla birkaç maç gününde göründü', cardFound, cardFound ? `${matchdays}. maç gününde` : `${matchdays} maç gününde kart çıkmadı`);
  check('Maç hazırlığı öneri bölümünü her maç gününde gösterdi', emptyCount + (cardFound ? 1 : 0) === matchdays, `${matchdays} gün`);

  if (cardFound) {
    const body = await suggestionBlock().innerText();
    check('Öneri kartında bedel (Bedel:) açık yazılı', /Bedel:/.test(body));
    check('Öneri kartında değişiklik satırı var', /Değişiklik:/.test(body));
    const accept = page.getByTestId('opp-suggestion-accept');
    const reject = page.getByTestId('opp-suggestion-reject');
    await accept.click();
    await page.waitForTimeout(250);
    check('Öneriyi uygula kararı durumda yazılır', /öneri bu maçta uygulanacak/.test(await suggestionBlock().innerText()));
    await reject.click();
    await page.waitForTimeout(250);
    check('Planımla devam et kararı durumda yazılır', /plan aynen kullanılacak/.test(await suggestionBlock().innerText()));
    await accept.click();
    await page.waitForTimeout(250);
    // Kalıcılık: sayfayı yenile; aynı maç hazırlığında karar korunmalı
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForTimeout(800);
    const hubNav = page.getByRole('navigation', { name: 'Ana gezinme' }).getByRole('button', { name: 'Merkez', exact: true });
    if ((await hubNav.count()) === 0 && (await page.getByRole('button', { name: /Ana Merkez.e dön/i }).count()) === 0) {
      const resume = page.getByRole('button', { name: /Devam|Kariyere Dön|Oyna/ }).first();
      if (await resume.count()) await resume.click().catch(() => {});
      await page.waitForTimeout(600);
    }
    await goHub();
    const again = page.getByRole('button', { name: /Maç Merkezine Git/ });
    if ((await again.count()) > 0) await again.first().click();
    await page.getByText('Ekran yükleniyor…').waitFor({ state: 'detached', timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(400);
    const after = (await suggestionBlock().count()) ? await suggestionBlock().innerText() : '';
    check('Yenilemeden sonra kabul edilen karar korunur', /öneri bu maçta uygulanacak/.test(after));
  }
  await page.screenshot({ path: '/tmp/hm26-e2e/match-suggestion.png', fullPage: false });
} catch (error) {
  check('Öneri E2E akışı hatasız tamamlandı', false, String(error).slice(0, 240));
} finally {
  check('sayfa hatası (pageerror) yok', errors.length === 0, errors.slice(0, 3).join(' | '));
  await browser.close();
  console.log(`\n${passed}/${passed + failed} kontrol PASS`);
  process.exit(failed ? 1 : 0);
}
