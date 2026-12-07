// Production Chromium: gün ilerletmede 'kritik' iletiler oyuncu açana kadar okunmamış kalır,
// diğer iletiler gün sonunda okunmuş sayılır (src/screens/Shell.tsx · markDayRead).
// Yeni kariyer → uygulama kapalıyken kayda bir kritik ve bir transfer iletisi eklenir → "Sonraki Gün"
// → kayıttan okundu durumları okunur. Her bağlam izole sentetik IndexedDB kullanır.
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
const withSave = (mutate) => page.evaluate(async (source) => {
  const fn = new Function('blob', source);
  const db = await new Promise((resolve, reject) => { const r = indexedDB.open('manager26', 1); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
  const tx = db.transaction('saves', 'readwrite');
  const store = tx.objectStore('saves');
  const all = await new Promise((resolve, reject) => { const r = store.getAll(); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
  const rec = all.find((x) => x?.blob?.career);
  if (!rec) { db.close(); throw new Error('Kayıt bulunamadı'); }
  const out = fn(rec.blob);
  if (out !== undefined && out !== null && out.write) store.put(rec);
  await new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error); });
  db.close();
  return out?.value ?? null;
}, mutate.toString().replace(/^\(?blob\)?\s*=>\s*/, ''));

try {
  await page.goto(base, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: /Başla|Kayıt Yuvaları/ }).first().click();
  await page.getByText('Yeni Kariyer — Yuva 1').first().click();
  await page.locator('input').first().fill('Gelen Kutusu Testi');
  await page.getByText('Eski Futbolcu').first().click();
  for (let i = 0; i < 6 && !(await page.getByText('Denizli Yeşilova').count()); i++) await page.getByRole('button', { name: 'Devam', exact: true }).first().click();
  await page.getByText('Denizli Yeşilova').first().click();
  await page.getByRole('button', { name: /Kulüp Brifingine Git/ }).click();
  await page.getByRole('button', { name: /Kariyeri Başlat/ }).click();
  await page.getByRole('button', { name: 'Anladım' }).first().click({ timeout: 2500 }).catch(() => {});
  const nav = page.getByRole('navigation', { name: 'Ana gezinme' });
  await nav.waitFor();

  // Uygulama kapalıyken iki okunmamış ileti ekle: biri kritik, biri transfer.
  await page.goto(base, { waitUntil: 'networkidle' });
  const day = await withSave((blob) => {
    const d = blob.career.day;
    blob.inbox = [
      ...(blob.inbox ?? []),
      { id: 'qa-kritik-1', kind: 'kritik', title: 'QA kritik ileti', body: 'Test için kritik ileti.', day: d, read: false },
      { id: 'qa-transfer-1', kind: 'transfer', title: 'QA transfer ileti', body: 'Test için transfer iletisi.', day: d, read: false },
    ];
    return { write: true, value: d };
  });
  check('kayda iki okunmamış ileti eklendi', day !== null);

  await page.getByRole('button', { name: /^Devam Et —/ }).first().click();
  await nav.waitFor();
  await page.getByRole('button', { name: /Sonraki Gün/ }).first().click();
  // Gün ilerledikten sonra kayıt yazılana kadar kısa bekleme; ardından okundu durumları okunur.
  await page.waitForTimeout(1500);
  const dismiss = page.getByRole('button', { name: /^(Tamam|Kapat|Devam)$/ }).first();
  if (await dismiss.count()) await dismiss.click({ timeout: 2000 }).catch(() => {});

  const state = await withSave((blob) => {
    const day = blob.career.day;
    const kritik = (blob.inbox ?? []).find((m) => m.id === 'qa-kritik-1');
    const transfer = (blob.inbox ?? []).find((m) => m.id === 'qa-transfer-1');
    return { write: false, value: { day, kritik: kritik?.read ?? null, transfer: transfer?.read ?? null } };
  });
  check('gün ilerledi', state && state.day > day, `gün ${day} → ${state?.day}`);
  check('kritik ileti gün ilerletmesinden sonra okunmamış kaldı', state?.kritik === false, `read=${state?.kritik}`);
  check('transfer iletisi gün ilerletmesinde okundu sayıldı', state?.transfer === true, `read=${state?.transfer}`);
  check('Merkez öncelik kartı kritik iletiyi gösteriyor', (await page.getByText(/QA kritik ileti|Dikkat|kritik/i).count()) > 0);
  check('uygulama hatası yok', errors.length === 0, errors.join(' | '));
} catch (error) {
  failed++; console.error('❌ Gelen kutusu akışı:', error?.stack ?? error);
} finally {
  await context.close();
  await browser.close();
}
console.log(`\nCRITICAL-INBOX-BROWSER: ${passed}/${passed + failed}`);
if (failed) process.exitCode = 1;
