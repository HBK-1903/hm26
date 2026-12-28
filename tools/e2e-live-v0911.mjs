// HM26 v0.9.13 — canlı maç konsolu, şut haritası ve taktiksel röntgen E2E
import { chromium } from 'playwright';
const executablePath = process.env.HM26_CHROMIUM;
const browser = await chromium.launch(executablePath ? { executablePath, args: ['--no-sandbox', '--single-process', '--no-zygote', '--disable-gpu', '--disable-dev-shm-usage'] } : {});
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, locale: 'tr' });
page.on('pageerror', (error) => console.error('Tarayıcı hatası:', error));
page.on('requestfailed', (request) => console.error('İstek başarısız:', request.url(), request.failure()?.errorText));
// Exercise the supported branch deterministically; this is an API stub, not a
// claim that desktop Chromium (or iOS) physically vibrated.
await page.addInitScript(() => Object.defineProperty(navigator, 'vibrate', { configurable: true, writable: true, value: () => true }));
let fail = 0, total = 0;
const ok = (n, c, x = '') => { total++; console.log((c ? '✅ ' : '❌ ') + n + (x ? ` | ${x}` : '')); if (!c) fail++; };
const tap = (l) => l.first().click({ force: true, timeout: 9000 });

await page.goto('http://localhost:4173', { waitUntil: 'networkidle' });
await page.getByRole('button', { name: /Başla|Kayıt Yuvaları/ }).first().click({ force: true });
await page.getByText(/Yeni Kariyer — Yuva 1/).first().click({ force: true });
await page.locator('input').first().fill('Motor Testi');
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
for (let d = 0; d < 10; d++) {
  const next = page.getByRole('button', { name: /Sonraki Gün/ });
  if (!(await next.count())) break;
  await next.first().click();
  // Olaysız günlerde özet açılmaz (P1.1); yalnız dikkat isteyen günde modal kapatılır.
  const summary = page.getByRole('dialog', { name: 'Gün Sonu Özeti' });
  if (await summary.waitFor({ state: 'visible', timeout: 1500 }).then(() => true, () => false)) {
    await summary.getByRole('button', { name: 'Tamam', exact: true }).click();
  }
}
await page.getByRole('button', { name: /Maç Merkezine Git/ }).last().click();
const startMatch = page.getByRole('button', { name: /Maça Başla/ }).first();
await startMatch.waitFor();
if (!(await startMatch.isEnabled())) throw new Error('Maç günü henüz gelmedi; hazırlıkta başlatma devre dışı.');
await startMatch.click();
await page.getByRole('timer').waitFor({ timeout: 15000 }).catch(async (error) => {
  console.error('Maç açılmadı; görünür ekran:', (await page.locator('body').innerText()).slice(0, 3000));
  console.error('Oturum kurtarma bayrakları:', await page.evaluate(() => ({ ...sessionStorage })));
  throw error;
});
const liveText = await page.locator('body').innerText();
ok('B1 sabit skorbug beklenen gol/şut/isabet/korner metrikleri', ['BEKLENEN GOL (xG)', 'ŞUT', 'İSABETLİ ŞUT', 'KORNER'].every((x) => liveText.includes(x)) && await page.getByRole('button', { name: 'Maçı duraklat' }).count() === 1);
ok('B2 süre ve hız kontrolleri sabit skorbugda', await page.getByRole('group', { name: 'Maç oynatma hızı' }).getByRole('button').count() === 4 && /\d+:\d+/.test(liveText));
const tablist = page.getByRole('tablist', { name: 'Maç konsolu sekmeleri' });
ok('B3 altı erişilebilir konsol sekmesi', await tablist.getByRole('tab').count() === 6);
await page.getByRole('button', { name: 'Kenar Talimatı' }).click({ force: true });
let panelText = await page.locator('body').innerText();
ok('B4 dağınık komutlar Kenar Talimatı sheet’inde', /Yüklenin/.test(panelText) && /Tempoyu düşür/.test(panelText) && /Karar bekleniyor/.test(panelText) && ['Skoru koru', 'Dengeli', 'Hücum', 'Tam hücum'].every((x) => panelText.includes(x)));
const hapticsSwitch = page.getByRole('switch', { name: 'Maç haptikleri' });
const hapticsInitial = await hapticsSwitch.getAttribute('aria-checked');
await hapticsSwitch.click({ force: true });
const hapticsOff = await hapticsSwitch.getAttribute('aria-checked') === 'false';
await hapticsSwitch.click({ force: true });
const hapticsRestored = await hapticsSwitch.getAttribute('aria-checked') === hapticsInitial;
ok('W3 haptik tercihi değiştirilebilir ve aynı oturumda geri yüklenebilir', hapticsInitial === 'true' && hapticsOff && hapticsRestored);
await page.emulateMedia({ reducedMotion: 'reduce' });
// Media-query change events and React rendering are asynchronous: wait for the
// actual control to reflect the OS preference instead of racing that update.
await page.waitForFunction(() => document.querySelector('[role="switch"][aria-label="Maç haptikleri"]')?.textContent?.includes('Azaltılmış hareket ayarı titreşimi engelliyor'));
await hapticsSwitch.click({ force: true });
const reducedMotionNote = /Azaltılmış hareket ayarı titreşimi engelliyor/.test(await hapticsSwitch.innerText());
await hapticsSwitch.click({ force: true });
await page.emulateMedia({ reducedMotion: 'no-preference' });
await page.waitForFunction(() => !document.querySelector('[role="switch"][aria-label="Maç haptikleri"]')?.textContent?.includes('Azaltılmış hareket ayarı titreşimi engelliyor'));
const noteCleared = !/Azaltılmış hareket ayarı titreşimi engelliyor/.test(await hapticsSwitch.innerText());
ok('W3 sistem hareket tercihi titreşim engeli uyarısını açıp kapatır', reducedMotionNote && noteCleared);
await page.getByRole('dialog', { name: 'Kenar Talimatı' }).getByRole('button', { name: 'Kapat', exact: true }).last().click();
await page.getByRole('tab', { name: 'Reytingler ve Karne' }).click();
const ratingsDialog = page.getByRole('dialog', { name: 'Reytingler ve Karne' });
const livePlayerRows = await ratingsDialog.locator('[data-live-player-id]').allTextContents();
const positionCopyOk = livePlayerRows.length === 22 && livePlayerRows.every((text) => text.includes('Doğal mevki:') && text.includes('Maç görevi:') && !/(?:Doğal mevki|Maç görevi):\s*(?:GK|CB|FB|WB|DM|CM|AM|WG|ST)\b/.test(text));
const fullClubNamesOk = await Promise.all(['home', 'away'].map(async (side) => {
  const heading = page.locator(`[data-score-club="${side}"] b`);
  return !!(await heading.textContent())?.trim() && (await heading.getAttribute('title')) === (await heading.textContent())?.trim();
})).then((values) => values.every(Boolean));
ok('B5 canlı oyuncu karnesi forma numarası, doğal mevki ve maç görevini ayrı gösterir', /Canlı Reytingler & Karne/.test(await page.locator('body').innerText()) && livePlayerRows.length === 22 && positionCopyOk && await page.getByText('Kondisyon', { exact: true }).count() >= 10 && fullClubNamesOk);
await ratingsDialog.getByRole('button', { name: 'Analiz', exact: true }).click();
ok('B6 analiz sekmesinde gerçek şut haritası ve kanal özeti var', await page.getByRole('img', { name: /Canlı şut haritası/ }).count() === 1 && /Sol \d+%/.test(await page.locator('body').innerText()));
await page.getByRole('dialog', { name: 'Analiz ve Şut Haritası' }).getByRole('button', { name: 'Puan', exact: true }).click();
const projectedLeagueTable = page.getByRole('table', { name: 'Canlı lig tablosu' });
const projectedTableText = await projectedLeagueTable.innerText();
const matchClubNames = await Promise.all(['home', 'away'].map((side) => page.locator(`[data-score-club="${side}"] b`).textContent()));
const projectedClubCells = await projectedLeagueTable.locator('[role="cell"][title]').evaluateAll((cells) => cells.map((cell) => ({ title: cell.getAttribute('title'), text: cell.textContent?.trim() })));
const projectedMatchRows = await projectedLeagueTable.locator('[data-match-club="true"]').allInnerTexts();
const projectedLeagueLabels = {
  notCommitted: /KAYDEDİLMEDİ/.test(await page.locator('body').innerText()),
  explanation: /geçici|lig puanlarını değiştirmez/.test(await page.locator('body').innerText()),
  teamHeader: await projectedLeagueTable.getByRole('columnheader', { name: 'Takım', exact: true }).count(),
  playedHeader: await projectedLeagueTable.getByRole('columnheader', { name: 'Oynanan maç' }).count(),
  allClubNamesFull: projectedClubCells.length > 0 && projectedClubCells.every((club) => !!club.title && club.text === club.title),
  matchLeagueRows: projectedMatchRows.map((row) => ({ row, sameLeagueMatchClub: matchClubNames.some((name) => !!name && row.includes(name)) })),
};
ok('B7 canlı lig tablosu geçici olduğu açıklanır; tam takım adları ve sütun başlıkları görünür', projectedLeagueLabels.notCommitted && projectedLeagueLabels.explanation && projectedLeagueLabels.teamHeader === 1 && projectedLeagueLabels.playedHeader === 1 && projectedLeagueLabels.allClubNamesFull && projectedLeagueLabels.matchLeagueRows.length > 0 && projectedLeagueLabels.matchLeagueRows.every((row) => row.sameLeagueMatchClub), JSON.stringify(projectedLeagueLabels));
await page.getByRole('dialog', { name: 'Canlı Puan Durumu' }).getByRole('button', { name: 'Kapat', exact: true }).click();
const heatButton = page.getByRole('button', { name: /Isı Haritası/ });
await heatButton.click({ force: true });
ok('B8 gerçek possession verisi ısı haritası kontrolü', await heatButton.getAttribute('aria-pressed') === 'true');
const canvas = page.locator('canvas').first();
const canvasCount = await page.locator('canvas').count();
ok('B9 Phaser saha canvas oluşturuldu', canvasCount >= 1, `canvas=${canvasCount}`);
const canvasLabel = await canvas.getAttribute('aria-label');
ok('B10 Canlı saha canvas erişilebilir ad taşıyor', canvasCount >= 1 && /Canlı futbol sahası/.test(canvasLabel ?? ''), `label=${canvasLabel ?? 'yok'}`);
await page.screenshot({ path: '_shots/v0913-live-active.png' });
await page.getByRole('button', { name: 'Maçı duraklat' }).click({ force: true });
await page.waitForFunction(() => document.querySelector('[data-testid="live-phaser"]')?.getAttribute('data-paused') === 'true');
await page.waitForTimeout(150);
const pausedClock = await page.getByRole('timer').innerText();
const frozenFrame1 = await canvas.screenshot();
await page.waitForTimeout(300);
const frozenFrame2 = await canvas.screenshot();
ok('W4 duraklatma gerçek maçta hem saati hem saha görüntüsünü dondurur', pausedClock === await page.getByRole('timer').innerText() && frozenFrame1.equals(frozenFrame2));
await page.emulateMedia({ reducedMotion: 'reduce' });
await page.waitForFunction(() => document.querySelector('[data-testid="live-phaser"]')?.getAttribute('data-reduced-motion') === 'true');
ok('W4 sistem hareket tercihi maç duraklatılmışken de anında uygulanır', await page.getByTestId('live-phaser').getAttribute('data-reduced-motion') === 'true');
await page.emulateMedia({ reducedMotion: 'no-preference' });
await page.waitForFunction(() => document.querySelector('[data-testid="live-phaser"]')?.getAttribute('data-reduced-motion') === 'false');
await page.getByRole('tab', { name: 'Reytingler ve Karne' }).click();
await page.getByRole('dialog', { name: 'Reytingler ve Karne' }).getByRole('button', { name: 'Kapat', exact: true }).click();
await page.locator('canvas[aria-label*="Canlı futbol sahası"]').waitFor();
ok('W4 duraklatılmış maçta saha sekmesine dönünce görüntü yeniden açılır', await page.getByTestId('live-phaser').getAttribute('data-paused') === 'true' && pausedClock === await page.getByRole('timer').innerText());
await page.getByRole('button', { name: 'Maça devam et' }).click({ force: true });
await page.getByRole('button', { name: '4 kat hız' }).click({ force: true });
await page.getByRole('tab', { name: 'Spiker ve Maç Günlüğü' }).click({ force: true });
await page.waitForTimeout(2500);
const early = await page.locator('[role="log"][aria-label="Maç olay akışı"] > div > div.flex').allTextContents();
// Events within one engine step are now broadcast separately; at 4x a busy
// half is not guaranteed to finish in a fixed number of wall-clock seconds.
// Real injury/card/VAR decisions also pause the clock until explicitly handled.
let reachedHalf = false;
const resolvedDecisions = [];
for (let i = 0; i < 20 && !reachedHalf; i++) {
  const state = await page.waitForFunction(() => {
    const titles = [...document.querySelectorAll('[role="dialog"]')].map((dialog) => dialog.querySelector('h2')?.textContent ?? '');
    if (titles.some((title) => title.includes('Devre Arası'))) return 'half';
    if (titles.some((title) => title.includes('Sakatlık Kararı'))) return 'injury';
    if (titles.some((title) => title.includes('VAR İncelemesi'))) return 'var';
    if (titles.some((title) => title.includes('Karar Anı'))) return 'card';
    if ([...document.querySelectorAll('button')].some((button) => button.textContent?.includes('Maç Sonu Röportajına Geç'))) return 'done';
    return false;
  }, null, { timeout: 180000, polling: 100 }).then((handle) => handle.jsonValue());
  if (state === 'half') { reachedHalf = true; break; }
  if (state === 'done') throw new Error('Maç devre konuşması görülmeden tamamlandı');
  resolvedDecisions.push(state);
  const dialog = page.getByRole('dialog', { name: state === 'injury' ? 'Sakatlık Kararı' : state === 'var' ? 'VAR İncelemesi' : 'Karar Anı' });
  await dialog.getByRole('button', { name: state === 'injury' ? /Dönüşünü bekle/ : 'Devam Et', exact: state !== 'injury' }).click();
}
if (!reachedHalf) throw new Error(`Devre konuşması gelmedi; çözülen kararlar: ${resolvedDecisions.join(', ')}`);

