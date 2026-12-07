// Production Chromium: gerçek maaş tavanı aşımı, Merkez'deki "Bu ay" maaş riski kartını üretir.
// Yeni kariyer → Kulüp ekranından gerçek maaş tavanı okunur → uygulama kapalıyken kayıttaki
// budget.wbExtra değeri tavanı ~₺1k'ye indirecek şekilde ayarlanır (toplam maaş bunu aşar) →
// kariyere dönülür → Merkez'de "Tavan aşıldı" uyarısı ve ondalıklı tavan yüzdesi kartı görünür.
// Her bağlam izole sentetik IndexedDB kullanır; gerçek kullanıcı kaydına dokunmaz.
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
page.setDefaultTimeout(15000);
const errors = [];
page.on('pageerror', (error) => errors.push(error.message));
await page.addInitScript(() => {
  localStorage.setItem('m26_audio', JSON.stringify({ master: 0, fx: 0, crowd: 0, music: 0 }));
});

// Kayıt IndexedDB'de { slot, meta, blob } olarak tutulur (src/store/persist.ts).
const readBudget = () => page.evaluate(async () => {
  const db = await new Promise((resolve, reject) => { const r = indexedDB.open('manager26', 1); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
  const all = await new Promise((resolve, reject) => { const r = db.transaction('saves').objectStore('saves').getAll(); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
  db.close();
  const rec = all.find((x) => x?.blob?.career);
  return rec ? { wbExtra: rec.blob.budget?.wbExtra ?? 0 } : null;
});

const setWbExtra = (value) => page.evaluate(async (wbExtra) => {
  const db = await new Promise((resolve, reject) => { const r = indexedDB.open('manager26', 1); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
  const tx = db.transaction('saves', 'readwrite');
  const store = tx.objectStore('saves');
  const all = await new Promise((resolve, reject) => { const r = store.getAll(); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
  const rec = all.find((x) => x?.blob?.career);
  if (!rec) { db.close(); throw new Error('Kayıt bulunamadı'); }
  rec.blob.budget = { ...(rec.blob.budget ?? {}), wbExtra };
  store.put(rec);
  await new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error); });
  db.close();
  return true;
}, value);

try {
  await page.goto(base, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: /Başla|Kayıt Yuvaları/ }).first().click();
  await page.getByText('Yeni Kariyer — Yuva 1').first().click();
  await page.locator('input').first().fill('Maaş Testi');
  await page.getByText('Eski Futbolcu').first().click();
  for (let i = 0; i < 6 && !(await page.getByText('Denizli Yeşilova').count()); i++) await page.getByRole('button', { name: 'Devam', exact: true }).first().click();
  await page.getByText('Denizli Yeşilova').first().click();
  await page.getByRole('button', { name: /Kulüp Brifingine Git/ }).click();
  await page.getByRole('button', { name: /Kariyeri Başlat/ }).click();
  await page.getByRole('button', { name: 'Anladım' }).first().click({ timeout: 2500 }).catch(() => {});
  const nav = page.getByRole('navigation', { name: 'Ana gezinme' });
  await nav.waitFor();

  // Gerçek maaş tavanını Kulüp ekranından oku.
  await nav.getByRole('button', { name: 'Daha', exact: true }).click();
  await page.getByRole('button', { name: 'Kulüp', exact: true }).first().click();
  await page.getByRole('button', { name: 'Finans', exact: true }).first().click();
  await page.getByText(/Tavan: ₺/).first().waitFor();
  const clubText = await page.locator('body').innerText();
  const capMatch = clubText.match(/Tavan: ₺([\d.]+)M/);
  check('Kulüp ekranında gerçek maaş tavanı okunur', !!capMatch, capMatch ? `tavan ₺${capMatch[1]}M/ay` : '');
  const capM = capMatch ? Number(capMatch[1]) : NaN;
  await nav.getByRole('button', { name: 'Merkez', exact: true }).click();

  // Uygulama kapalıyken kaydı değiştir: tavan ~₺1k/ay (1 binlik), toplam maaş bunu çok aşar.
  await page.goto(base, { waitUntil: 'networkidle' });
  const before = await readBudget();
  check('kayıt okunabiliyor', !!before);
  const target = (before?.wbExtra ?? 0) + 0.001 - capM;
  await setWbExtra(Math.round(target * 1000) / 1000);
  check('kayıt tavanı ₺1k/ay olacak şekilde ayarlanabildi', Number.isFinite(capM));

  await page.getByRole('button', { name: /^Devam Et —/ }).first().click();
  await nav.waitFor();
  const focus = page.getByTestId('season-focus');
  await focus.getByText(/Maaş yükü bütçe tavanının/).waitFor();
  const cardText = (await focus.innerText()).replace(/\s+/g, ' ');
  check('Merkez "Bu ay" kartı tavan aşımını gösterir', /bu ay/i.test(cardText) && /tavanının %\d{3,}(,\d)?'i/.test(cardText), cardText.slice(0, 160));
  check('tavan aşımında yüzde %100 olarak gösterilmez', !/%100'/.test(cardText));
  check('Merkez ekranında "Tavan aşıldı" uyarısı görünür', (await page.getByText('Tavan aşıldı', { exact: true }).count()) === 1);
  check('tavan aşımı sayfa taşması üretmez', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  check('uygulama hatası yok', errors.length === 0, errors.join(' | '));
} catch (error) {
  failed++; console.error('❌ Maaş tavanı kartı akışı:', error?.stack ?? error);
} finally {
  await context.close();
  await browser.close();
}
console.log(`\nWAGE-CEILING-CARD-BROWSER: ${passed}/${passed + failed}`);
if (failed) process.exitCode = 1;
