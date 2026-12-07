// Production Chromium: dışa aktarma dosyası, içe aktarma onay karşılaştırması, "önce indir" yolu ve hatalı dosya.
// İzole sentetik kayıt kullanır; gerçek kullanıcı kaydına dokunmaz.
import { chromium } from 'playwright';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const base = process.env.HM26_BASE_URL || 'http://127.0.0.1:4173';
const executablePath = process.env.HM26_CHROMIUM;
const browser = await chromium.launch(executablePath
  ? { executablePath, headless: true, args: ['--no-sandbox', '--single-process', '--no-zygote', '--disable-dev-shm-usage'] }
  : { headless: true });
let passed = 0, failed = 0;
const check = (name, condition, detail = '') => { condition ? passed++ : failed++; console.log(`${condition ? '✅' : '❌'} ${name}${detail ? ` | ${detail}` : ''}`); };
mkdirSync('/tmp/hm26-e2e', { recursive: true });
const exportPath = '/tmp/hm26-e2e/backup-export.json';
const badPath = '/tmp/hm26-e2e/backup-bad.json';
writeFileSync(badPath, '{bozuk');

const context = await browser.newContext({ viewport: { width: 390, height: 844 }, acceptDownloads: true });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (error) => errors.push(error.message));
await page.addInitScript(() => { localStorage.setItem('m26_audio', JSON.stringify({ master: 0, fx: 0, crowd: 0, music: 0 })); });

const openBackup = async () => {
  await page.getByRole('navigation', { name: 'Ana gezinme' }).getByRole('button', { name: 'Daha', exact: true }).click();
  await page.getByRole('button', { name: /^Yedekleme/ }).click();
  await page.getByText('Dışa / İçe Aktarma').waitFor({ timeout: 15000 });
};

try {
  await page.goto(base, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: /Başla|Kayıt Yuvaları/ }).first().click();
  await page.getByText('Yeni Kariyer — Yuva 1').first().click();
  await page.locator('input').first().fill('Yedek Testi');
  await page.getByText('Eski Futbolcu').first().click();
  for (let i = 0; i < 6 && !(await page.getByText('Denizli Yeşilova').count()); i++) await page.getByRole('button', { name: 'Devam', exact: true }).first().click();
  await page.getByText('Denizli Yeşilova').first().click();
  await page.getByRole('button', { name: /Kulüp Brifingine Git/ }).click();
  await page.getByRole('button', { name: /Kariyeri Başlat/ }).click();
  await page.getByRole('button', { name: 'Anladım' }).first().click({ timeout: 2500 }).catch(() => {});

  await openBackup();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Dışa Aktar', exact: true }).click()]);
  await download.saveAs(exportPath);
  const exported = JSON.parse(readFileSync(exportPath, 'utf8'));
  check('Dışa aktarılan dosya derleme kimliğini taşıyor', typeof exported.build === 'string' && exported.build.length > 0, exported.build);

  // İçe aktar → onay: karşılaştırma ve "önce indir" uyarısı olmamalı (az önce indirildi)
  await page.locator('input[type=file]').setInputFiles(exportPath);
  await page.getByTestId('backup-compare').waitFor({ timeout: 8000 });
  const compare = (await page.getByTestId('backup-compare').textContent()) ?? '';
  const fileManager = exported.blob?.career?.manager?.name;
  check('Onay ekranı dosyadaki ve bu yuvadaki kariyeri yan yana gösteriyor', /Dosyadaki kariyer/i.test(compare) && /Bu yuvadaki kariyer/i.test(compare) && typeof fileManager === 'string' && compare.includes(fileManager));
  check('Derleme bilgisi onay ekranında görünüyor', compare.includes(`Derleme: ${exported.build}`));
  check('Az önce indirilen kariyerde "önce indir" uyarısı yok', (await page.getByRole('button', { name: 'Önce mevcut kariyeri indir' }).count()) === 0);
  check('Onay düğmesi indirildiyse doğrudan "Evet, Yedeği Yükle"', (await page.getByRole('button', { name: 'Evet, Yedeği Yükle' }).count()) === 1);
  await page.getByRole('button', { name: 'Vazgeç' }).click();

  // Hatalı dosya: mevcut kariyer değişmeden açık hata
  await page.locator('input[type=file]').setInputFiles(badPath);
  await page.getByRole('alert').filter({ hasText: /bozuk/ }).first().waitFor({ timeout: 8000 }).catch(() => {});
  check('Bozuk dosya açık hata mesajı verir', (await page.getByRole('alert').filter({ hasText: /bozuk/ }).count()) > 0);

  // Kariyer ilerledikten sonra: indirilmemiş uyarısı ve "önce indir" yolu
  await page.getByRole('navigation', { name: 'Ana gezinme' }).getByRole('button', { name: 'Merkez', exact: true }).click();
  const nextDay = page.getByRole('button', { name: /Sonraki Gün\s*→/ });
  if (await nextDay.count()) { await nextDay.first().click(); await page.waitForTimeout(400); }
  await openBackup();
  await page.locator('input[type=file]').setInputFiles(exportPath);
  await page.getByTestId('backup-compare').waitFor({ timeout: 8000 });
  check('Kariyer ilerledikten sonra "indirilmedi" uyarısı çıkar', (await page.getByText(/bu günden beri indirilmedi/).count()) === 1);
  const dl2 = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Önce mevcut kariyeri indir' }).click();
  await dl2;
  await page.waitForTimeout(300);
  check('Önce indirildikten sonra uyarı ve "önce indir" düğmesi kalkar', (await page.getByRole('button', { name: 'Önce mevcut kariyeri indir' }).count()) === 0 && (await page.getByRole('button', { name: 'Evet, Yedeği Yükle' }).count()) === 1);
  await page.getByRole('button', { name: 'Evet, Yedeği Yükle' }).click();
  await page.getByText('Yedek bu yuvaya kaydedildi').waitFor({ timeout: 10000 });
  check('Yedek onaylanınca yuvaya kaydedildi', true);
} catch (error) {
  check('E2E akışı hatasız tamamlandı', false, String(error).slice(0, 240));
} finally {
  check('sayfa hatası (pageerror) yok', errors.length === 0, errors.slice(0, 3).join(' | '));
  await browser.close();
  console.log(`\n${passed}/${passed + failed} kontrol PASS`);
  process.exit(failed ? 1 : 0);
}
