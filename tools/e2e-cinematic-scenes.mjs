// Real Chromium: full-screen scenes, non-blocking camera, exact interview choices,
// local-only Turkish device speech, mobile/desktop layout and focus restoration.
import { chromium } from 'playwright';
import { createServer } from 'node:net';
import { createServer as createViteServer } from 'vite';
import { mkdirSync } from 'node:fs';

async function freePort() {
  const probe = createServer();
  await new Promise((resolve, reject) => { probe.once('error', reject); probe.listen(0, '127.0.0.1', resolve); });
  const port = probe.address().port;
  await new Promise((resolve) => probe.close(resolve));
  return port;
}
let server, browser, passed = 0, failed = 0;
const errors = [], remoteRequests = [], photoRequests = [];
const check = (name, condition, detail = '') => { condition ? passed++ : failed++; console.log(`${condition ? '✅' : '❌'} ${name}${detail ? ` | ${detail}` : ''}`); };
const screenshots = process.env.HM26_SCREENSHOTS;
if (screenshots) mkdirSync(screenshots, { recursive: true });
try {
  const port = await freePort();
  server = await createViteServer({ server: { host: '127.0.0.1', port, strictPort: true }, logLevel: 'silent' });
  await server.listen();
  const executablePath = process.env.HM26_CHROMIUM;
  browser = await chromium.launch(executablePath ? { executablePath, args: ['--no-sandbox', '--single-process', '--no-zygote', '--disable-gpu', '--disable-dev-shm-usage'] } : {});
  const context = await browser.newContext({ viewport: { width: 320, height: 720 }, deviceScaleFactor: 2, locale: 'tr' });
  await context.addInitScript(() => {
    // A local and a cloud voice are intentionally both offered: production must
    // select only the local one. No network-based speech is ever required.
    window.__useLocalVoice = true;
    window.__blockSpeech = false;
    window.__speechEvents = [];
    const local = { name: 'Yerel Türkçe', lang: 'tr-TR', localService: true, voiceURI: 'local-tr' };
    const cloud = { name: 'Uzak Türkçe', lang: 'tr-TR', localService: false, voiceURI: 'cloud-tr' };
    const engine = {
      getVoices: () => window.__useLocalVoice ? [cloud, local] : [cloud],
      addEventListener() {}, removeEventListener() {},
      speak(utterance) {
        if (window.__blockSpeech) throw new DOMException('Speech blocked', 'NotAllowedError');
        window.__speechEvents.push({ type: 'speak', text: utterance.text, voice: utterance.voice?.voiceURI, volume: utterance.volume });
        utterance.onstart?.();
      },
      cancel() { window.__speechEvents.push({ type: 'cancel' }); },
    };
    Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: engine });
    Object.defineProperty(window, 'SpeechSynthesisUtterance', { configurable: true, value: class { constructor(text) { this.text = text; } } });
  });
  const page = await context.newPage();
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('request', (request) => { const url = new URL(request.url()); if (url.protocol.startsWith('http') && url.hostname !== '127.0.0.1' && url.hostname !== 'localhost') remoteRequests.push(request.url()); if (/negotiation-room|press-room|stadium\.webp|interview-tunnel/.test(url.pathname)) photoRequests.push(url.pathname); });
  const url = `http://127.0.0.1:${port}/tools/cinematic-scenes-fixture.html`;
  await page.goto(url, { waitUntil: 'networkidle' });
  const screenshot = async (name) => { if (screenshots) await page.screenshot({ path: `${screenshots}/${name}.png` }); };
  const shot = (id, value) => page.waitForFunction(({ id, value }) => document.querySelector(`[data-testid="${id}"]`)?.getAttribute('data-shot') === value, { id, value }, { timeout: 6000 });
  const bounds = async () => page.evaluate(() => {
    const rect = (selector) => { const r = document.querySelector(selector)?.getBoundingClientRect(); return r && { left:r.left, right:r.right, top:r.top, bottom:r.bottom, width:r.width, height:r.height }; };
    return { width: innerWidth, height: innerHeight, documentWidth: document.documentElement.scrollWidth,
      overlay: rect('[data-testid="cinematic-overlay"]'), scene: rect('.cinematic-layout__scene'),
      subtitle: rect('.cinematic-layout__subtitle'), panel: rect('[data-testid="cinematic-decisions"]') };
  });
  const fits = (b) => b.documentWidth <= b.width && b.overlay.left === 0 && b.overlay.right === b.width && b.scene.width > 200 && b.panel.height > 80;

  // Existing real transfer flow in a genuine full-viewport layer.
  await page.getByTestId('fixture-open-transfer').click();
  const overlay = page.getByTestId('cinematic-overlay'), theatre = page.getByTestId('transfer-theatre');
  let b = await bounds();
  check('320 px transfer pazarlığı tam ekran ve erişilebilir diyalogdur', fits(b) && await page.getByRole('dialog', { name: 'Transfer Görüşmesi' }).getAttribute('aria-modal') === 'true', JSON.stringify(b));
  check('Masa ve gerçek iki karakter kendine özgü kulüp odasında geniş açıda birlikte görünür', await theatre.getAttribute('data-shot') === 'wide' && await theatre.locator('.transfer-theatre__desk').count() === 1 && await theatre.locator('.transfer-theatre__actor').count() === 2 && await theatre.getAttribute('data-scene') === 'negotiation' && await theatre.getByTestId('scene-backdrop').getAttribute('data-atmosphere') === 'club');
  const playerName = await theatre.locator('.transfer-theatre__caption strong').innerText();
  check('Sahne gerçek oyuncuyu ve rakip kulübü kullanır', playerName.length > 1 && /Sakarya Vadi/i.test(await theatre.getAttribute('aria-label')));
  await screenshot('01-negotiation-320');
  await page.setViewportSize({ width: 320, height: 480 });
  const compactTransfer = await page.evaluate(() => {
    const rect = (selector) => { const r = document.querySelector(selector)?.getBoundingClientRect(); return r && { left:r.left, right:r.right, top:r.top, bottom:r.bottom }; };
    return { heading:rect('.transfer-theatre__heading > div'), actors:[...document.querySelectorAll('.transfer-theatre__actor svg')].map((el) => { const r=el.getBoundingClientRect(); return { left:r.left,right:r.right,top:r.top,bottom:r.bottom }; }),
      desk:rect('.transfer-theatre__desk'), caption:rect('.transfer-theatre__caption'), labels:[...document.querySelectorAll('.transfer-theatre__actor > span')].map((el) => getComputedStyle(el).display) };
  });
  const overlap = (a, b) => !!a && !!b && a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
  check('Kısa ekranda görüşme etiketi, yüzler ve masa birbirini örtmez', compactTransfer.actors.length === 2 && compactTransfer.actors.every((actor) => !overlap(compactTransfer.heading, actor)) && !overlap(compactTransfer.desk, compactTransfer.caption) && compactTransfer.labels.every((display) => display === 'none'), JSON.stringify(compactTransfer));
  await screenshot('01a-negotiation-short-320');
  await page.setViewportSize({ width: 320, height: 720 });
  await page.getByTestId('transfer-reply-seller-firm').click();
  const decisionScroll = await page.getByTestId('cinematic-decisions').evaluate((element) => element.scrollTop);
  await shot('transfer-theatre', 'manager');
  b = await bounds();
  const zoom = await theatre.locator('.transfer-theatre__world').evaluate((el) => getComputedStyle(el).transform);
  check('Sert replikte kamera menajere yumuşakça yaklaşır; teklif kontrolü yerindedir', fits(b) && decisionScroll > 0 && await page.getByTestId('transfer-send-seller').isEnabled() && zoom !== 'none');
  await shot('transfer-theatre', 'wide');
  check('Yakınlaşma kendiliğinden geniş kadraja döner, oyun aşaması değişmez', await theatre.getAttribute('data-shot') === 'wide' && await page.getByTestId('transfer-flow').getAttribute('data-stage') === 'offer');
  await page.getByTestId('transfer-send-seller').click();
  await shot('transfer-theatre', 'opponent');
  check('Satıcının gerçek yanıtında kamera temsilciye yaklaşır', await page.getByTestId('transfer-flow').getAttribute('data-stage') === 'seller' && (await theatre.locator('.transfer-theatre__actor').last().innerText()).toLocaleLowerCase('tr-TR').includes('temsilci'));
  await page.getByTestId('cinematic-camera-toggle').click();
  check('Sabit kamera seçeneği hareketi anında durdurur, sahneyi kapatmaz', await theatre.getAttribute('data-shot') === 'wide' && await overlay.getAttribute('data-motion') === 'fixed' && await page.getByTestId('transfer-flow').isVisible());
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.waitForFunction(() => document.querySelector('[data-testid="cinematic-overlay"]')?.getAttribute('data-motion') === 'reduced');
  check('Sistem azaltılmış hareket tercihi kamera ve karakter animasyonlarını kapatır', await page.getByTestId('cinematic-camera-toggle').isDisabled() && await theatre.locator('.transfer-theatre__world').evaluate((el) => getComputedStyle(el).transform) === 'none' && await theatre.locator('.transfer-puppet').first().evaluate((el) => getComputedStyle(el).animationName) === 'none');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('[data-testid="cinematic-overlay"]') && document.activeElement?.getAttribute('data-testid') === 'fixture-open-transfer');
  check('Escape görüşmeyi kapatıp odağı açan düğmeye döndürür', await page.getByTestId('fixture-open-transfer').evaluate((el) => document.activeElement === el));

  // Interview is a separate real-data scene; selection is not a transition.
  await page.getByTestId('fixture-open-interview').click();
  const interview = page.getByTestId('post-match-interview'), interviewScene = page.getByTestId('interview-theatre');
  // Observe the short camera cue before slower screenshots or layout assertions
  // can consume its entire window.
  await shot('interview-theatre', 'opponent');
  check('Röportaj ayrı tam ekran sahne ve gerçek skorla açılır', await page.getByRole('dialog', { name: 'Maç Sonu Röportajı' }).getAttribute('aria-modal') === 'true' && await interviewScene.getAttribute('aria-label') === 'Maç sonu tüneli: Denizli Yeşilova SK 2–1 Sakarya Vadi SK' && /2–1/.test(await interviewScene.innerText()));
  const interviewArt = await interviewScene.getByTestId('scene-backdrop').evaluate((node) => ({ atmosphere:node.getAttribute('data-atmosphere'), tag:node.tagName.toLowerCase(), hidden:node.getAttribute('aria-hidden'), images:node.querySelectorAll('image').length, background:getComputedStyle(node.parentElement).backgroundImage }));
  check('Röportajın kendine özgü tüneli fotoğraf değil dekoratif çizimdir', interviewArt.atmosphere === 'interview' && interviewArt.tag === 'svg' && interviewArt.hidden === 'true' && interviewArt.images === 0 && interviewArt.background === 'none', JSON.stringify(interviewArt));
  const microphone = interviewScene.getByTestId('interview-microphone');
  const reporterMicTransform = await microphone.evaluate((node) => getComputedStyle(node).transform);
  check('Muhabir mikrofonu elinde tutar; arka planda yayın kameramanı vardır', await microphone.count() === 1 && await microphone.getAttribute('data-target') === 'reporter' && await microphone.evaluate((node) => !!node.closest('.interview-theatre__person .transfer-puppet')) && await interviewScene.getByTestId('broadcast-camera-operator').getAttribute('aria-hidden') === 'true');
  check('Kırmızı kart sorusu uydurma değil, gerçek maç bağlamından gelir', /eksik kaldı/.test(await page.getByTestId('interview-subtitle').innerText()) && await page.getByTestId('interview-option-0').isVisible());
  await page.keyboard.press('Escape');
  await page.keyboard.press('Shift+Tab');
  check('Röportaj Escape ile kaybolmaz ve klavye odağı sahnenin içinde kalır', await interview.isVisible() && await overlay.evaluate((el) => el.contains(document.activeElement)));

  b = await bounds();
  check('320 px röportaj sahnesi ve karar paneli taşmaz', fits(b), JSON.stringify(b));
  await screenshot('02-interview-320');
  await shot('interview-theatre', 'wide');
  check('Soru sırasında kısa muhabir planı sonrası geniş çekim döner', await interviewScene.getAttribute('data-shot') === 'wide' && await interview.getAttribute('data-stage') === 'question');
  const question = (await page.getByTestId('interview-subtitle').locator('p').innerText()).replace(/^“|”$/g, '');
  await page.getByRole('button', { name: 'Bu repliği dinle' }).click();
  let spoken = await page.evaluate(() => window.__speechEvents.filter((event) => event.type === 'speak').at(-1));
  check('Soru yalnız cihazın yerel Türkçe sesiyle ve aynı metinle dinlenir', spoken?.voice === 'local-tr' && spoken.text === question && spoken.volume > 0 && spoken.volume <= 1 && await interviewScene.getAttribute('data-speaking') === 'reporter', JSON.stringify(spoken));
  await page.getByTestId('interview-option-0').click();
  const subtitleAnswer = (await page.getByTestId('interview-subtitle').locator('p').innerText()).replace(/^“|”$/g, '');
  spoken = await page.evaluate(() => window.__speechEvents.filter((event) => event.type === 'speak').at(-1));
  check('Seçilen birebir cevap sahnede kalır, yerel sesle okunur ve henüz aktarılmaz', await interview.getAttribute('data-stage') === 'answer' && await page.getByTestId('interview-answer').isVisible() && spoken?.text === subtitleAnswer && spoken.voice === 'local-tr' && await page.evaluate(() => window.__cinematicFixture.lastChoice() === undefined));
  await shot('interview-theatre', 'manager');
  check('Cevapta menajere yaklaşılır; devam düğmesine klavye odağı verilir', await interviewScene.getAttribute('data-speaking') === 'manager' && await page.getByTestId('interview-continue').evaluate((el) => document.activeElement === el));
  await page.waitForFunction((before) => getComputedStyle(document.querySelector('[data-testid="interview-microphone"]')).transform !== before, reporterMicTransform);
  check('Cevapta eldeki mikrofon menajere yönelir', await microphone.getAttribute('data-target') === 'manager' && await interviewScene.getAttribute('data-mic-target') === 'manager');
  await screenshot('03-answer-320');
  await page.getByTestId('interview-change').click();
  check('Cevap değiştirilebilir ve önceki söz kaydedilmez', await interview.getAttribute('data-stage') === 'question' && await page.getByTestId('interview-option-2').isVisible() && await page.evaluate(() => window.__cinematicFixture.lastChoice() === undefined));
  check('Soruya dönünce mikrofon yeniden muhabire yönelir', await microphone.getAttribute('data-target') === 'reporter');
  await page.getByTestId('interview-option-2').focus();
  await page.keyboard.down('Enter'); // select, but leave the key held as focus moves to continue
  await page.waitForFunction(() => document.activeElement?.getAttribute('data-testid') === 'interview-continue');
  const finalQuote = (await page.getByTestId('interview-subtitle').locator('p').innerText()).replace(/^“|”$/g, '');
  await page.keyboard.down('Enter'); // repeated keydown, as produced by a held key
  await page.keyboard.up('Enter');
  check('Basılı tutulan Enter cevabı seçer ama analizi otomatik açmaz', await interview.getAttribute('data-stage') === 'answer' && await page.evaluate(() => window.__cinematicFixture.lastChoice() === undefined));
  // Use a real first pointer selection and repeat its coordinates against the
  // new control. A standalone synthetic detail=2 at (0,0) is not evidence of
  // a repeated gesture and can also represent assistive activation.
  await page.getByTestId('interview-change').click();
  const choiceAgain = page.getByTestId('interview-option-2');
  await choiceAgain.scrollIntoViewIfNeeded();
  const choiceBox = await choiceAgain.boundingBox();
  await choiceAgain.click();
  await page.getByTestId('interview-continue').dispatchEvent('click', { detail: 2, clientX: choiceBox.x + choiceBox.width / 2, clientY: choiceBox.y + choiceBox.height / 2 });
  check('Cevaptaki aynı noktaya çift tıklama otomatik maç analizine geçirmez', await interview.getAttribute('data-stage') === 'answer' && await page.evaluate(() => window.__cinematicFixture.lastChoice() === undefined));
  await page.getByTestId('interview-continue').focus();
  await page.keyboard.press('Enter'); // a separate, intentional key press
  const chosen = await page.evaluate(() => window.__cinematicFixture.lastChoice());
  check('Yalnız devam düğmesi tam seçilen röportaj sözünü aktarır', chosen?.id === 'redcard-saygi' && chosen.quote === finalQuote && await overlay.count() === 0, JSON.stringify(chosen));

  // A cloud-only voice never gets used; subtitles and choices stay functional.
  await page.evaluate(() => { window.__useLocalVoice = false; window.__speechEvents = []; });
  await page.getByTestId('fixture-open-interview').click();
  check('Yerel Türkçe ses yoksa dürüst altyazı ve devre dışı dinleme gösterilir', await page.getByRole('button', { name: 'Bu repliği dinle' }).isDisabled() && /Türkçe cihaz sesi yok/.test(await page.getByTestId('interview-subtitle').innerText()));
  await page.getByTestId('interview-option-1').click();
  check('Yerel ses yokken cevap ve kullanıcı kontrolü çalışır, uzak sese başvurulmaz', await interview.getAttribute('data-stage') === 'answer' && await page.getByTestId('interview-continue').isEnabled() && await page.evaluate(() => window.__speechEvents.filter((event) => event.type === 'speak').length === 0));
  check('Ses olmasa bile mikrofon seçilen cevabın sahibine yönelir', await interviewScene.getAttribute('data-speaking') === 'none' && await interviewScene.getByTestId('interview-microphone').getAttribute('data-target') === 'manager');
  await page.getByTestId('interview-change').click();
  await page.getByTestId('decline').click();
  check('Röportaj reddi de yalnız kullanıcı eylemiyle gerçekleşir', await page.evaluate(() => window.__cinematicFixture.lastChoice()) === null);

  // Browser speech can throw even when a local voice is listed; text and
  // explicit progress must still work without an uncaught error.
  await page.evaluate(() => { window.__useLocalVoice = true; window.__blockSpeech = true; window.__speechEvents = []; });
  await page.getByTestId('fixture-open-interview').click();
  await page.getByTestId('interview-option-0').click();
  check('Tarayıcı konuşmayı engellese de altyazı ve devam seçeneği çalışır', await interview.getAttribute('data-stage') === 'answer' && (await page.getByTestId('interview-subtitle').innerText()).includes('Kartın sebebi') && await page.getByTestId('interview-continue').isEnabled() && await page.evaluate(() => window.__speechEvents.filter((event) => event.type === 'speak').length === 0));
  await page.getByTestId('interview-continue').click();

  // Both themes and a desktop layout, including mute preference.
  await page.evaluate(() => { window.__useLocalVoice = true; window.__blockSpeech = false; window.__cinematicFixture.setVolume(0); document.documentElement.classList.replace('m26-light', 'm26-dark'); });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByTestId('fixture-open-interview').click();
  b = await bounds();
  check('390 px koyu temada röportaj ve bütün seçenekler taşmaz', fits(b) && await page.getByTestId('interview-option-2').count() === 1, JSON.stringify(b));
  check('Ana ses kapalıyken yerel ses çalmaz ve altyazı korunur', await page.getByRole('button', { name: 'Bu repliği dinle' }).isDisabled() && /Ana ses veya efektler kapalı/.test(await page.getByTestId('interview-subtitle').innerText()));
  await screenshot('04-interview-dark-390');
  await page.setViewportSize({ width: 320, height: 480 });
  b = await bounds();
  const subtitleScrollable = await page.locator('.cinematic-layout__subtitle').evaluate((el) => el.scrollHeight <= el.clientHeight || ['auto', 'scroll'].includes(getComputedStyle(el).overflowY));
  const optionCount = await page.getByTestId('interview-option-2').count();
  const subtitleInfo = await page.locator('.cinematic-layout__subtitle').evaluate((el) => ({ scrollHeight: el.scrollHeight, clientHeight: el.clientHeight, overflowY: getComputedStyle(el).overflowY }));
  check('Kısa ekranda altyazı okunabilir ve karar alanı ulaşılabilir kalır', fits(b) && subtitleScrollable && optionCount === 1, JSON.stringify({ b, subtitleScrollable, optionCount, subtitleInfo }));
  await page.getByTestId('cinematic-camera-toggle').click();
  const compactInterview = await page.evaluate(() => {
    const rect = (element) => { const r=element.getBoundingClientRect(); return {left:r.left,right:r.right,top:r.top,bottom:r.bottom}; };
    return { heading:rect(document.querySelector('.interview-theatre__heading > div')), actors:[...document.querySelectorAll('.interview-theatre__person svg')].map(rect),
      labels:[...document.querySelectorAll('.interview-theatre__person > span')].map((el) => getComputedStyle(el).display) };
  });
  check('Kısa röportajda başlık karakter yüzlerini ve etiketleri kapatmaz', compactInterview.actors.length === 2 && compactInterview.actors.every((actor) => !overlap(compactInterview.heading, actor)) && compactInterview.labels.every((display) => display === 'none'), JSON.stringify(compactInterview));
  const longStadium = await page.evaluate(() => {
    const venue = document.querySelector('.interview-theatre__heading strong'), previous = venue.textContent;
    venue.textContent = 'Kahramanmaraş İstiklâl Şehir Stadı';
    const box = (el) => { const r = el.getBoundingClientRect(); return {left:r.left,right:r.right,top:r.top,bottom:r.bottom}; };
    const heading = box(document.querySelector('.interview-theatre__heading > div'));
    const faces = [...document.querySelectorAll('.interview-theatre__person .transfer-puppet__head')].map(box);
    const overlaps = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
    const result = { facesClear:faces.length === 2 && faces.every((face) => !overlaps(face, heading)), nowrap:getComputedStyle(venue).whiteSpace === 'nowrap' };
    venue.textContent = previous; return result;
  });
  check('Uzun stat adı kısa röportajda yüzleri örtmez', longStadium.facesClear && longStadium.nowrap, JSON.stringify(longStadium));
  await screenshot('04a-interview-short-320');
  await page.waitForFunction(() => getComputedStyle(document.querySelector('.interview-theatre__world')).transform === 'none');
  const interviewLayouts = [];
  for (const [width, height] of [[320,480], [320,720], [360,640], [390,844], [540,720], [568,320], [844,390], [860,480], [915,412], [1280,800]]) {
    await page.setViewportSize({ width, height });
    interviewLayouts.push(await page.evaluate(() => {
      const box = (node) => { const r = node.getBoundingClientRect(); return {left:r.left,right:r.right,top:r.top,bottom:r.bottom}; };
      const scene = box(document.querySelector('.cinematic-layout__scene')), heading = box(document.querySelector('.interview-theatre__heading > div')), score = box(document.querySelector('.interview-theatre__score'));
      const faces = [...document.querySelectorAll('.interview-theatre__person .transfer-puppet__head')].map(box);
      const shoulders = [...document.querySelectorAll('.interview-theatre__person .transfer-puppet__torso > path:first-child')].map(box);
      const covers = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
      return { width:innerWidth, height:innerHeight, noOverflow:document.documentElement.scrollWidth <= innerWidth,
        facesVisible:faces.length === 2 && faces.every((face) => face.left >= scene.left && face.right <= scene.right && face.top >= scene.top && face.bottom <= scene.bottom && !covers(face, heading) && !covers(face, score)),
        shouldersVisible:shoulders.length === 2 && shoulders.every((shoulder) => shoulder.top + 3 < score.top),
        mic:!!document.querySelector('[data-testid="interview-microphone"]'), camera:!!document.querySelector('[data-testid="broadcast-camera-operator"]') };
    }));
  }
  check('Dikey ve yatay ekranlarda röportaj yüzleri, omuzları, mikrofon ve kameraman görünür', interviewLayouts.every((layout) => layout.noOverflow && layout.facesVisible && layout.shouldersVisible && layout.mic && layout.camera), JSON.stringify(interviewLayouts));
  await page.setViewportSize({ width: 320, height: 480 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.waitForFunction(() => document.querySelector('[data-testid="cinematic-overlay"]')?.getAttribute('data-motion') === 'reduced');
  await page.getByTestId('interview-option-0').click();
  const reducedInterview = {
    shot:await interviewScene.getAttribute('data-shot'), target:await interviewScene.getByTestId('interview-microphone').getAttribute('data-target'),
    micTransition:await interviewScene.getByTestId('interview-microphone').evaluate((el) => getComputedStyle(el).transitionProperty),
    crewAnimation:await interviewScene.locator('.broadcast-crew__operator').evaluate((el) => getComputedStyle(el).animationName), speaking:await interviewScene.getAttribute('data-speaking'),
  };
  check('Azaltılmış hareket ve sessizlikte mikrofon cevabı gösterir, kamera ve ekip sabittir', reducedInterview.shot === 'wide' && reducedInterview.target === 'manager' && reducedInterview.micTransition === 'none' && reducedInterview.crewAnimation === 'none' && reducedInterview.speaking === 'none', JSON.stringify(reducedInterview));
  await page.getByTestId('interview-change').click();
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.evaluate(() => document.documentElement.classList.add('m26-rm'));
  await page.getByTestId('interview-option-0').click();
  check('Oyun içi azaltılmış harekette de mikrofon anında hedefe döner', await interviewScene.getByTestId('interview-microphone').getAttribute('data-target') === 'manager' && await interviewScene.getByTestId('interview-microphone').evaluate((el) => getComputedStyle(el).transitionProperty) === 'none');
  await page.getByTestId('interview-change').click();
  await page.evaluate(() => document.documentElement.classList.remove('m26-rm'));
  await page.setViewportSize({ width: 1280, height: 800 });
  b = await bounds();
  check('Masaüstünde büyük sahne ve karar paneli yan yana yerleşir', fits(b) && Math.abs(b.scene.top - b.panel.top) < 2 && b.scene.right <= b.panel.left + 2 && b.scene.width > b.panel.width, JSON.stringify(b));
  await screenshot('05-interview-desktop');
  await page.getByTestId('decline').click();
  check('Sahneler fotoğraf veya uzak kaynak istemez ve uygulama hatası üretmez', photoRequests.length === 0 && remoteRequests.length === 0 && errors.length === 0, JSON.stringify({ photoRequests, remoteRequests, errors }));
} catch (error) {
  failed++; console.error('❌ Sinematik sahne tarayıcı testi kesildi:', error);
} finally {
  await browser?.close().catch(() => {});
  await server?.close().catch(() => {});
}
console.log(`\nCINEMATIC-SCENES-BROWSER: ${passed} geçti, ${failed} başarısız`);
if (failed) process.exitCode = 1;
