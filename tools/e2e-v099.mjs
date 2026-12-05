// HM26 — v0.9.9 E2E: piyasa filtreleri + taktik GEN rozeti + canlı akış onarımı
// Önkoşul: vite preview :4173. Çalıştır: node tools/e2e-v099.mjs
import { chromium } from 'playwright';
const browser = await chromium.launch(process.env.HM26_CHROMIUM
  ? { executablePath: process.env.HM26_CHROMIUM, headless: true, args: ['--no-sandbox', '--single-process', '--no-zygote', '--disable-dev-shm-usage'] }
  : { headless: true });
const width = Number(process.env.HM26_VIEWPORT_WIDTH ?? 390);
const page = await browser.newPage({ viewport: { width, height: width <= 320 ? 720 : 844 }, locale: 'tr' });
const pageErrors = [];
page.on('pageerror', (error) => pageErrors.push(error.message));
let fail = 0;
const ok = (n, c, x = '') => { console.log((c ? '✅ ' : '❌ ') + n + (x ? ` | ${x}` : '')); if (!c) fail++; };
const tap = (l) => l.first().click({ force: true, timeout: 9000 });

// Decisions can pause the match behind a real modal; resolve them as a user
// would before freezing the feed for an exact tab-switch comparison.
async function freezeLiveFeed() {
  for (let attempt = 0; attempt < 12; attempt++) {
    // Match decisions can appear over the feed. The feed itself is now a
    // modal desk, not an inline tab: close it before reaching the score controls.
    const decision = page.getByRole('dialog', { name: /^(Devre Arası|Sakatlık Kararı|VAR İncelemesi|Karar Anı)/ });
    if (await decision.count()) {
      await decision.last().getByRole('button', { name: 'Kapat', exact: true }).click({ timeout: 5000 });
      continue;
    }
    const feedDesk = page.getByRole('dialog', { name: 'Spiker ve Maç Günlüğü' });
    if (await feedDesk.count()) {
      await feedDesk.getByRole('button', { name: 'Kapat', exact: true }).click();
      continue;
    }
    const resume = page.getByRole('button', { name: 'Maça devam et', exact: true });
    if (await resume.isVisible()) return 'paused';
    const pause = page.getByRole('button', { name: 'Maçı duraklat', exact: true });
    if (await pause.isVisible()) {
      try { await pause.click({ timeout: 1500 }); }
      catch (error) { if (!await decision.count()) throw error; }
      continue;
    }
    if ((await page.getByRole('timer').innerText()).trim() === 'MS') return 'finished';
    await page.waitForTimeout(100);
  }
  throw new Error('Canlı günlük karşılaştırması için maç durdurulamadı');
}

await page.goto('http://localhost:4173', { waitUntil: 'networkidle' });
await page.getByRole('button', { name: /Başla|Kayıt Yuvaları/ }).first().click({ force: true });
await page.getByText(/Yeni Kariyer — Yuva 1/).first().click({ force: true });
await page.locator('input').first().fill('V099 Testi');
await page.getByText('Eski Futbolcu').first().click({ force: true }).catch(() => {});
for (let i = 0; i < 6; i++) {
  if (await page.getByText('Denizli Yeşilova').count()) break;
  await page.getByRole('button', { name: /^Devam$/ }).first().click({ force: true });
  await page.waitForTimeout(400);
}
await page.getByText('Denizli Yeşilova').first().click({ force: true });
await page.getByRole('button', { name: /Kulüp Brifingine Git/ }).first().click({ force: true });
await page.getByRole('button', { name: /Kariyeri Başlat/ }).first().click({ force: true });
await page.waitForTimeout(1100);
await page.getByRole('button', { name: 'Anladım' }).first().click({ force: true, timeout: 2500 }).catch(() => {});
await page.waitForTimeout(500);

