// HM26 E2E — Yuva kartı silme özelliği: ⋯ menü balonlanma fixi + görünür 🗑 + iki aşamalı onay + lastActive temizliği
import { chromium } from 'playwright';
import { waitForCareerSave } from './qa-browser-save.mjs';
const BASE = process.env.HM26_BASE_URL ?? 'http://localhost:4173';
let failures = 0;
const ok = (n, c, x = '') => { console.log((c ? '✅ ' : '❌ ') + n + (x ? ` | ${x}` : '')); if (!c) failures++; };
const executablePath = process.env.HM26_CHROMIUM;
const browser = await chromium.launch(executablePath ? { executablePath, args: ['--no-sandbox', '--single-process', '--no-zygote', '--disable-gpu', '--disable-dev-shm-usage'] } : {});
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, locale: 'tr' });
const pageErrors = [];
page.on('pageerror', (e) => { pageErrors.push(String(e)); console.log('   PAGEERROR:', String(e).slice(0, 160)); });

try {
  // kariyer kur
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: /Başla|Kayıt Yuvaları/ }).first().click({ force: true, timeout: 8000 });
  await page.getByText(/Yeni Kariyer — Yuva 1/).first().click({ force: true, timeout: 8000 });
  await page.locator('input').first().fill('Silme Testi');
  await page.getByText('Eski Futbolcu').first().click({ force: true }).catch(() => {});
  for (let i = 0; i < 3; i++) await page.getByRole('button', { name: /^Devam$/ }).first().click({ force: true });
  await page.getByText('Denizli Yeşilova').first().click({ force: true });
  await page.getByRole('button', { name: /Kulüp Brifingine Git/ }).first().click({ force: true });
  await page.getByRole('button', { name: /Kariyeri Başlat/ }).first().click({ force: true, timeout: 8000 });
  await page.waitForSelector('text=/Time|MERKEZ|Merkez/', { timeout: 12000 });
  // The wizard can finish before IndexedDB commits. Reload only after the
  // expected new career is durable, not after an arbitrary sleep or stale save.
  await waitForCareerSave(page, 'Silme Testi');
  ok('kariyer kuruldu ve doğru kayıt IndexedDB’ye yazıldı', true);

  // reload → splash → yuvalar
  await page.reload({ waitUntil: 'networkidle' });
  await page.getByRole('button', { name: /Devam Et —/ }).waitFor({ state: 'visible', timeout: 12000 });
  const quick = await page.getByRole('button', { name: /Devam Et —/ }).count();
  ok('splash hızlı devam rozeti var (silmeden önce)', quick === 1);
  // Eski sürümlerin sabit etiketini çok sezonlu bir kayıtla canlandır: sadece geçici test DB'si.
  await page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const req = indexedDB.open('manager26', 1);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    await new Promise((resolve, reject) => {
      const tx = db.transaction('saves', 'readwrite');
      const store = tx.objectStore('saves');
      const req = store.get(1);
      req.onsuccess = () => {
        const record = req.result;
        if (!record?.blob || !record?.meta) { tx.abort(); return; }
        record.blob.seasonNo = 3;
        record.meta.season = '2026–27';
        store.put(record);
      };
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new Error('Test kaydı bulunamadı veya işlem iptal edildi'));
    });
    db.close();
  });
  await page.getByRole('button', { name: 'Kayıt Yuvaları' }).first().click({ force: true });
  await page.waitForTimeout(600);
  ok('yuva kartı dolu görünüyor', (await page.locator('text=Devam Et').count()) >= 1);
  ok('eski sabit etiket yerine kayıtlı 3. sezon gösteriliyor', (await page.getByText(/2028–29/).count()) === 1);
  const rawSeason = await page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const req = indexedDB.open('manager26', 1);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const record = await new Promise((resolve, reject) => {
      const req = db.transaction('saves', 'readonly').objectStore('saves').get(1);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return record.meta.season;
  });
  ok('yuvaları görüntülemek eski kaydı yeniden yazmaz', rawSeason === '2026–27');

  // ⋯ menü: balonlanma fixi — Sheet açılmalı, oyuna girmemeli
  await page.getByRole('button', { name: 'Yuva 1 yönet menüsü' }).click({ force: true, timeout: 6000 });
  await page.waitForTimeout(500);
  const exportVisible = await page.locator('text=Dışa Aktar').count();
  ok('⋯ menüsü Sheet açar (oyuna kaçmaz) — balonlanma fixi', exportVisible >= 1 && (await page.locator('text=Sonraki Gün').count()) === 0, `exportVisible=${exportVisible}`);
  await page.getByRole('button', { name: 'Vazgeç' }).first().click({ force: true });
  await page.waitForTimeout(400);

  // görünür 🗑 → iki aşamalı onay
  const trash = await page.getByRole('button', { name: 'Yuva 1 kariyerini sil' }).count();
  ok('kart üzerinde görünür 🗑 butonu', trash === 1);
  await page.getByRole('button', { name: 'Yuva 1 kariyerini sil' }).click({ force: true });
  await page.waitForTimeout(500);
  ok('iki aşamalı onay sheeti', (await page.locator('text=Silme Onayı').count()) >= 1);
  await page.getByRole('button', { name: /Evet, Kalıcı Olarak Sil/ }).click({ force: true });
  await page.waitForTimeout(700);
  const emptyNow = await page.getByText('Yeni Kariyer — Yuva 1').count();
  ok('yuva boşaldı', emptyNow >= 1);

  // lastActive temizliği: reload sonrası hızlı devam olmamalı
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(800);
  const quickAfter = await page.getByRole('button', { name: /Devam Et —/ }).count();
  ok('silinen aktif yuvanın hızlı-devam hayaleti yok', quickAfter === 0);
  ok('tarayıcıda yakalanmamış uygulama hatası yok', pageErrors.length === 0, pageErrors.join(' | '));

  console.log(failures ? `\nSONUÇ: ${failures} BAŞARISIZ` : '\nSONUÇ: YUVA SİLME TAMAM');
} catch (e) {
  console.log('\nTEST ÇÖKTÜ:', String(e).slice(0, 300));
  failures++;
} finally { await browser.close(); }
process.exit(failures ? 1 : 0);
