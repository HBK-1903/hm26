// Production Chromium (P1 birinci kariyer akışı): yeni kariyer → "Maça kadar" otomatik ilerletme ve durdurma,
// tembel ekran yüklemesi (Kadro/Taktik/Piyasa), Ayarlar tanılama kimliği ve ilk kurulumda sürüm notunun açılmaması.
// Her bağlam izole sentetik IndexedDB kullanır; gerçek kullanıcı kaydına dokunmaz.
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const base = process.env.HM26_BASE_URL || 'http://127.0.0.1:4173';
const executablePath = process.env.HM26_CHROMIUM;
const browser = await chromium.launch(executablePath
  ? { executablePath, headless: true, args: ['--no-sandbox', '--single-process', '--no-zygote', '--disable-dev-shm-usage'] }
  : { headless: true });
let passed = 0, failed = 0;
const check = (name, condition, detail = '') => { condition ? passed++ : failed++; console.log(`${condition ? '✅' : '❌'} ${name}${detail ? ` | ${detail}` : ''}`); };

const STOP_TEXT = /Yeni bir ileti geldi|Dikkat gerektiren|Maç gününe ulaştın|Bugün bir karar|Devam eden bir maç|sen durdurdun|45 gün|ilerledi · |işlendi\./;

const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (error) => errors.push(error.message));
await page.addInitScript(() => {
  localStorage.setItem('m26_audio', JSON.stringify({ master: 0, fx: 0, crowd: 0, music: 0 }));
});

