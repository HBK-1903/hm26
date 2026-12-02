// Gerçek tarayıcı: yeni kariyer → piyasa → sesli transfer sahnesi → kayıt / çevrimdışı varlıklar.
// Standart Playwright Chromium veya HM26_CHROMIUM=/path/to/chromium ile çalışır.
import { chromium } from 'playwright';
import { mkdirSync, readdirSync } from 'node:fs';
import { tsImport } from 'tsx/esm/api';

// Deliberately select a real market candidate with both media modes; never
// assume every deterministic dialogue option has an audio recording.
const { managerTransferLine, playerTransferLine, playerFanMessage } = await tsImport('../src/data/transferVoices.ts', import.meta.url);
const { genFreeAgent } = await tsImport('../src/data/gen.ts', import.meta.url);

const base = process.env.HM26_BASE_URL || 'http://127.0.0.1:4173';
const executablePath = process.env.HM26_CHROMIUM;
const browser = await chromium.launch(executablePath ? { executablePath, args: ['--no-sandbox', '--single-process', '--no-zygote', '--disable-dev-shm-usage'], headless: true } : {});
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'tr' });
const page = await context.newPage();
const errors = [];
const voiceRequests = [];
page.on('pageerror', (error) => errors.push(error.message));
page.on('request', (request) => { if (request.url().includes('/assets/transfer/voice/')) voiceRequests.push(request.url()); });
let passed = 0, failed = 0;
const check = (name, condition, detail = '') => { console.log(`${condition ? '✅' : '❌'} ${name}${detail ? ` | ${detail}` : ''}`); condition ? passed++ : failed++; };
const screenshot = async (name) => {
  if (!process.env.HM26_SCREENSHOTS) return;
  mkdirSync(process.env.HM26_SCREENSHOTS, { recursive: true });
  await page.screenshot({ path: `${process.env.HM26_SCREENSHOTS}/${name}.png` });
};
const text = () => page.locator('body').innerText();

