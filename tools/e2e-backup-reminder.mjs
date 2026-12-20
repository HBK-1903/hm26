// Production Chromium (P1 · yedek tazelik hatırlatıcısı): yeni kariyerde hatırlatma yok; Yedekleme
// ekranından dışa aktarma son yedek işaretini yazar ve hatırlatmayı susturur; işaret eskitilince Merkez'de
// hatırlatma görünür ve "Yedekle" yedekleme ekranına götürür. Sentetik IndexedDB kullanır.
import { chromium } from 'playwright';
import { saveFailureShot, startTrace, stopTrace } from './e2e-failure-shot.mjs';

const base = process.env.HM26_BASE_URL || 'http://127.0.0.1:4173';
const executablePath = process.env.HM26_CHROMIUM;
const browser = await chromium.launch(executablePath
  ? { executablePath, headless: true, args: ['--no-sandbox', '--single-process', '--no-zygote', '--disable-dev-shm-usage'] }
  : { headless: true });
let passed = 0, failed = 0;
const check = (name, condition, detail = '') => { condition ? passed++ : failed++; console.log(`${condition ? '✅' : '❌'} ${name}${detail ? ` | ${detail}` : ''}`); };

const context = await browser.newContext({ viewport: { width: 390, height: 844 }, acceptDownloads: true });
await startTrace(context);
const page = await context.newPage();
page.setDefaultTimeout(15000);
const errors = [];
page.on('pageerror', (error) => errors.push(error.message));
await page.addInitScript(() => { localStorage.setItem('m26_audio', JSON.stringify({ master: 0, fx: 0, crowd: 0, music: 0 })); });

const markerKeys = () => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('m26_backup_marker_')));
const readMarker = (key) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? 'null'), key);
const writeMarker = (key, value) => page.evaluate(([k, v]) => localStorage.setItem(k, JSON.stringify(v)), [key, value]);

try {
  await page.goto(base, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: /Başla|Kayıt Yuvaları/ }).first().click();
  await page.getByText('Yeni Kariyer — Yuva 1').first().click();
  await page.locator('input').first().fill('Hatırlatma Testi');
  await page.getByText('Eski Futbolcu').first().click();
  for (let i = 0; i < 6 && !(await page.getByText('Denizli Yeşilova').count()); i++) await page.getByRole('button', { name: 'Devam', exact: true }).first().click();
  await page.getByText('Denizli Yeşilova').first().click();
  await page.getByRole('button', { name: /Kulüp Brifingine Git/ }).click();
  await page.getByRole('button', { name: /Kariyeri Başlat/ }).click();
  await page.getByRole('button', { name: 'Anladım' }).first().click({ timeout: 2500 }).catch(() => {});
  const nav = page.getByRole('navigation', { name: 'Ana gezinme' });
  await nav.waitFor();

  check('yeni kariyerde hatırlatma yok', (await page.getByTestId('backup-reminder').count()) === 0);
  check('başlangıçta yedek işareti yok', (await markerKeys()).length === 0);

  // Yedekleme ekranından dışa aktar.
  await nav.getByRole('button', { name: 'Daha', exact: true }).click();
  await page.getByRole('button', { name: /^Yedekleme/ }).click();
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Dışa Aktar', exact: true }).click();
  const download = await downloadPromise;
  // İndirilen dosyanın içeriği geçerli bir kariyer yedeği olmalı (dosya adı tarayıcıya göre değişebilir).
  const downloadedPath = await download.path();
  const payload = downloadedPath ? JSON.parse((await import('node:fs')).readFileSync(downloadedPath, 'utf8')) : null;
  check('dışa aktarma geçerli kariyer yedeği indirir', !!payload && JSON.stringify(payload).includes('"career"'), `anahtarlar: ${payload ? Object.keys(payload).slice(0, 6).join(',') : 'yok'}`);
  await page.waitForTimeout(300);
  const keys = await markerKeys();
  check('dışa aktarma son yedek işaretini yazar', keys.length === 1, keys.join(','));

  // İşaret taze: Merkez'de hatırlatma yok.
  await nav.getByRole('button', { name: 'Merkez', exact: true }).click();
  await page.getByText('Ekran yükleniyor…').waitFor({ state: 'detached', timeout: 15000 }).catch(() => {});
  check('taze yedekte Merkez hatırlatma göstermez', (await page.getByTestId('backup-reminder').count()) === 0);

  // İşareti eskit: 30 gün önce alınmış sayılır → hatırlatma çıkmalı.
  const key = keys[0];
  const marker = await readMarker(key);
  await writeMarker(key, { ...marker, day: (marker.day ?? 0) - 30 });
  await page.reload({ waitUntil: 'networkidle' });
  await page.getByRole('button', { name: /^Devam Et —/ }).first().click();
  await nav.waitFor();
  const reminder = page.getByTestId('backup-reminder');
  await reminder.waitFor();
  const text = (await reminder.textContent()) ?? '';
  check('eski yedekte Merkez hatırlatma gösterir', /gün önce alındı/.test(text), text.slice(0, 120));
  check('hatırlatma yedekleme eylemi sunar', (await reminder.getByRole('button', { name: 'Yedekle' }).count()) === 1);

  await reminder.getByRole('button', { name: 'Yedekle' }).click();
  await page.getByRole('button', { name: 'Dışa Aktar', exact: true }).waitFor();
  check('"Yedekle" yedekleme ekranını açar', true);
  check('uygulama hatası yok', errors.length === 0, errors.join(' | '));
} catch (error) {
  failed++; console.error('❌ Yedek hatırlatıcısı akışı:', error?.stack ?? error);
} finally {
  await saveFailureShot(page, 'backup-reminder', failed > 0);
  await stopTrace(context, 'backup-reminder', failed > 0);
  await context.close();
  await browser.close();
}
console.log(`\nBACKUP-REMINDER-BROWSER: ${passed}/${passed + failed}`);
if (failed) process.exitCode = 1;