try {
  await page.goto(base, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: /Başla|Kayıt Yuvaları/ }).first().click();
  await page.getByText('Yeni Kariyer — Yuva 1').first().click();
  await page.locator('input').first().fill('Akış Testi');
  await page.getByText('Eski Futbolcu').first().click();
  for (let i = 0; i < 6 && !(await page.getByText('Denizli Yeşilova').count()); i++) await page.getByRole('button', { name: 'Devam', exact: true }).first().click();
  await page.getByText('Denizli Yeşilova').first().click();
  await page.getByRole('button', { name: /Kulüp Brifingine Git/ }).click();
  await page.getByRole('button', { name: /Kariyeri Başlat/ }).click();

  // İlk kurulumda eski sürüm notları açılmamalı
  await page.getByRole('button', { name: 'Anladım' }).first().click({ timeout: 2500 }).catch(() => {});
  check('ilk kurulumda sürüm notu (Yenilikler) açılmıyor', (await page.getByText(/Yenilikler/).count()) === 0);

  // Tembel ekranlar: her biri hata sınırı veya yükleme yedeği olmadan açılmalı
  for (const [tab, marker] of [['Kadro', /Kadro|Oyuncu|Sağlık|Yedek/], ['Taktik', /Taktik|Diziliş|Formasyon|Saha/], ['Piyasa', /Piyasa|Oyuncu Ara|Transfer|Teklif/]]) {
    await page.getByRole('navigation', { name: 'Ana gezinme' }).getByRole('button', { name: tab, exact: true }).click();
    await page.getByText('Ekran yükleniyor…').waitFor({ state: 'detached', timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(300);
    const body = await page.locator('body').innerText();
    check(`${tab} ekranı tembel yüklemeden sonra açıldı`, marker.test(body) && !/Bu ekran şu anda açılamadı|beklenmedik bir hataya/.test(body));
  }

  // "Maça kadar" ve durdurma kuralları
  await page.getByRole('navigation', { name: 'Ana gezinme' }).getByRole('button', { name: 'Merkez', exact: true }).click();
  await page.getByText('Ekran yükleniyor…').waitFor({ state: 'detached', timeout: 15000 }).catch(() => {});
  // İlk Maç Planı: kadro ve taktik ekranı açıldığı için iki adım kendiliğinden tamamlanmış olmalı
  const firstPlan = page.getByTestId('first-match-plan');
  check('İlk Maç Planı Merkez\'de görünüyor', (await firstPlan.count()) === 1);
  check('Kadro ve taktik ekranı ziyaretleri rehberde 2/3 olarak işaretli', (await firstPlan.getByText('2/3 tamam').count()) === 1);
  const runBtn = page.getByRole('button', { name: /Maça kadar \(\d+ gün\)/ });
  if (await runBtn.count()) {
    const days = Number((await runBtn.first().innerText()).match(/\((\d+) gün\)/)[1]);
    check('Merkez\'de maça iki veya daha fazla gün varken "Maça kadar" görünür', days >= 2, `kalan ${days} gün`);
    await runBtn.first().click();
    const running = page.getByText(/Maça kadar ilerleniyor/);
    let sawRunning = false;
    try { await running.first().waitFor({ state: 'visible', timeout: 1500 }); sawRunning = true; } catch { /* çok kısa koşu */ }
    check('Otomatik ilerletme sırasında durum metni görünür', sawRunning);
    await running.first().waitFor({ state: 'detached', timeout: 60000 }).catch(() => {});
    await page.waitForTimeout(300);
    const matchBtn = await page.getByRole('button', { name: /Maç Merkezine Git/ }).count();
    const stopped = await page.getByText(STOP_TEXT).count();
    check('Otomatik ilerletme maç gününde veya bir durdurma sebebinde bitti', matchBtn > 0 || stopped > 0);
    check('Maç gününe ulaşıldıysa "Maça kadar" kaybolur ve Maç Merkezine Git görünür', matchBtn === 0 || (await runBtn.count()) === 0);
    if (matchBtn > 0) {
      const focus = page.getByTestId('season-focus');
      const weekText = (await focus.count()) ? await focus.first().innerText() : '';
      check('Maç gününde Merkez odak kartı "Bu hafta" bilgisini gösteriyor', /Bu hafta/i.test(weekText) && /bugün/i.test(weekText), weekText.replace(/\n/g, ' | ').slice(0, 160));
    }
    const hasDialog = await page.getByRole('dialog', { name: /Gün Sonu Özeti/ }).count();
    if (hasDialog) { await page.getByRole('button', { name: 'Tamam', exact: true }).click(); }
    mkdirSync('/tmp/hm26-e2e', { recursive: true });
    await page.screenshot({ path: '/tmp/hm26-e2e/first-career-auto-advance.png', fullPage: false });
  } else {
    check('"Maça kadar" düğmesi yalnız iki veya daha fazla gün kalınca görünür', false, 'bu kayıtta düğme yok; maç zaten yakın — senaryo çalıştırılamadı');
  }

  // Ayarlar: tanılama kimliği
  await page.getByRole('navigation', { name: 'Ana gezinme' }).getByRole('button', { name: 'Daha', exact: true }).click();
  await page.getByRole('button', { name: /^Ayarlar/ }).click();
  const buildId = (await page.getByTestId('build-id').textContent())?.trim() ?? '';
    check('Ayarlar tanılama bölümünde derleme kimliği görünüyor', /^[0-9a-f]{7}(\+değişiklik)?$|^yerel$/.test(buildId), buildId);
  check('Tanılama bölümünde sürüm numarası var', (await page.getByText('Tanılama').count()) > 0);
  check('Sürüm notları Ayarlar\'da isteğe bağlı olarak açılabiliyor', (await page.getByText('Tüm sürüm notlarını göster').count()) === 1);
  check('Kopyala düğmesi tanılama bilgisini taşıyor', (await page.getByRole('button', { name: 'Tanılama bilgisini kopyala' }).count()) === 1);
  check('Kayıt şeması ve önbellek satırları görünür', (await page.getByTestId('save-schema').count()) === 1 && (await page.getByTestId('sw-cache').count()) === 1);
  // Yedekleme ekranı, dışa aktarılan dosyanın hangi derlemeyle yazıldığını gösterir.
  await page.getByRole('navigation', { name: 'Ana gezinme' }).getByRole('button', { name: 'Daha', exact: true }).click();
  await page.getByRole('button', { name: /^Yedekleme/ }).click();
  const backupBuild = (await page.getByTestId('backup-build').textContent())?.trim() ?? '';
  check('Yedekleme ekranı derleme ve kayıt şeması bilgisini gösterir', backupBuild.includes(`derleme ${buildId}`) && backupBuild.includes(`kayıt şeması`), backupBuild.slice(0, 120));
} catch (error) {
  check('E2E akışı hatasız tamamlandı', false, String(error).slice(0, 240));
} finally {
  check('sayfa hatası (pageerror) yok', errors.length === 0, errors.slice(0, 3).join(' | '));
  await browser.close();
  console.log(`\n${passed}/${passed + failed} kontrol PASS`);
  process.exit(failed ? 1 : 0);
}