try {
  await page.goto(base, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: /Başla|Kayıt Yuvaları/ }).first().click();
  await page.getByText(/Yeni Kariyer — Yuva 1/).first().click();
  await page.locator('input').first().fill('Transfer Testi');
  await page.getByText('Eski Futbolcu').first().click();
  for (let i = 0; i < 6; i++) {
    if (await page.getByText('Denizli Yeşilova').count()) break;
    await page.getByRole('button', { name: /^Devam$/ }).first().click();
  }
  await page.getByText('Denizli Yeşilova').first().click();
  await page.getByRole('button', { name: /Kulüp Brifingine Git/ }).click();
  await page.getByRole('button', { name: /Kariyeri Başlat/ }).click();
  await page.getByRole('button', { name: 'Anladım' }).first().click({ timeout: 3000 }).catch(() => {});
  await page.locator('nav[aria-label="Ana gezinme"] button', { hasText: 'Piyasa' }).click();
  await page.getByRole('button', { name: 'Oyuncu Ara' }).click();
  await page.locator('button[data-filter="free"]').click();
  const readCareer = () => page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => { const r = indexedDB.open('manager26', 1); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
    const entry = await new Promise((resolve, reject) => { const r = db.transaction('saves').objectStore('saves').get(1); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
    db.close(); return entry?.blob?.career ?? null;
  });
  let career;
  for (let attempt = 0; attempt < 100 && !career; attempt++) { career = await readCareer(); if (!career) await page.waitForTimeout(100); }
  if (!career) throw new Error('Ses fikstürü için kariyer kaydı bulunamadı');
  const candidates = page.locator('article').filter({ hasText: 'Yerli oyuncu' }).filter({ hasText: 'Bedelsiz' });
  let chosen = null, recordedTone = '', writtenTone = '';
  const tones = ['calm', 'witty', 'firm'];
  for (let batch = 0; batch < 20 && !chosen; batch++) {
    for (let i = 0; i < await candidates.count(); i++) {
      const row = candidates.nth(i);
      const rowText = await row.innerText();
      const gen = Number((rowText.match(/(\d+)\s*GEN/) || [])[1]);
      if (!gen || gen > 64) continue;
      const key = `${career.seed}|${career.day}|${await row.getAttribute('data-player-id')}`;
      const voiced = tones.find((tone) => managerTransferLine(tone, 'player', key).src);
      const written = tones.find((tone) => !managerTransferLine(tone, 'player', key).src);
      const reply = playerTransferLine(true, key, { round: 1, status: 'rotasyon' });
      if (voiced && written && reply.src) { chosen = row; recordedTone = voiced; writtenTone = written; break; }
    }
    if (!chosen) {
      const more = page.getByRole('button', { name: /Daha fazla oyuncu göster/ });
      if (!await more.count()) break;
      await more.click();
    }
  }
  if (!chosen) {
    // Some random careers have very few affordable natural candidates. Add a
    // test-only free agent to this browser's private save, just as the star
    // fixture below does, and keep the actual market/negotiation UI in use.
    let mediaId = '';
    for (let i = 0; i < 5000 && !mediaId; i++) {
      const id = `fa_e2e_media_${i}`, key = `${career.seed}|${career.day}|${id}`;
      const voiced = tones.find((tone) => managerTransferLine(tone, 'player', key).src);
      const written = tones.find((tone) => !managerTransferLine(tone, 'player', key).src);
      if (voiced && written && playerTransferLine(true, key, { round: 1, status: 'rotasyon' }).src) {
        mediaId = id; recordedTone = voiced; writtenTone = written;
      }
    }
    if (!mediaId) throw new Error('Kayıtlı ve yazılı replikli test oyuncusu oluşturulamadı');
    await page.goto(base, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: /Devam Et/ }).first().waitFor();
    await page.waitForTimeout(400);
    const template = genFreeAgent(831, 'kok', 2, 'FA');
    await page.evaluate(async ({ id, template }) => {
      const db = await new Promise((resolve, reject) => { const r = indexedDB.open('manager26', 1); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
      const entry = await new Promise((resolve, reject) => { const r = db.transaction('saves').objectStore('saves').get(1); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
      entry.blob.extraPlayers.push({ ...template, id, clubId: 'FA', name: 'Medya Test Oyuncusu', foreign: false, wage: 20, contractYears: 0,
        ratings: { ...template.ratings, gen: 64 }, potential: 64, kitNumber: undefined });
      await new Promise((resolve, reject) => { const tx = db.transaction('saves', 'readwrite'); tx.objectStore('saves').put(entry); tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error); });
      db.close();
    }, { id: mediaId, template });
    await page.reload({ waitUntil: 'networkidle' });
    await page.getByRole('button', { name: /Devam Et/ }).first().click();
    await page.getByRole('button', { name: 'Anladım' }).first().click({ timeout: 2000 }).catch(() => {});
    await page.locator('nav[aria-label="Ana gezinme"] button', { hasText: 'Piyasa' }).click();
    await page.getByRole('button', { name: 'Oyuncu Ara' }).click();
    await page.getByPlaceholder('Oyuncu veya kulüp adı ara…').fill('Medya Test Oyuncusu');
    chosen = page.locator('article').filter({ hasText: 'Medya Test Oyuncusu' }).first();
    console.log(`Medya testi için özel serbest oyuncu: ${mediaId}`);
  }
  const selectedRow = await chosen.innerText();
  const selectedPlayerId = await chosen.getAttribute('data-player-id');
  const selectedFanMessage = playerFanMessage(`${career.seed}|${career.day}|${selectedPlayerId}`);
  await chosen.getByRole('button', { name: 'Teklif', exact: true }).click();
  check('Piyasa kartından hareketli transfer masası açıldı', await page.getByTestId('transfer-flow').getAttribute('data-stage') === 'offer' && await page.getByTestId('transfer-theatre').getAttribute('data-scene') === 'negotiation');
  check('Serbest oyuncu görüşmesi kendi çizimli ortamıyla açılır', await page.getByTestId('transfer-theatre').getAttribute('data-atmosphere') === 'player' && await page.getByTestId('scene-backdrop').getAttribute('aria-hidden') === 'true');
  await screenshot('01-offer');
  const metrics = await page.evaluate(() => ({ width: innerWidth, scrollWidth: document.documentElement.scrollWidth, stage: document.querySelector('[data-testid="transfer-theatre"]')?.getBoundingClientRect().width }));
  check('390 px mobil ekranda yatay taşma yok ve sahne görünür', metrics.scrollWidth <= metrics.width && metrics.stage > 250, JSON.stringify(metrics));
  await page.getByTestId('transfer-send-seller').click();
  await page.getByRole('button', { name: 'Rotasyon', exact: true }).click();
  const writtenButton = page.getByTestId(`transfer-reply-player-${writtenTone}`);
  const voicedButton = page.getByTestId(`transfer-reply-player-${recordedTone}`);
  const requestsBeforeWritten = voiceRequests.length;
  await writtenButton.click();
  const writtenReply = (await writtenButton.locator('.transfer-reply__label').innerText()).replace(/[“”]/g, '');
  const writtenInfo = { label: await writtenButton.locator('.transfer-reply__tone').textContent(), selected: await writtenButton.getAttribute('aria-pressed'),
    subtitle: await page.getByTestId('transfer-subtitle').innerText(), reply: writtenReply,
    speaker: await page.getByTestId('transfer-theatre').getAttribute('data-speaking'),
    replay: await page.getByRole('button', { name: 'Son repliği tekrar dinle' }).count(), extraRequests: voiceRequests.length - requestsBeforeWritten };
  check('Yazılı seçenek gerçek tarayıcıda sessiz, seçili ve altyazısıyla aynı',
    writtenInfo.label.includes('Yalnız yazı') && writtenInfo.selected === 'true' && writtenInfo.subtitle.includes(writtenInfo.reply)
    && writtenInfo.subtitle.includes('Bu replik yazılıdır.') && writtenInfo.speaker === 'none' && writtenInfo.replay === 0 && writtenInfo.extraRequests === 0, JSON.stringify(writtenInfo));
  await voicedButton.click();
  const reply = await voicedButton.locator('.transfer-reply__label').innerText();
  const subtitle = await page.getByTestId('transfer-subtitle').innerText();
  check('Kayıtlı seçilen konuşma gerçek tarayıcıda altyazıya yansıyor', (await voicedButton.locator('.transfer-reply__tone').textContent()).includes('Ses kaydı var') && subtitle.includes(reply.replace(/[“”]/g, '')));
  await page.waitForFunction(() => document.querySelector('[data-testid="transfer-theatre"]')?.getAttribute('data-speaking') === 'manager', null, { timeout: 5000 });
  const visibleScene = await page.evaluate(() => {
    const scene = document.querySelector('[data-testid="transfer-theatre"]');
    const scroll = document.querySelector('[data-testid="cinematic-decisions"]');
    const subtitle = document.querySelector('[data-testid="transfer-subtitle"]');
    const sceneBox = scene?.getBoundingClientRect(), scrollBox = scroll?.getBoundingClientRect(), subtitleBox = subtitle?.getBoundingClientRect();
    return { speaker: scene?.getAttribute('data-speaking'), mainActors: scene?.querySelectorAll('.transfer-puppet.is-talking').length,
      sceneTop: sceneBox?.top, sceneBottom: sceneBox?.bottom, subtitleTop: subtitleBox?.top, subtitleBottom: subtitleBox?.bottom,
      scrollTop: scrollBox?.top, scrollY: scroll?.scrollTop, viewportHeight: innerHeight };
  });
  check('Mobilde form kayarken sahne, gerçek konuşmacı ve altyazı görünür kalır', visibleScene.speaker === 'manager' && visibleScene.mainActors === 1 && visibleScene.scrollY > 0 && visibleScene.sceneTop >= 0 && visibleScene.sceneBottom <= visibleScene.subtitleTop + 1 && visibleScene.subtitleBottom <= visibleScene.scrollTop + 1 && visibleScene.scrollTop < visibleScene.viewportHeight, JSON.stringify(visibleScene));
  await screenshot('02-speaking-scene');
  await page.getByRole('button', { name: 'Repliği atla' }).click();
  check('Repliği atla hareketi durdurur, altyazı ve seçilen cevap kalır', await page.getByTestId('transfer-theatre').getAttribute('data-speaking') === 'none' && await voicedButton.getAttribute('aria-pressed') === 'true' && (await page.getByTestId('transfer-subtitle').innerText()).includes(reply.replace(/[“”]/g, '')));
  const voiceInfo = await page.evaluate(() => ({
    audio: performance.getEntriesByType('resource').map((entry) => entry.name).filter((url) => url.includes('/assets/transfer/voice/')).at(-1) || null,
    codec: document.createElement('audio').canPlayType('audio/mpeg'),
    settings: localStorage.getItem('m26_audio'),
  }));
  check('Türkçe ses dosyası yerel kaynaktan yükleniyor', voiceRequests.some((url) => url.startsWith(base)), JSON.stringify({ ...voiceInfo, requests: voiceRequests }));
  await screenshot('02-player');
  await page.getByTestId('transfer-send-player').click();
  await page.waitForFunction(() => document.querySelector('[data-testid="transfer-theatre"]')?.getAttribute('data-speaking') === 'player', null, { timeout: 5000 });
  check('Oyuncu yanıtı yalnız oyuncunun yüzünü konuşturur', await page.locator('[data-testid="transfer-theatre"] .transfer-puppet--opponent.is-talking').count() === 1 && await page.locator('[data-testid="transfer-theatre"] .transfer-puppet--manager.is-talking').count() === 0);
  await page.getByTestId('transfer-review').click();
  check('İmza öncesi şartlar ekranda ve onay kullanıcıda', await page.getByTestId('transfer-flow').getAttribute('data-stage') === 'review' && await page.getByTestId('transfer-sign').isEnabled());
  await screenshot('03-review');
  await page.getByTestId('transfer-sign').dispatchEvent('click', { detail: 2 });
  check('Önceki çift tıklama son imza yerine geçmez', await page.getByTestId('transfer-flow').getAttribute('data-stage') === 'review' && await page.getByTestId('transfer-signing').count() === 0);
  await page.getByTestId('transfer-sign').dblclick();
  await page.waitForFunction(() => { const flow = document.querySelector('[data-testid="transfer-flow"]'); return !flow || flow.getAttribute('data-stage') === 'signed'; });
  const signingState = await page.evaluate(() => ({
    stage: document.querySelector('[data-testid="transfer-flow"]')?.getAttribute('data-stage') ?? null,
    scene: document.querySelector('[data-testid="transfer-theatre"]')?.getAttribute('data-scene') ?? null,
    beat: document.querySelector('[data-testid="transfer-theatre"]')?.getAttribute('data-beat') ?? null,
    signing: !!document.querySelector('[data-testid="transfer-signing"]'),
    reveal: !!document.querySelector('[data-testid="transfer-complete"]'),
    message: document.body.innerText.slice(-500),
  }));
  check('İmza sonrası masa sahnesi kullanıcı kararına kadar kalır', signingState.signing && signingState.beat === 'signed' && signingState.scene === 'negotiation' && !signingState.reveal, JSON.stringify(signingState));
  check('Transfer imzasında görüşmeden farklı, sözleşmeli ortam açılır', await page.getByTestId('transfer-theatre').getAttribute('data-atmosphere') === 'sign-transfer');
  if (!signingState.signing) throw new Error(`İmza sahnesi açılamadı: ${JSON.stringify(signingState)}`);
  await page.getByTestId('transfer-open-reveal').dispatchEvent('click', { detail: 2 });
  check('İmzadaki çift tıklama tanıtıma yanlışlıkla geçirmez', await page.getByTestId('transfer-signing').isVisible() && await page.getByTestId('transfer-complete').count() === 0);
  check('İmzada kalem ve mürekkep eşzamanlı hareket eder', await page.getByTestId('signing-pen').evaluate((el) => getComputedStyle(el).animationName === 'transfer-pen-write') && await page.getByTestId('signing-ink-reveal').evaluate((el) => getComputedStyle(el).animationName === 'transfer-ink'));
  check('Transfer imzasında yalnız kalem ve belge; karakterlerde baş ve omuzlar görünür', await page.getByTestId('signing-illustration').count() === 1 && await page.getByTestId('signing-pen-tip').count() === 1 && await page.getByTestId('signing-hand').count() === 0 && await page.locator('.transfer-puppet__torso').count() === 2 && await page.locator('.transfer-puppet__arm, .transfer-puppet__wave-arm').count() === 0);
  await page.waitForFunction(() => document.querySelector('[data-testid="transfer-theatre"]')?.getAttribute('data-shot') === 'table', null, { timeout: 5000 });
  check('İmzaya kısa masa yakınlaşması, kullanıcıya bırakılan tanıtım düğmesini engellemez', await page.getByTestId('transfer-open-reveal').isEnabled() && await page.getByTestId('transfer-theatre').getAttribute('data-shot') === 'table');
  check('Mobil masa yakınlaşmasında kişi etiketleri sahne başlığını örtmez', await page.locator('.transfer-theatre__actor > span').first().evaluate((el) => getComputedStyle(el).visibility === 'hidden'));
  await page.setViewportSize({ width:320, height:480 });
  const longVenue = await page.evaluate(() => {
    const venue = document.querySelector('.transfer-theatre__venue'), previous = venue.textContent;
    const theatre = document.querySelector('[data-testid="transfer-theatre"]'), previousShot = theatre.dataset.shot;
    const world = document.querySelector('.transfer-theatre__world');
    venue.textContent = 'Erzurum Palandöken Gücü'; theatre.dataset.shot = 'table'; world.style.transition = 'none';
    const box = (el) => { const r = el.getBoundingClientRect(); return {left:r.left,right:r.right,top:r.top,bottom:r.bottom}; };
    const heading = box(document.querySelector('.transfer-theatre__heading > div'));
    const faces = [...document.querySelectorAll('.transfer-puppet__head')].map(box);
    const overlaps = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
    const result = { facesClear:faces.length === 2 && faces.every((face) => !overlaps(face, heading)), zoom:new DOMMatrix(getComputedStyle(world).transform).a };
    venue.textContent = previous; theatre.dataset.shot = previousShot; world.style.removeProperty('transition'); return result;
  });
  check('Uzun kulüp adı kısa ekranda masa yakınlaşmasında yüzleri örtmez', longVenue.facesClear && longVenue.zoom > 1, JSON.stringify(longVenue));
  await page.setViewportSize({ width:390, height:844 });
  await page.getByTestId('cinematic-camera-toggle').click();
  check('İmzadaysa sabit kamera seçimi masayı geniş kadraja döndürür', await page.getByTestId('transfer-theatre').getAttribute('data-shot') === 'wide' && await page.getByTestId('signing-illustration').isVisible() && await page.locator('.transfer-theatre__actor > span').first().evaluate((el) => getComputedStyle(el).visibility === 'visible'));
  await page.waitForFunction(() => getComputedStyle(document.querySelector('.transfer-theatre__world')).transform === 'none');
  const signingLayouts = [];
  for (const [width, height] of [[320, 480], [320, 720], [360, 640], [390, 844], [540, 720], [568, 320], [844, 390], [860, 480], [915, 412], [1280, 800], [1920, 1080]]) {
    await page.setViewportSize({ width, height });
    const layout = await page.evaluate(() => {
      const box = (element) => { const r = element.getBoundingClientRect(); return { left:r.left, right:r.right, top:r.top, bottom:r.bottom }; };
      const rect = (selector) => box(document.querySelector(selector));
      const scene = rect('.cinematic-layout__scene'), paper = rect('.transfer-signing__paper rect:nth-child(2)'), caption = rect('.transfer-theatre__caption'), desk = rect('.transfer-theatre__desk'), heading = rect('.transfer-theatre__heading > div');
      const faces = [...document.querySelectorAll('.transfer-puppet__head')].map(box);
      const shoulders = [...document.querySelectorAll('.transfer-puppet__torso > path:first-child')].map(box);
      const tip = new DOMPoint(34, 58).matrixTransform(document.querySelector('[data-testid="signing-pen-tip"]').getScreenCTM());
      const overlaps = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
      return { width:innerWidth, height:innerHeight, paperInside:paper.left >= scene.left && paper.right <= scene.right && paper.top >= scene.top && paper.bottom <= scene.bottom,
        penInside:tip.x >= paper.left && tip.x <= paper.right && tip.y >= paper.top && tip.y <= paper.bottom,
        onDesk:paper.left >= desk.left && paper.right <= desk.right && paper.bottom >= desk.top && paper.bottom <= desk.bottom,
        clearCaption:paper.bottom <= caption.top + 1, noOverflow:document.documentElement.scrollWidth <= innerWidth,
        facesVisible:faces.length === 2 && faces.every((face) => face.left >= scene.left && face.right <= scene.right && face.top >= scene.top && face.bottom <= desk.top + 2 && !overlaps(face, heading)),
        shouldersVisible:shoulders.length === 2 && shoulders.every((shoulder) => shoulder.top + 3 < desk.top) };
    });
    signingLayouts.push(layout);
  }
  check('Dikey ve yatay telefondan masaüstüne kalem, kâğıt, yüzler ve omuzlar taşmadan görünür', signingLayouts.every((layout) => layout.paperInside && layout.penInside && layout.onDesk && layout.clearCaption && layout.noOverflow && layout.facesVisible && layout.shouldersVisible), JSON.stringify(signingLayouts));
  await page.setViewportSize({ width:390, height:844 });
  await page.getByTestId('cinematic-camera-toggle').click();
  await page.waitForTimeout(3000);
  check('İmza animasyonu tamamlanınca tanıtım otomatik açılmaz', await page.getByTestId('transfer-signing').isVisible() && await page.getByTestId('transfer-complete').count() === 0);
  await screenshot('04a-signing');
  await page.getByTestId('transfer-open-reveal').click();
  await page.getByTestId('transfer-complete').waitFor();
  await page.waitForFunction(() => document.querySelector('[data-testid="cinematic-decisions"]')?.scrollTop === 0);
  check('Tanıtım karar alanının başından açılır', await page.getByTestId('cinematic-decisions').evaluate((el) => el.scrollTop) === 0);
  check('Forma töreni tanıtım panelinde mali özetten önce görünür', await page.getByTestId('transfer-complete').evaluate((el) => el.firstElementChild?.getAttribute('data-testid')) === 'transfer-reveal-moments');
  check('Tekrarlı tıklama sonrası imza ve çizimli basın tanıtımı', await page.getByTestId('transfer-theatre').getAttribute('data-scene') === 'press' && await page.getByTestId('scene-backdrop').getAttribute('data-atmosphere') === 'press' && (await page.getByTestId('transfer-complete').innerText()).includes('imza atıldı'));
  await page.waitForFunction(() => document.querySelector('[data-testid="transfer-theatre"]')?.getAttribute('data-shot') === 'opponent', null, { timeout: 5000 });
  check('Tanıtımda kısa oyuncu planı ve basın ekibi vardır', await page.getByTestId('transfer-theatre').locator('.transfer-puppet--opponent .transfer-puppet__torso').count() === 1 && await page.getByTestId('broadcast-camera-operator').count() === 1 && await page.getByTestId('transfer-complete').isVisible());
  check('Tanıtım oyuncusu kolsuz, omuzları görünür biçimde çizilir', await page.locator('.transfer-puppet--opponent .transfer-puppet__torso').isVisible() && await page.locator('.transfer-puppet--opponent .transfer-puppet__arm, .transfer-puppet--opponent .transfer-puppet__wave-arm').count() === 0);
  await screenshot('04-press');
  check('Basın tanıtımında taraftara ilk mesaj seçili kaydın metnidir',
    await page.getByTestId('transfer-fan-message').getAttribute('data-line-id') === selectedFanMessage.id
    && (await page.getByTestId('transfer-fan-message').innerText()).includes(selectedFanMessage.text) && await page.getByTestId('transfer-photo').count() === 0);
  await page.getByTestId('transfer-take-photo').click();
  check('Fotoğraf düğmesi oyuncu ve doğru kulüple numarasız bir hatıra karesi oluşturur', await page.getByTestId('transfer-photo').isVisible()
    && (await page.getByTestId('transfer-photo').innerText()).includes('Denizli Yeşilova') && await page.getByTestId('transfer-photo').locator('svg text').count() === 0);
  const photoSizes = [];
  for (const [width, height, dark] of [[320, 480, false], [390, 844, true], [844, 390, true], [1280, 800, false]]) {
    await page.setViewportSize({ width, height });
    await page.evaluate((isDark) => document.documentElement.classList.toggle('m26-dark', isDark), dark);
    await page.getByTestId('transfer-photo').scrollIntoViewIfNeeded();
    photoSizes.push(await page.getByTestId('transfer-photo').evaluate((node) => {
      const r = node.getBoundingClientRect(), panel = node.closest('[data-testid="cinematic-decisions"]');
      return { width: innerWidth, height: innerHeight, left: r.left, right: r.right, panelFits: panel.scrollWidth <= panel.clientWidth + 1,
        pageFits: document.documentElement.scrollWidth <= innerWidth + 1 };
    }));
  }
  check('Hatıra karesi açık/koyu temada dikey, yatay ve masaüstü panele yatay taşmadan sığar', photoSizes.every((s) => s.left >= 0 && s.right <= s.width + 1 && s.panelFits && s.pageFits), JSON.stringify(photoSizes));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => document.documentElement.classList.add('m26-dark'));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.waitForFunction(() => document.querySelector('[data-testid="cinematic-overlay"]')?.getAttribute('data-motion') === 'reduced');
  check('Sistem azaltılmış hareket fotoğraf flaşını da kapatır', await page.locator('.transfer-photo__picture').evaluate((node) => getComputedStyle(node, '::before').animationName) === 'none');
  await page.getByTestId('transfer-photo').scrollIntoViewIfNeeded();
  await screenshot('04b-transfer-photo-dark');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.evaluate(() => document.documentElement.classList.remove('m26-dark'));
  await page.getByTestId('transfer-play-fan-message').click();
  await page.waitForFunction(() => document.querySelector('[data-testid="transfer-theatre"]')?.getAttribute('data-speaking') === 'player', null, { timeout: 5000 });
  check('Taraftar mesajında seçili oyuncu sesi, dudak hareketi ve altyazı eşleşir',
    voiceRequests.some((url) => url.endsWith(selectedFanMessage.src)) && (await page.getByTestId('transfer-subtitle').innerText()).includes(selectedFanMessage.text));
  await page.getByTestId('transfer-take-photo').click();
  check('Hatıra karesi kapatılabilir, oyuncunun yazılı mesajı kalır', await page.getByTestId('transfer-photo').count() === 0
    && (await page.getByTestId('transfer-fan-message').innerText()).includes(selectedFanMessage.text));
  await page.getByTestId('transfer-announcement').click();
  check('Tanıtım anonsu kullanıcı tıklamasıyla metinli oynatılır', /sunucu/i.test(await page.getByTestId('transfer-subtitle').innerText()));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const reduced = await page.locator('.transfer-puppet').first().evaluate((el) => getComputedStyle(el).animationName);
  check('Sistem azaltılmış hareket tercihi karakter animasyonlarını kapatıyor', reduced === 'none', reduced);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.evaluate(() => document.documentElement.classList.add('m26-rm'));
  const reducedInGame = await page.locator('.transfer-puppet').first().evaluate((el) => getComputedStyle(el).animationName);
  check('Oyun içi azaltılmış hareket tercihi karakter animasyonlarını kapatıyor', reducedInGame === 'none', reducedInGame);
  await page.evaluate(() => document.documentElement.classList.remove('m26-rm'));
  await page.getByRole('button', { name: 'Piyasada Kal' }).click();
  check('Tanıtımdan sonra piyasada kal seçeneği çalışıyor', await page.getByTestId('transfer-flow').count() === 0);
  const persisted = await page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => { const request = indexedDB.open('manager26', 1); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
    const saved = await new Promise((resolve, reject) => { const request = db.transaction('saves').objectStore('saves').get(1); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
    return { transfers: saved?.blob?.transferLog?.length ?? 0, version: saved?.blob?.version };
  });
  // İmza sonrası zamanlanmış kayıt asenkron olabilir; tarayıcı arayüzü tamamlanmıştır.
  check('İmzadan sonra kariyer IndexedDB kaydı mevcut', persisted.version === 5 && persisted.transfers >= 1, JSON.stringify(persisted));
  console.log(`Seçilen aday: ${selectedRow.replace(/\s+/g, ' ').slice(0, 100)}`);

  // Ayrı test fikstürü: var olan kayıtta 85 GEN bir serbest oyuncu oluştur; gerçek kariyeri etkilemez.
  await page.goto(base, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: /Devam Et/ }).first().waitFor();
  await page.waitForTimeout(250); // Önceki ekranın pagehide kaydı tamamlanır.
  await page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => { const r = indexedDB.open('manager26', 1); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
    const entry = await new Promise((resolve, reject) => { const r = db.transaction('saves').objectStore('saves').get(1); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
    const template = entry.blob.extraPlayers[0];
    if (!template) throw new Error('Test oyuncusu şablonu yok');
    const star = { ...template, id: 'fa_e2e_yildiz', clubId: 'FA', name: 'Test Yıldızı', foreign: false, wage: 20, contractYears: 0,
      ratings: { ...template.ratings, gen: 85 }, potential: 85, kitNumber: 77 };
    entry.blob.extraPlayers.push(star);
    // Search ordering may select a better-paid first free agent; isolate the
    // introduction rule from that unrelated prior transfer's wage headroom.
    entry.blob.budget.wbExtra = (entry.blob.budget.wbExtra ?? 0) + 1;
    await new Promise((resolve, reject) => { const tx = db.transaction('saves', 'readwrite'); tx.objectStore('saves').put(entry); tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error); });
  });
  await page.reload({ waitUntil: 'networkidle' });
  await page.getByRole('button', { name: /Devam Et/ }).first().click();
  await page.locator('nav[aria-label="Ana gezinme"] button', { hasText: 'Piyasa' }).click();
  await page.getByRole('button', { name: 'Oyuncu Ara' }).click();
  await page.getByPlaceholder('Oyuncu veya kulüp adı ara…').fill('Test Yıldızı');
  const starRow = page.locator('article').filter({ hasText: 'Test Yıldızı' }).first();
  await starRow.getByRole('button', { name: 'Teklif', exact: true }).click();
  await page.getByTestId('transfer-send-seller').click();
  await page.locator('input[aria-label="Aylık maaş teklifi"]').fill('30');
  await page.getByTestId('transfer-reply-player-calm').click();
  await page.getByTestId('transfer-send-player').click();
  await page.getByTestId('transfer-review').click();
  await page.getByTestId('transfer-sign').click();
  await page.getByTestId('transfer-open-reveal').click();
  await page.getByTestId('transfer-complete').waitFor();
  check('85 GEN bedelsiz oyuncu gerçek tarayıcıda özel yıldız stadyumuna çıkar', await page.getByTestId('transfer-theatre').getAttribute('data-scene') === 'star' && await page.getByTestId('scene-backdrop').getAttribute('data-atmosphere') === 'star' && (await page.getByTestId('transfer-complete').innerText()).includes('Bedelsiz'));
  await screenshot('05-star');
  await page.setViewportSize({ width: 320, height: 700 });
  const narrow = await page.evaluate(() => {
    const rect = document.querySelector('[data-testid="transfer-theatre"]')?.getBoundingClientRect();
    return { width: innerWidth, scrollWidth: document.documentElement.scrollWidth, scene: rect?.width, left: rect?.left, right: rect?.right };
  });
  check('320 px dar mobil ekranda yıldız sahnesi kırpılmadan çizilir', narrow.scrollWidth <= narrow.width && narrow.scene >= 260 && narrow.left >= 0 && narrow.right <= narrow.width, JSON.stringify(narrow));
  check('Eski kulüp numarası 77 yeni takım forması gibi gösterilmez', await page.getByTestId('reveal-shirt').locator('text').count() === 0
    && (await page.getByTestId('reveal-shirt').getAttribute('aria-label')).includes('numarasız'));
  await page.getByTestId('transfer-take-photo').click();
  await page.getByTestId('transfer-photo').scrollIntoViewIfNeeded();
  const photoLayout = await page.getByTestId('transfer-photo').evaluate((node) => { const r = node.getBoundingClientRect(), scroller = node.closest('[data-testid="cinematic-decisions"]');
    return { left: r.left, right: r.right, width: r.width, inner: scroller.scrollWidth, available: scroller.clientWidth }; });
  check('320 px yıldız fotoğrafı doğru oyuncuyla panele sığar ve numarasızdır', photoLayout.left >= 0 && photoLayout.right <= 320
    && photoLayout.inner <= photoLayout.available + 1 && (await page.getByTestId('transfer-photo').innerText()).includes('Test Yıldızı') && await page.getByTestId('transfer-photo').locator('svg text').count() === 0, JSON.stringify(photoLayout));
  await page.waitForFunction(() => {
    const picture = document.querySelector('.transfer-photo__picture');
    return picture && Number(getComputedStyle(picture, '::before').opacity) <= 0.01;
  }, null, { timeout: 3000 });
  check('Kısa fotoğraf flaşı biter ve yıldız karesi açık kalır', await page.getByTestId('transfer-photo').isVisible());
  await screenshot('06a-star-photo-320');
  await page.getByTestId('transfer-announcement').click();
  await page.waitForFunction(() => document.querySelector('[data-testid="transfer-theatre"]')?.getAttribute('data-speaking') === 'announcer', null, { timeout: 5000 });
  const narrowSubtitle = await page.getByTestId('transfer-subtitle').evaluate((el) => { const rect = el.getBoundingClientRect(); return { left: rect.left, right: rect.right, text: el.textContent }; });
  check('320 px ekranda sunucu altyazısı kesilmeden ve sahneyle birlikte görünür', narrowSubtitle.left >= 0 && narrowSubtitle.right <= 320 && /Sunucu/i.test(narrowSubtitle.text) && await page.getByTestId('transfer-theatre').isVisible(), JSON.stringify(narrowSubtitle));
  await page.getByRole('button', { name: 'Repliği atla' }).click();

  // Worker üretim derlemesinde tüm yeni varlıkları kurulum anında önbelleğe almalı.
  const workerReady = await page.evaluate(async () => {
    if (!('serviceWorker' in navigator)) return null;
    const reg = await navigator.serviceWorker.ready;
    return { active: !!reg.active, caches: await caches.keys() };
  });
  check('Üretim servis çalışanı etkin', !!workerReady?.active, JSON.stringify(workerReady));
  await context.setOffline(true);
  // Previous-release media remain available for old installed clients. New
  // scenes are inline drawings in the cached application bundle, tested below.
  const offlinePaths = ['/assets/transfer/negotiation-room.webp', '/assets/transfer/press-room.webp', '/assets/transfer/stadium.webp',
    ...readdirSync('public/assets/transfer/voice').filter((file) => file.endsWith('.mp3')).map((file) => `/assets/transfer/voice/${file}`)];
  const offline = await page.evaluate(async (paths) => Promise.all(paths.map(async (path) => {
    try { const response = await fetch(path); return response.ok && (await response.arrayBuffer()).byteLength > 1000; } catch { return false; }
  })), offlinePaths);
  check('Eski sürüm medyası ve 53 ses çevrimdışı önbellekten açılıyor', offline.every(Boolean) && offline.length === 56, `${offline.filter(Boolean).length}/${offline.length}`);
  const decoded = await page.evaluate(async (paths) => {
    const audio = new AudioContext(); let valid = 0;
    try {
      for (const path of paths.filter((p) => p.endsWith('.mp3'))) {
        const buffer = await (await fetch(path)).arrayBuffer();
        const clip = await audio.decodeAudioData(buffer);
        if (clip.duration > 0.5 && clip.duration < 15) valid++;
      }
    } finally { await audio.close(); }
    return valid;
  }, offlinePaths);
  check('53 MP3 çevrimdışıyken tarayıcı tarafından çözümleniyor', decoded === 53, `${decoded}/53`);
  const starFanMessage = playerFanMessage(`${career.seed}|${career.day}|fa_e2e_yildiz`);
  await page.getByTestId('transfer-play-fan-message').click();
  await page.waitForFunction(() => document.querySelector('[data-testid="transfer-theatre"]')?.getAttribute('data-speaking') === 'player', null, { timeout: 5000 });
  check('Çevrimdışıyken taraftar mesajı seçilen oyuncu sesi ve kendi altyazısıyla oynar',
    (await page.getByTestId('transfer-subtitle').innerText()).includes(starFanMessage.text)
    && await page.getByTestId('transfer-fan-message').getAttribute('data-line-id') === starFanMessage.id && await page.evaluate(() => !navigator.onLine));
  await page.getByTestId('transfer-announcement').click();
  check('Yıldız anonsu çevrimdışıyken altyazıyla çalışıyor', /yıldız transferimizi/i.test(await page.getByTestId('transfer-subtitle').innerText()));
  await page.getByRole('button', { name: 'Piyasada Kal' }).click();
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: /Devam Et/ }).first().click();
  await page.locator('nav[aria-label="Ana gezinme"] button', { hasText: 'Piyasa' }).click();
  await page.getByRole('button', { name: 'Oyuncu Ara' }).click();
  await page.locator('button[data-filter="free"]').click();
  await page.locator('article').filter({ hasText: 'Bedelsiz' }).getByRole('button', { name: 'Teklif', exact: true }).first().click();
  const offlineArt = page.getByTestId('scene-backdrop');
  check('Çevrimdışı yeniden açılan kariyerde oyuncu görüşmesinin çizimi ve seçenekleri çalışır', await page.evaluate(() => !navigator.onLine && !!navigator.serviceWorker.controller) && await offlineArt.getAttribute('data-atmosphere') === 'player' && await page.getByTestId('transfer-send-seller').isVisible());
  await context.setOffline(false);
  check('Tarayıcıda yakalanmamış uygulama hatası yok', errors.length === 0, errors.join(' | '));
} catch (error) {
  failed++;
  console.error('❌ Tarayıcı akışı:', error);
  await screenshot('failure').catch(() => {});
} finally {
  await browser.close();
}
console.log(`\nTRANSFER-SCENE-BROWSER: ${passed}/${passed + failed}`);
if (failed) process.exitCode = 1;
