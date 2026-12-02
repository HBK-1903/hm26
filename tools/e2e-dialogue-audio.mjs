// Short production-preview check: three 320px dialogue menus, selected local
// speech, and the new media decoded from the real service-worker cache offline.
// The private browser career is a fixture, never the user's save.
import { chromium } from 'playwright';
import { readdirSync } from 'node:fs';
import { tsImport } from 'tsx/esm/api';
import { checkQaPreviewBuild } from './qa-preview.mjs';

const { managerTransferLine, playerTransferLine, buyerTransferLine, playerRenewalLine, playerFanMessage } = await tsImport('../src/data/transferVoices.ts', import.meta.url);
const { genFreeAgent } = await tsImport('../src/data/gen.ts', import.meta.url);
const base = process.env.HM26_BASE_URL ?? 'http://127.0.0.1:4173';
const preview = await checkQaPreviewBuild(process.cwd(), base);
if (!preview.ok) throw new Error(`Güncel üretim önizlemesi gerekli: ${preview.reason}`);
const executablePath = process.env.HM26_CHROMIUM;
const browser = await chromium.launch(executablePath ? { executablePath, headless: true, args: ['--no-sandbox', '--single-process', '--no-zygote', '--disable-dev-shm-usage'] } : {});
const context = await browser.newContext({ viewport: { width: 320, height: 720 }, locale: 'tr' });
const page = await context.newPage();
const voices = [], errors = [];
page.on('request', (request) => { if (request.url().includes('/assets/transfer/voice/')) voices.push(request.url()); });
page.on('pageerror', (error) => errors.push(error.message));
let passed = 0, failed = 0;
const check = (name, ok, detail = '') => { ok ? passed++ : failed++; console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ` | ${detail}` : ''}`); };
const nav = (name) => page.locator('nav[aria-label="Ana gezinme"] button', { hasText: name });
const readSave = () => page.evaluate(async () => {
  const db = await new Promise((resolve, reject) => { const r = indexedDB.open('manager26', 1); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
  const entry = await new Promise((resolve, reject) => { const r = db.transaction('saves').objectStore('saves').get(1); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
  db.close(); return entry?.blob ?? null;
});
const inspectChoices = async (prefix) => {
  const all = page.locator(`[data-testid^="${prefix}-"]`);
  const first = page.getByTestId(`${prefix}-calm`), alternate = page.getByTestId(`${prefix}-calm-alt`);
  const firstText = await first.locator('.transfer-reply__label').textContent(), altText = await alternate.locator('.transfer-reply__label').textContent();
  const firstHint = await first.locator('.transfer-reply__hint').textContent(), altHint = await alternate.locator('.transfer-reply__hint').textContent();
  const mediaPairs = await Promise.all(['calm', 'witty', 'firm'].map(async (tone) => {
    const a = await page.getByTestId(`${prefix}-${tone}`).locator('.transfer-reply__tone').textContent();
    const b = await page.getByTestId(`${prefix}-${tone}-alt`).locator('.transfer-reply__tone').textContent();
    return [a, b].some((text) => text.includes('Ses kaydı var')) && [a, b].some((text) => text.includes('Yalnız yazı'));
  }));
  await alternate.click();
  const layout = await page.evaluate(() => ({ width: innerWidth, scroll: document.documentElement.scrollWidth }));
  return await all.count() === 6 && mediaPairs.every(Boolean) && firstText !== altText && firstHint === altHint
    && await alternate.getAttribute('aria-pressed') === 'true' && await first.getAttribute('aria-pressed') === 'false'
    && (await page.getByTestId('transfer-subtitle').textContent()).includes(altText.replace(/[“”]/g, '')) && layout.scroll <= layout.width;
};
const close = async (name) => page.getByRole('dialog', { name }).getByRole('button', { name: 'Kapat', exact: true }).click();
const openMore = async (name) => {
  await page.getByRole('button', { name: /^Diğer/ }).click();
  await page.getByRole('dialog', { name: 'Diğer piyasa bölümleri' }).getByRole('button', { name }).click();
};
try {
  await page.goto(base, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: /Başla|Kayıt Yuvaları/ }).first().click();
  await page.getByText('Yeni Kariyer — Yuva 1').first().click();
  await page.locator('input').first().fill('Ses Testi');
  await page.getByText('Eski Futbolcu').first().click();
  for (let i = 0; i < 6 && !(await page.getByText('Denizli Yeşilova').count()); i++) await page.getByRole('button', { name: 'Devam', exact: true }).first().click();
  await page.getByText('Denizli Yeşilova').first().click();
  await page.getByRole('button', { name: /Kulüp Brifingine Git/ }).click();
  await page.getByRole('button', { name: /Kariyeri Başlat/ }).click();
  await page.getByRole('button', { name: 'Anladım' }).first().click({ timeout: 2500 }).catch(() => {});
  await page.waitForFunction(async () => {
    const db = await new Promise((resolve, reject) => { const r = indexedDB.open('manager26', 1); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
    const entry = await new Promise((resolve, reject) => { const r = db.transaction('saves').objectStore('saves').get(1); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
    db.close(); return !!entry?.blob?.career;
  });
  await page.goto(base, { waitUntil: 'networkidle' });
  try { await page.getByRole('button', { name: /Devam Et/ }).first().waitFor({ timeout: 6000 }); }
  catch (error) {
    console.error('Kurulum ekranı:', page.url(), (await page.locator('body').innerText()).slice(0, 1000), 'kayıt:', !!(await readSave()));
    throw error;
  }
  const original = await readSave(), seed = 12345, day = original.career.day, ownId = `${original.career.clubId}_GK_0`;
  const tones = ['calm', 'witty', 'firm'];
  let mediaId = '', voicedTone = '';
  for (let i = 0; i < 2000 && !mediaId; i++) {
    const id = `fa_short_audio_${i}`, key = `${seed}|${day}|${id}`;
    const voiced = tones.find((tone) => managerTransferLine(tone, 'player', key).src);
    if (voiced && playerTransferLine(true, key, { round: 1, status: 'rotasyon' }).src) { mediaId = id; voicedTone = voiced; }
  }
  let offerId = '';
  for (let i = 0; i < 2000 && !offerId; i++) {
    const id = `short-sale-${i}`;
    if (buyerTransferLine(true, `${seed}|${id}|${ownId}`).src) offerId = id;
  }
  if (!mediaId || !offerId) throw new Error('Sesli test fikstürü bulunamadı');
  const template = genFreeAgent(831, 'kok', 2, 'FA');
  await page.evaluate(async ({ seed, mediaId, offerId, ownId, template }) => {
    const db = await new Promise((resolve, reject) => { const r = indexedDB.open('manager26', 1); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
    const entry = await new Promise((resolve, reject) => { const r = db.transaction('saves').objectStore('saves').get(1); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
    const b = entry.blob; b.career.seed = seed;
    b.extraPlayers.push({ ...template, id: mediaId, clubId: 'FA', name: 'Ses Fikstür Oyuncusu', foreign: false, wage: 20,
      contractYears: 0, ratings: { ...template.ratings, gen: 64 }, potential: 64, kitNumber: undefined });
    b.playerPatch[ownId] = { ...(b.playerPatch[ownId] ?? {}), wage: 150, contractYears: 1, kitNumber: 77 };
    b.budget.tb = 10; b.budget.wbExtra = (b.budget.wbExtra ?? 0) + 2;
    b.incomingOffers = [{ id: offerId, playerId: ownId, fromClubId: 'sakarya_vadi', fee: 2,
      day: b.career.day, expiresDay: b.career.day + 5, negotiable: true, state: 'open' }];
    await new Promise((resolve, reject) => { const tx = db.transaction('saves', 'readwrite'); tx.objectStore('saves').put(entry); tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error); });
    db.close();
  }, { seed, mediaId, offerId, ownId, template });
  await page.reload({ waitUntil: 'networkidle' });
  await page.getByRole('button', { name: /Devam Et/ }).first().click();
  const notice = page.getByRole('button', { name: 'Anladım' }).first();
  if (await notice.count()) await notice.click();
  await nav('Piyasa').click();
  await page.getByRole('button', { name: 'Oyuncu Ara' }).click();
  await page.getByPlaceholder('Oyuncu veya kulüp adı ara…').fill('Ses Fikstür Oyuncusu');
  await page.locator('article').filter({ hasText: 'Ses Fikstür Oyuncusu' }).getByRole('button', { name: 'Teklif', exact: true }).click();
  await page.getByTestId('transfer-send-seller').click();
  await page.getByRole('button', { name: 'Rotasyon', exact: true }).click();
  check('320 px alım görüşmesinde altı seçenek, alternatif ve altyazı çalışır', await inspectChoices('transfer-reply-player'));
  await page.getByTestId(`transfer-reply-player-${voicedTone}`).click();
  const playerLine = playerTransferLine(true, `${seed}|${day}|${mediaId}`, { round: 1, status: 'rotasyon' });
  await page.getByTestId('transfer-send-player').click();
  await page.waitForFunction(() => document.querySelector('[data-testid="transfer-theatre"]')?.getAttribute('data-speaking') === 'player', null, { timeout: 6000 });
  check('Kabulde seçilmiş erkek oyuncu kaydı ve birebir altyazı kullanılır', playerLine.id.startsWith('male-player-')
    && voices.some((url) => url.endsWith(playerLine.src)) && (await page.getByTestId('transfer-subtitle').textContent()).includes(playerLine.text));
  check('Oyuncu kabulü henüz imza değildir', await page.getByTestId('transfer-review').isVisible() && await page.getByTestId('transfer-sign').count() === 0);
  await page.getByTestId('transfer-review').click();
  check('İncelemede ayrıca seçilmiş erkek imza repliği ve manuel imza vardır', voices.some((url) => url.endsWith('/male-player-sign-ready.mp3'))
    && await page.getByTestId('transfer-sign').isEnabled() && await page.getByTestId('transfer-signing').count() === 0);
  await close('Transfer Görüşmesi');

  await openMore(/Gelen Teklifler/);
  await page.getByTestId(`sale-open-${offerId}`).click();
  check('320 px satış görüşmesinde altı seçenek ve alternatif çalışır', await inspectChoices('sale-reply'));
  const buyer = buyerTransferLine(true, `${seed}|${offerId}|${ownId}`);
  await page.getByTestId('sale-original').click();
  await page.waitForFunction(() => document.querySelector('[data-testid="transfer-theatre"]')?.getAttribute('data-speaking') === 'representative', null, { timeout: 6000 });
  check('Alıcı yanıtı seçilmiş erkek ses ve aynı metinle oynar; satış onaysız tamamlanmaz', buyer.id === 'male-buyer-accept'
    && voices.some((url) => url.endsWith(buyer.src)) && (await page.getByTestId('transfer-subtitle').textContent()).includes(buyer.text)
    && /henüz satılmadı/i.test(await page.getByTestId('sale-flow').innerText()));
  await close('Oyuncu Satışı Görüşmesi');

  await openMore('Sözleşmeler');
  await page.locator(`[data-testid="contract-player"][data-player-id="${ownId}"]`).getByRole('button', { name: 'Yenile' }).click();
  check('320 px yenilemede altı seçenek, aynı üslup ipucu ve alternatif çalışır', await inspectChoices('renewal-reply'));
  const renewal = playerRenewalLine(true, `${seed}|${day}|${ownId}`, { round: 1, offeredWage: 173, demand: 173 });
  await page.getByTestId('renewal-send').click();
  if (renewal.src) await page.waitForFunction(() => document.querySelector('[data-testid="transfer-theatre"]')?.getAttribute('data-speaking') === 'player', null, { timeout: 6000 });
  check('Yenilemede seçilen gerçek oyuncu yanıtı imzadan önce görünür', await page.getByTestId('renewal-flow').getAttribute('data-stage') === 'response'
    && (await page.getByTestId('transfer-subtitle').textContent()).includes(renewal.text)
    && (!renewal.src || (renewal.id.startsWith('male-player-') && voices.some((url) => url.endsWith(renewal.src))))
    && /Henüz imza atılmadı/.test(await page.getByTestId('renewal-flow').innerText()));
  await close('Sözleşme Yenileme');

  // Reopen the still-unsold player, then exercise the real confirmation and
  // the buying club's presentation. The player's old number is deliberately stale.
  await openMore(/Gelen Teklifler/);
  await page.getByTestId(`sale-open-${offerId}`).click();
  await page.getByTestId('sale-reply-calm').click();
  await page.getByTestId('sale-original').click();
  await page.getByTestId('sale-review').click();
  await page.getByTestId('sale-confirm').click();
  check('Satış imzadan sonra masada kalır; tanıtım ayrı açılır', await page.getByTestId('sale-signing').isVisible()
    && await page.getByTestId('sale-complete').count() === 0);
  await page.getByTestId('sale-open-reveal').click();
  const fanMessage = playerFanMessage(`${seed}|${offerId}|${ownId}`);
  check('320 px satış tanıtımında alıcı kulüp, numarasız forma ve yazılı taraftar mesajı doğru',
    await page.getByTestId('sale-complete').evaluate((el) => el.firstElementChild?.getAttribute('data-testid')) === 'transfer-reveal-moments'
    && (await page.getByTestId('sale-complete').innerText()).includes('Sakarya')
    && (await page.getByTestId('reveal-shirt').getAttribute('aria-label')).includes('Sakarya')
    && await page.getByTestId('reveal-shirt').locator('text').count() === 0
    && (await page.getByTestId('transfer-fan-message').innerText()).includes(fanMessage.text));
  await page.getByTestId('transfer-take-photo').click();
  check('320 px satış fotoğrafı gerçek alıcıyı gösterir, eski numarayı taşımaz', await page.getByTestId('transfer-photo').isVisible()
    && (await page.getByTestId('transfer-photo').innerText()).includes('Sakarya')
    && await page.getByTestId('transfer-photo').locator('svg text').count() === 0
    && await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.getByRole('button', { name: 'Transfer sesini kapat' }).click();
  const beforeMuted = voices.length;
  await page.getByTestId('transfer-play-fan-message').click();
  check('Sessiz satış sahnesinde mesaj altyazıda görünür, ses isteği yapılmaz', voices.length === beforeMuted
    && (await page.getByTestId('transfer-subtitle').innerText()).includes(fanMessage.text));
  await page.getByRole('button', { name: 'Transfer sesini aç' }).click();

  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  const assets = [
    ...readdirSync('public/assets/transfer/voice').filter((file) => file.startsWith('male-') && file.endsWith('.mp3')).map((file) => `/assets/transfer/voice/${file}`),
    ...readdirSync('public/assets/match/atmosphere').filter((file) => file.endsWith('.wav')).map((file) => `/assets/match/atmosphere/${file}`),
  ];
  await context.setOffline(true);
  await page.getByTestId('transfer-play-fan-message').click();
  await page.waitForFunction(() => document.querySelector('[data-testid="transfer-theatre"]')?.getAttribute('data-speaking') === 'player', null, { timeout: 6000 });
  check('Satışta taraftar mesajı çevrimdışı doğru oyuncu sesi ve altyazıyla oynar',
    (await page.getByTestId('transfer-subtitle').innerText()).includes(fanMessage.text)
    && await page.getByTestId('transfer-fan-message').getAttribute('data-line-id') === fanMessage.id && await page.evaluate(() => !navigator.onLine));
  const media = await page.evaluate(async (paths) => {
    const ctx = new AudioContext(), results = [];
    try {
      for (const path of paths) {
        try {
          const response = await fetch(path, { cache: 'reload' });
          const bytes = await response.arrayBuffer(), clip = await ctx.decodeAudioData(bytes);
          const samples = clip.getChannelData(0); let power = 0;
          for (let i = 0; i < samples.length; i += 10) power += samples[i] * samples[i];
          results.push({ path, ok: response.ok && clip.duration > 0.5 && clip.duration < 20 && Math.sqrt(power / Math.ceil(samples.length / 10)) > 0.0001, duration: clip.duration });
        } catch (error) { results.push({ path, ok: false, error: String(error) }); }
      }
    } finally { await ctx.close(); }
    return { offline: !navigator.onLine && !!navigator.serviceWorker.controller, results };
  }, assets);
  check('Çevrimdışı SW üzerinden 13 yeni MP3 ve dört WAV çözülür ve sessiz değildir', media.offline && assets.length === 17 && media.results.every((item) => item.ok),
    JSON.stringify(media.results.filter((item) => !item.ok)));
  check('Konuşmalar yalnız uygulamanın yerel kaynaklarından istenir; yakalanmamış hata yok', voices.length > 0 && voices.every((url) => url.startsWith(`${base}/assets/transfer/voice/`)) && errors.length === 0, errors.join(' | '));
} catch (error) {
  failed++;
  console.error('❌ Tarayıcı fikstürü:', error);
} finally {
  await browser.close();
}
console.log(`\nDAR DİYALOG VE SES TARAYICI KONTROLÜ: ${passed}/${passed + failed}`);
if (failed) process.exitCode = 1;