// ── B1: Piyasa → Oyuncu Ara filtreleri ──
await tap(page.locator('nav[aria-label="Ana gezinme"] button', { hasText: 'Piyasa' }));
await page.waitForTimeout(600);
await tap(page.getByRole('button', { name: 'Oyuncu Ara' }));
await page.waitForTimeout(500);
const allCount = await page.locator('article').count();
// Değer Seg: 3M+ seç
// Değer aralığı: en çok ₺M giriş alanı ile üst sınır (daraltmayı gerçekten gösteren eşik)
const maxInput = page.locator('input[aria-label="En yüksek piyasa değeri ₺M"]');
const valuesBefore = await page.locator('article').evaluateAll((els) => els.map((e) => +(e.getAttribute('data-market-value') ?? '0')));
const cap = valuesBefore.length ? [...valuesBefore].sort((a, b) => a - b)[Math.floor(valuesBefore.length / 2)] : 0;
await maxInput.fill(String(cap));
await page.waitForTimeout(400);
const hiCount = await page.locator('article').count();
const hiMinOk = await page.locator('article').evaluateAll((els, c) => els.every((e) => +(e.getAttribute('data-market-value') ?? '0') <= c + 0.001), cap);
await maxInput.fill('');
await page.waitForTimeout(200);
// Serbest filtresi: tüm satırlar Bedelsiz / Bosman olmalı (değer aralığını temizle)
await tap(page.locator('button[data-filter="free"]'));
await page.waitForTimeout(400);
const freeCards = await page.locator('article').allTextContents();
const allFree = freeCards.length > 0 && freeCards.every((t) => /Bedelsiz/.test(t));
// Liste sabit aday sayısıdır (24); filtre sayıyı değil, kartların değerlerini sınırlar.
ok('B1 Ara: değer filtresi üst sınırın üstündeki kartları çıkarıyor', valuesBefore.some((v) => v > cap) && hiCount >= 1 && hiMinOk, `onceki-ustu=${valuesBefore.filter((v) => v > cap).length} ust<=${cap}M kart=${hiCount} hepsi<=ust=${hiMinOk}`);
ok('B2 Ara: "Serbest / Bosman" filtresi yalnız bedelsiz kart bırakıyor', allFree, `serbest-kart=${freeCards.length}`);
// Bütçe filtresi ara sekmesinde de görünür
ok('B3 Ara: "Değeri ≤ bütçe" düğmesi sekmede mevcut', await page.locator('button[data-filter="budget"]').count() === 1);
await tap(page.locator('button[data-filter="free"]')).catch(() => {});

// ── B4: Taktik sahada isim altı GEN ──
await tap(page.locator('nav[aria-label="Ana gezinme"] button', { hasText: 'Taktik' }));
await page.waitForTimeout(700);
const gens = await page.locator('[data-slot-gen]').evaluateAll((els) => els.map((e) => +e.getAttribute('data-slot-gen')));
ok('B4 Taktik: 11 ilk-11 yuvasının tamamında isim altı GEN rozeti', gens.length === 11 && gens.every((v) => v >= 40 && v <= 99), `rozet=${gens.length} min=${Math.min(...gens)} max=${Math.max(...gens)}`);
await page.screenshot({ path: '_shots/b4-tactics-gen.png' });
// This clears optional lineup/bench fields in the in-memory tactic plan.
await page.getByRole('button', { name: 'Otomatik 11', exact: true }).click();