const lines = await page.locator('[role="log"][aria-label="Maç olay akışı"] > div > div.flex').allTextContents();
ok('C1 Akış: ilk devre sonunda ≥12 olay', lines.length >= 12, `satir=${lines.length}`);
ok('C2 Akış: "Maç başladı" açılış satırı mevcut (ilk 3sn)', early.some((t) => /Maç başladı/.test(t)));
const namePat = /[A-ZÇĞİÖŞÜ][a-zçğıöşü]{2,}/;
const infoLines = lines.filter((t) => !/Maç başladı|devam ediyor|Yayın/.test(t));
const named = infoLines.filter((t) => namePat.test(t.replace(/^\s*\|'?\d+'?\s*/, '')));
ok('C3 Akış: info/danger olaylarının ≥%55\'i oyuncu adı içeriyor', named.length / Math.max(1, infoLines.length) >= 0.55, `${named.length}/${infoLines.length}`);
ok('C4 Akış: pas zinciri veya pozisyon-anlatımı mevcut (→ / bindirdi / oyunu çevirdi / baskı altında)', lines.some((t) => /→|bindirdi|oyunu çevirdi|baskı altında|ortaya hareketlendi|ekarte/.test(t)));
ok('C5 Akış: "undefined" veya bozuk metin yok', !lines.some((t) => /undefined|NaN|\[object/.test(t)));
const selfSwitch = lines.filter((t) => { const m = t.match(/(\w+) oyunu çevirdi — (\w+) ters kanatta/); return m && m[1] === m[2]; });
ok('C6 Akış: kendi-kendine "oyunu çevirdi" artığı yok', selfSwitch.length === 0, selfSwitch[0] ?? '');
const uniq = new Set(lines.map((t) => t.replace(/^\d+'\s*/, '')));
ok('C7 Akış: şablon çeşitliliği — 12 satırda ≥6 farklı metin', uniq.size >= Math.min(6, lines.length), `tekil=${uniq.size}/${lines.length}`);
await page.getByText('Devre Arası · Soyunma Odası', { exact: true }).waitFor();
const talkChoices = await Promise.all(['Hırs ver', 'Sakinleştir', 'Sessiz kal'].map(async (name) => await page.getByRole('button', { name: new RegExp(name) }).count() > 0)).then((values) => values.every(Boolean));
ok('W3 devre arası tek-seferlik takım konuşması üç karar sunuyor', talkChoices);
await page.getByRole('button', { name: /Sakinleştir/ }).click({ force: true });
await page.waitForTimeout(350);
const talkFeed = await page.locator('[role="log"][aria-label="Maç olay akışı"]').innerText();
ok('W3 seçilen konuşma maç günlüğüne tek kez yazılır ve oyun devam eder', /sakin konuşma seçildi/.test(talkFeed) && await page.getByText('Devre Arası · Soyunma Odası', { exact: true }).count() === 0);
console.log('='.repeat(60));
lines.slice(0, 20).forEach((t) => console.log('  ' + t.replace(/\s+/g, ' ').slice(0, 110)));
console.log('='.repeat(60));
// The screenshot is a review artifact, taken only after the live-flow checks.
// Freeze the match so a continuously changing canvas cannot race capture.
await page.getByRole('dialog', { name: 'Spiker ve Maç Günlüğü' }).getByRole('button', { name: 'Kapat', exact: true }).click();
const pauseBeforeCapture = page.getByRole('button', { name: 'Maçı duraklat' });
if (await pauseBeforeCapture.count()) await pauseBeforeCapture.click();
await page.getByRole('tab', { name: 'Spiker ve Maç Günlüğü' }).click();
await page.screenshot({ path: '_shots/c-live-narration.png' });
console.log(`\nE2E-LIVE-V0913: ${total - fail}/${total} geçti${fail ? ` — ${fail} BAŞARISIZ` : ''}`);
await browser.close();
process.exit(fail ? 1 : 0);
