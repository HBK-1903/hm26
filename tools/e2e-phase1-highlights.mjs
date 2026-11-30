// Focused real-browser checks for one-moment replay and pause/resume.
import { chromium } from 'playwright';
import { createServer as createViteServer } from 'vite';

let server, browser, passed = 0, failed = 0;
const errors = [];
const check = (name, condition, detail = '') => {
  if (condition) passed++; else failed++;
  console.log(`${condition ? '✅' : '❌'} ${name}${detail ? ` | ${detail}` : ''}`);
};
try {
  server = await createViteServer({ server: { host: '0.0.0.0', port: 0, allowedHosts: true }, logLevel: 'silent' });
  await server.listen();
  const port = server.httpServer.address().port;
  const executablePath = process.env.HM26_CHROMIUM;
  browser = await chromium.launch({ ...(executablePath ? { executablePath } : {}), args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const context = await browser.newContext({ viewport: { width: 320, height: 720 }, deviceScaleFactor: 2, locale: 'tr' });
  const page = await context.newPage();
  page.setDefaultTimeout(6000);
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(`http://127.0.0.1:${port}/tools/phase1-highlights-fixture.html`, { waitUntil: 'networkidle', timeout: 15000 });
  const root = page.getByTestId('match-highlights');
  const route = page.getByTestId('highlights-route');
  const play = page.getByTestId('highlight-play');
  const progress = async () => Number(await route.getAttribute('data-progress'));
  const waitProgress = (min, max = 1) => page.waitForFunction(({ min, max }) => {
    const value = Number(document.querySelector('[data-testid="highlights-route"]')?.getAttribute('data-progress'));
    return value > min && value < max;
  }, { min, max }, { timeout: 5000 });
  const fits = () => root.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    return document.documentElement.scrollWidth <= innerWidth + 1 && rect.left >= -1 && rect.right <= innerWidth + 1;
  });
  await root.waitFor();
  check('Tek kayıtlı olayda oynatma etkin ve başlangıç duraklatılmıştır', await play.isEnabled() && await root.getAttribute('data-playing') === 'false' && await progress() === 1);
  const stageFocus = page.getByTestId('highlight-stage-focus');
  check('Olay rengine bağlı yayın çerçevesi kullanıcı oynatmadan durur', await stageFocus.getAttribute('data-kind') === 'goal'
    && await stageFocus.evaluate((el) => getComputedStyle(el).animationPlayState === 'paused'));
  check('320 px ekranda özet yatay taşmaz', await fits());
  await play.click();
  await waitProgress(.08, .6);
  check('Tek olayın kayıtlı rotası ve topu gerçekten oynar', await root.getAttribute('data-playing') === 'true' && await progress() < 1);
  const ring = page.getByTestId('highlight-focus-ring');
  const ringAndBall = await page.evaluate(() => {
    const ring = document.querySelector('[data-testid="highlight-focus-ring"]');
    const ball = document.querySelector('[data-testid="highlight-ball"]');
    return ring && ball && Math.abs(Number(ring.getAttribute('cx')) - Number(ball.getAttribute('data-x'))) < .002
      && Math.abs(Number(ring.getAttribute('cy')) - Number(ball.getAttribute('data-y'))) < .002;
  });
  check('Olay vurgusu yalnız kayıtlı rota üzerindeki hareketli topu izler', ringAndBall && await ring.count() === 1
    && await stageFocus.evaluate((el) => getComputedStyle(el).animationPlayState === 'running'));
  // Observe React's actual pause commit, not an arbitrary later Playwright
  // round trip. The route, ball and ring must remain frozen from this point.
  await page.evaluate(() => {
    const root = document.querySelector('[data-testid="match-highlights"]');
    window.__phase1PauseCommit = new Promise((resolve, reject) => {
      const timer = window.setTimeout(() => { observer.disconnect(); reject(new Error('Pause commit not observed')); }, 5000);
      const observer = new MutationObserver(() => {
        if (root.getAttribute('data-playing') !== 'false') return;
        observer.disconnect();
        clearTimeout(timer);
        try {
          const focus = document.querySelector('[data-testid="highlight-stage-focus"]');
          const css = getComputedStyle(focus).animationPlayState;
          const animation = focus.getAnimations()[0];
          resolve({
            progress: Number(document.querySelector('[data-testid="highlights-route"]')?.getAttribute('data-progress')),
            point: document.querySelector('[data-testid="highlight-ball"]')?.getAttribute('transform'),
            ring: document.querySelector('[data-testid="highlight-focus-ring"]')?.getAttribute('r'),
            focus: { time: animation?.currentTime, state: animation?.playState, pending: animation?.pending, css },
          });
        } catch (error) { reject(error); }
      });
      observer.observe(root, { attributes: true, attributeFilter: ['data-playing'] });
    });
  });
  await play.click();
  const commit = await page.evaluate(() => window.__phase1PauseCommit);
  const paused = commit.progress;
  // A CSS animation may report playState=paused while its pause operation is
  // still pending; its currentTime can advance to the next render boundary.
  // Wait for the browser to resolve that operation before comparing the clock.
  await page.waitForFunction(() => {
    const focus = document.querySelector('[data-testid="highlight-stage-focus"]');
    const animation = focus?.getAnimations()[0];
    return document.querySelector('[data-testid="match-highlights"]')?.getAttribute('data-playing') === 'false'
      && focus && getComputedStyle(focus).animationPlayState === 'paused'
      && animation?.playState === 'paused' && !animation.pending && Number.isFinite(animation.currentTime);
  }, null, { timeout: 5000 });
  const focusBefore = await stageFocus.evaluate((el) => { const animation = el.getAnimations()[0]; return { time: animation?.currentTime, state: animation?.playState, pending: animation?.pending }; });
  await page.waitForTimeout(220);
  const focusAfter = await stageFocus.evaluate((el) => { const animation = el.getAnimations()[0]; return { time: animation?.currentTime, state: animation?.playState, pending: animation?.pending }; });
  const pausedPoint = await page.getByTestId('highlight-ball').getAttribute('transform');
  check('Tek olay duraklatılınca top ve rota aynı karede kalır', await root.getAttribute('data-playing') === 'false' && await progress() === paused && pausedPoint === commit.point && await play.getAttribute('aria-label') === 'Özete devam et');
  const ringAfter = await ring.getAttribute('r');
  const focusPlayState = await stageFocus.evaluate((el) => getComputedStyle(el).animationPlayState);
  check('Duraklatma yayın çerçevesini ve top vurgusunu da dondurur', commit.focus.css === 'paused' && commit.focus.state === 'paused'
    && commit.ring != null && ringAfter === commit.ring && focusBefore.state === 'paused' && !focusBefore.pending
    && focusBefore.time === focusAfter.time && focusAfter.state === 'paused' && !focusAfter.pending && focusPlayState === 'paused',
    `commit=${JSON.stringify(commit)}, çerçeve=${JSON.stringify({ before: focusBefore, after: focusAfter, css: focusPlayState })}, halka=${commit.ring} → ${ringAfter}`);
  await play.click();
  await waitProgress(paused + .06, .98);
  check('Tek olay yeniden başa sarmadan kaldığı yerden devam eder', await progress() > paused);
  await waitProgress(.7, .94);
  await play.click();
  await page.waitForTimeout(250);
  const resumedAt = Date.now();
  await play.click();
  await page.waitForFunction(() => document.querySelector('[data-testid="highlight-play"]')?.getAttribute('aria-label') === 'Özeti baştan oynat', null, { timeout: 5000 });
  check('Son olay duraklatma sonrası kalan süresini kullanır', Date.now() - resumedAt < 1400, `${Date.now() - resumedAt} ms`);
  check('Tek olay bitince ekran açık kalır ve son kare görünür', await root.isVisible() && await root.getAttribute('data-playing') === 'false' && await progress() === 1);
  await play.click();
  await waitProgress(.04, .7);
  check('Tek olay tamamlandıktan sonra tekrar baştan oynatılabilir', await root.getAttribute('data-playing') === 'true' && await progress() < .7);
  await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, value: true }); document.dispatchEvent(new Event('visibilitychange')); });
  await page.waitForFunction(() => document.querySelector('[data-testid="match-highlights"]')?.getAttribute('data-playing') === 'false');
  const hiddenProgress = await progress();
  await page.waitForTimeout(200);
  check('Arka sekmede animasyon durur', await progress() === hiddenProgress && await play.getAttribute('aria-label') === 'Özete devam et');
  await page.evaluate(() => { delete document.hidden; document.dispatchEvent(new Event('visibilitychange')); });
  await page.waitForTimeout(100);
  check('Ön plana dönüş kullanıcı istemeden oynatmayı başlatmaz', await root.getAttribute('data-playing') === 'false' && await progress() === hiddenProgress);

  await page.getByTestId('phase1-scenario').selectOption('multiple');
  await page.getByTestId('highlight-timeline-item').nth(1).click();
  await play.click();
  await waitProgress(.08, .6);
  check('Elle seçilen son olay başa dönmeden oynar', await page.getByTestId('highlight-timeline-item').nth(1).getAttribute('aria-pressed') === 'true');
  await play.click();
  const lastPaused = await progress();
  await play.click();
  await waitProgress(lastPaused + .06, .98);
  check('Son olay duraklatılınca ilk olaya atlamadan sürer', await page.getByTestId('highlight-timeline-item').nth(1).getAttribute('aria-pressed') === 'true' && await progress() > lastPaused);

  await page.getByTestId('phase1-scenario').selectOption('ordered');
  const timeline = page.getByTestId('highlight-timeline-item');
  const labels = await timeline.evaluateAll((buttons) => buttons.map((button) => button.getAttribute('aria-label')));
  check('Aynı dakikadaki gol, VAR, kurtarış ve kart sırası korunur', labels.length === 4 && ['GOL', 'VAR', 'KURTARIŞ', 'KART'].every((label, index) => labels[index].includes(label)));
  check('Onaylı golden sonra ara skor gerçektir', (await page.getByTestId('highlights-score').innerText()).includes('1–0'));
  await play.click();
  await page.waitForFunction(() => document.querySelectorAll('[data-testid="highlight-timeline-item"]')[1]?.getAttribute('aria-pressed') === 'true', null, { timeout: 5000 });
  check('Otomatik ilerleme VAR kararına sırayla geçer; iptal skoru artırmaz', (await page.getByTestId('highlight-event').innerText()).includes('VAR ile iptal') && (await page.getByTestId('highlights-score').innerText()).includes('1–0'));
  await page.getByTestId('highlight-next').click();
  check('Kurtarışta savunma takımı ve hücum rotası ayrıdır', await page.getByTestId('highlight-event').getAttribute('data-acting-side') === 'away' && await page.getByTestId('highlight-event').getAttribute('data-path-side') === 'home' && await page.getByTestId('highlight-attacking-route').isVisible());
  const saveTone = await stageFocus.evaluate((el) => el.style.getPropertyValue('--highlight-tone'));
  await page.getByTestId('highlight-next').click();
  check('Kart son sıradadır ve skoru değiştirmez', (await page.getByTestId('highlight-event').innerText()).includes('Sarı kart') && (await page.getByTestId('highlights-score').innerText()).includes('1–0'));
  check('Kurtarış ve kart özeti kendi olay rengiyle ayrışır', saveTone === '#82d9ff' && await stageFocus.getAttribute('data-kind') === 'card'
    && await stageFocus.evaluate((el) => el.style.getPropertyValue('--highlight-tone')) !== saveTone);

  await page.getByTestId('phase1-scenario').selectOption('noPath');
  check('Konumsuz eski olayda rota veya top üretilmez', await page.getByTestId('highlight-no-position').isVisible() && await route.count() === 0 && await page.getByTestId('highlight-ball').count() === 0);
  await play.click();
  check('Tek konumsuz olay oynatılırken de sahte rota oluşmaz', await root.getAttribute('data-playing') === 'true' && await route.count() === 0);
  await page.getByTestId('phase1-scenario').selectOption('empty');
  check('Boş özet güvenli boş durum gösterir', await page.getByTestId('highlights-empty').isVisible() && await play.count() === 0);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByTestId('phase1-scenario').selectOption('single');
  check('390 px ekranda özet yatay taşmaz', await fits());
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.waitForFunction(() => document.querySelector('[data-testid="match-highlights"]')?.getAttribute('data-reduce-motion') === 'true');
  await play.click();
  await page.waitForTimeout(180);
  check('Azaltılmış harekette tek olayın rotası sabit gösterilir', await progress() === 1 && await page.getByTestId('highlight-ball').isVisible());
  check('Azaltılmış harekette yayın çerçevesi ve top vurgusu animasyonsuzdur', await page.getByTestId('highlight-focus-ring').count() === 0
    && await stageFocus.evaluate((el) => getComputedStyle(el).animationName === 'none'));
  await page.getByTestId('phase1-close').click();
  await page.waitForTimeout(100);
  check('Oynatma sırasında özet kapatılabilir ve hata oluşmaz', await root.count() === 0 && errors.length === 0, errors.join(' | '));
  await context.close();
} catch (error) {
  failed++;
  console.error('❌ Tarayıcı kontrolü:', error);
} finally {
  await browser?.close();
  await server?.close();
}
console.log(`\nAŞAMA 1 KISA TARAYICI: ${passed}/${passed + failed}`);
if (failed) process.exitCode = 1;