// ── B5-B8: Canlı maç akışı ──
for (let d = 0; d < 10; d++) {
  await tap(page.locator('nav[aria-label="Ana gezinme"] button', { hasText: 'Merkez' }));
  await page.waitForTimeout(300);
  await page.getByRole('button', { name: /Sonraki Gün/ }).first().click({ force: true }).catch(() => {});
  await page.waitForTimeout(550);
  const sheetBtn = page.getByRole('button', { name: /^Tamam$|^Devam$/ }).last();
  if (await sheetBtn.count()) { await sheetBtn.click({ force: true }).catch(() => {}); await page.waitForTimeout(300); }
  const t = await page.locator('body').textContent();
  if (/0 gün kaldı|Maç günü|MAÇ GÜNÜ/i.test(t)) break;
}
await page.getByRole('button', { name: /Maç Merkezine Git/ }).first().click({ force: true, timeout: 8000 });
await page.waitForTimeout(800);
await page.getByRole('button', { name: /Maça Başla/ }).first().click({ force: true });
await page.waitForTimeout(700); // ilk frame
await page.getByRole('button', { name: 'Kenar Talimatı' }).click();
await page.getByRole('dialog', { name: 'Kenar Talimatı' }).getByRole('button', { name: 'Hücum', exact: true }).click();
await page.getByRole('dialog', { name: 'Kenar Talimatı' }).getByRole('button', { name: 'Kapat', exact: true }).last().click();
// Güncel maç konsolunda akış ayrı bir sekmede; saha varsayılan olarak açılır.
await page.getByRole('tab', { name: 'Spiker ve Maç Günlüğü' }).click({ force: true });
const feedBox = page.locator('[role="log"][aria-label="Maç olay akışı"]');
ok('B5 Akış: rol/log bölgesi mevcut', await feedBox.count() === 1);
const firstText = await feedBox.textContent();
ok('B6 Akış: ilk olay ("Maç başladı") ilk saniyede görünür — akış boş açılış yapmıyor', /Maç başladı/.test(firstText || ''));
ok('B10 Otomatik 11 sonrası canlı hücum talimatı kabul edilir', /Kenar komutu: Hücum zihniyetine geçiş istendi/.test(firstText || ''));
await page.waitForTimeout(6500); // x2 → ~25-30 dk ilerleme
const feedState = await freezeLiveFeed();
await page.getByRole('tab', { name: 'Spiker ve Maç Günlüğü' }).click();
const feedDesk = page.getByRole('dialog', { name: 'Spiker ve Maç Günlüğü' });
await feedBox.waitFor({ state: 'visible' });
const beforeLines = await feedBox.locator(':scope > div > div.flex').allTextContents();
const lineCount = beforeLines.length;
ok('B7 Akış: ilk 30 dk dolayında en az 4 olay satırı', lineCount >= 4, `satir=${lineCount} durum=${feedState}`);
// The journal is a modal desk; ensure its scrollable feed and close control
// stay inside the actual viewport instead of comparing to the covered tabs.
const fb = await feedBox.boundingBox();
const close = await feedDesk.getByRole('button', { name: 'Kapat', exact: true }).boundingBox();
const viewport = page.viewportSize();
ok('B8 Akış: günlük masası ve kapatma düğmesi ekrana sığar', !!fb && !!close && !!viewport && fb.x >= -1 && fb.x + fb.width <= viewport.width + 1 && fb.y >= 0 && fb.y + fb.height <= viewport.height + 1 && close.width >= 44 && close.height >= 44, `akis=${JSON.stringify(fb)} kapat=${JSON.stringify(close)}`);
await page.screenshot({ path: '_shots/b8-livefeed.png' });
// Compare the visible rows while paused; only the latest 40 are retained.
await feedDesk.getByRole('button', { name: 'Kapat', exact: true }).click();
await feedBox.waitFor({ state: 'detached' });
const hiddenOnPitch = await feedBox.count() === 0;
await page.getByRole('tab', { name: 'Spiker ve Maç Günlüğü' }).click();
await feedBox.waitFor({ state: 'visible' });
const restoredLines = await feedBox.locator(':scope > div > div.flex').allTextContents();
const feedSelected = await page.locator('#match-tab-feed').getAttribute('aria-selected') === 'true';
const sameLines = JSON.stringify(restoredLines) === JSON.stringify(beforeLines);
ok('B9 Akış: sekmeye dönüşte canlı günlük korunuyor', hiddenOnPitch && feedSelected && lineCount >= 4 && sameLines, `hidden=${hiddenOnPitch} selected=${feedSelected} before=${lineCount} after=${restoredLines.length} same=${sameLines} state=${feedState}`);
await page.screenshot({ path: '_shots/b9-feedmode.png' });

ok('B11 Canlı taktik akışında yakalanmamış uygulama hatası yok', pageErrors.length === 0, pageErrors.join(' | '));
console.log(`\nE2E-V099: ${11 - fail}/11 geçti (${width}px)${fail ? ` — ${fail} BAŞARISIZ` : ''}`);
await browser.close();
process.exit(fail ? 1 : 0);
