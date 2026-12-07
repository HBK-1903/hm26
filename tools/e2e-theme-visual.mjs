// Focused UI regression: production CSS and real interactions at phone widths.
// Run after `npm run build`; HM26_CHROMIUM can point at a local browser.
import { chromium } from 'playwright';
import { preview, createServer } from 'vite';

const launch = () => {
  const executablePath = process.env.HM26_CHROMIUM;
  return chromium.launch(executablePath
    ? { executablePath, headless: true, args: ['--no-sandbox', '--single-process', '--no-zygote', '--disable-gpu', '--disable-dev-shm-usage'] }
    : { headless: true });
};
const widths = process.env.HM26_VIEWPORT_WIDTH ? [Number(process.env.HM26_VIEWPORT_WIDTH)] : [320, 390];
let passed = 0, failed = 0;
const check = (label, ok, detail = '') => {
  ok ? passed++ : failed++;
  console.log(`${ok ? '✅' : '❌'} ${label}${detail ? ` | ${detail}` : ''}`);
};
const contrastOf = async (locator) => locator.evaluate((element) => {
  const parse = (value) => {
    const values = value.match(/[\d.]+/g)?.map(Number) ?? [];
    return { r: values[0] ?? 0, g: values[1] ?? 0, b: values[2] ?? 0, a: values[3] ?? 1 };
  };
  const over = (front, back) => {
    const a = front.a + back.a * (1 - front.a);
    if (!a) return { r: 0, g: 0, b: 0, a: 0 };
    return { r: (front.r * front.a + back.r * back.a * (1 - front.a)) / a, g: (front.g * front.a + back.g * back.a * (1 - front.a)) / a, b: (front.b * front.a + back.b * back.a * (1 - front.a)) / a, a };
  };
  let bg = { r: 0, g: 0, b: 0, a: 0 };
  for (let node = element; node && bg.a < 0.999; node = node.parentElement) bg = over(bg, parse(getComputedStyle(node).backgroundColor));
  if (bg.a < 0.999) bg = over(bg, { r: 255, g: 255, b: 255, a: 1 });
  const fg = over(parse(getComputedStyle(element).color), bg);
  const luminance = ({ r, g, b }) => [r, g, b].map((v) => v / 255).map((v) => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4).reduce((sum, value, i) => sum + value * [0.2126, 0.7152, 0.0722][i], 0);
  const [a, b] = [luminance(fg), luminance(bg)].sort((x, y) => y - x);
  return (a + 0.05) / (b + 0.05);
});
// The splash uses layered gradients, which cannot be measured by reading only
// CSS backgroundColor. Sample the actual rendered pixels behind the text and
// compare against its computed foreground; restore the text immediately. This
// is a conservative check over the whole text box, not a glyph-by-glyph audit.
const renderedBackdropContrast = async (page, locator) => {
  const before = await locator.evaluate((element) => {
    const prior = { value: element.style.getPropertyValue('color'), priority: element.style.getPropertyPriority('color'), color: getComputedStyle(element).color };
    element.style.setProperty('color', 'transparent', 'important');
    return prior;
  });
  try {
    const png = await locator.screenshot({ animations: 'disabled', scale: 'css' });
    return await page.evaluate(async ({ base64, color }) => {
      const values = color.match(/[\d.]+/g)?.map(Number) ?? [];
      if (values.length < 3) throw new Error(`Ölçülemeyen metin rengi: ${color}`);
      const alpha = values[3] ?? 1;
      const image = new Image(); image.src = `data:image/png;base64,${base64}`; await image.decode();
      const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height;
      const context = canvas.getContext('2d');
      if (!context) throw new Error('Kontrast ölçümü için canvas açılamadı');
      context.drawImage(image, 0, 0);
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
      const luminance = (rgb) => rgb.map((v) => v / 255).map((v) => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
        .reduce((sum, value, i) => sum + value * [0.2126, 0.7152, 0.0722][i], 0);
      // A fractional CSS bounding box is rounded out to whole screenshot
      // pixels. Its outermost row/column may therefore belong to an unrelated
      // element; inspect only fully interior pixels at a known CSS-pixel scale.
      let worst = Infinity;
      for (let y = 1; y < image.height - 1; y++) {
        for (let x = 1; x < image.width - 1; x++) {
          const i = (y * image.width + x) * 4;
          const bg = [pixels[i], pixels[i + 1], pixels[i + 2]];
          const fg = bg.map((channel, index) => values[index] * alpha + channel * (1 - alpha));
          const [high, low] = [luminance(fg), luminance(bg)].sort((a, b) => b - a);
          worst = Math.min(worst, (high + 0.05) / (low + 0.05));
        }
      }
      if (!Number.isFinite(worst)) throw new Error('Kontrast için iç arka plan pikseli bulunamadı');
      return { ratio: worst, color, width: image.width, height: image.height };
    }, { base64: png.toString('base64'), color: before.color });
  } finally {
    await locator.evaluate((element, prior) => {
      if (prior.value) element.style.setProperty('color', prior.value, prior.priority);
      else element.style.removeProperty('color');
    }, before);
  }
};
const noPageOverflow = (page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
const readSave = (page) => page.evaluate(async () => {
  const db = await new Promise((resolve, reject) => { const request = indexedDB.open('manager26', 1); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
  const record = await new Promise((resolve, reject) => { const request = db.transaction('saves').objectStore('saves').get(1); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
  db.close(); return record?.blob ?? null;
});
const waitForSave = async (page, predicate) => {
  const end = Date.now() + 12000;
  while (Date.now() < end) { const save = await readSave(page); if (predicate(save)) return; await page.waitForTimeout(100); }
  throw new Error('Tercihleri içeren kariyer kaydı tamamlanmadı');
};
const production = await preview({ preview: { host: '127.0.0.1', port: 0, strictPort: true }, logLevel: 'silent' });
const base = `http://127.0.0.1:${production.httpServer.address().port}`;

try {
  for (const width of widths) {
    const browser = await launch();
    const context = await browser.newContext({ viewport: { width, height: width === 320 ? 720 : 844 }, locale: 'tr', colorScheme: 'light', reducedMotion: 'no-preference', serviceWorkers: 'block' });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    const nav = (name) => page.getByRole('navigation', { name: 'Ana gezinme' }).getByRole('button', { name, exact: true });
    const goMore = async (name) => {
      await nav('Daha').click();
      await page.getByRole('dialog', { name: 'Kulüp ve kariyer' }).getByRole('button', { name, exact: true }).click();
    };
    const chooseTheme = async (label) => page.getByRole('group', { name: 'Tema seçimi' }).getByRole('button', { name: label, exact: true }).click();
    try {
      await page.goto(base, { waitUntil: 'networkidle' });
      if (width === 390) {
        await page.evaluate(() => localStorage.setItem('manager26-theme', 'dark'));
        await page.reload({ waitUntil: 'networkidle' });
      }
      const theme = width === 320 ? 'light' : 'dark';
      // Exercise fractional bounds as well as opaque, translucent and gradient
      // backgrounds. A CSS-backgroundColor-only check misses the gradient.
      await page.evaluate(() => {
        const probe = document.createElement('span');
        probe.dataset.qaContrastProbe = 'true'; probe.textContent = 'Kontrol';
        Object.assign(probe.style, { position: 'fixed', zIndex: '99999', left: '0.35px', top: '0.45px', width: '56.375px', color: 'rgb(255, 255, 255)', background: 'rgb(255, 255, 255)' });
        document.body.appendChild(probe);
      });
      const probe = page.locator('[data-qa-contrast-probe]');
      const invisible = await renderedBackdropContrast(page, probe);
      await probe.evaluate((node) => { node.style.color = 'rgb(0, 0, 0)'; });
      const readable = await renderedBackdropContrast(page, probe);
      await probe.evaluate((node) => { node.style.color = 'rgba(0, 0, 0, .5)'; });
      const translucent = await renderedBackdropContrast(page, probe);
      await probe.evaluate((node) => { node.style.color = 'rgb(0, 0, 0)'; node.style.background = 'linear-gradient(90deg, white, black)'; });
      const gradient = await renderedBackdropContrast(page, probe);
      await probe.evaluate((node) => node.remove());
      check(`${width}px gerçek piksel kontrast ölçümünün negatif ve pozitif kontrolleri`,
        invisible.ratio < 1.02 && readable.ratio > 20.9 && translucent.ratio > 3.8 && translucent.ratio < 4.2 && gradient.ratio < 1.05,
        `beyaz/beyaz=${invisible.ratio.toFixed(2)}, siyah/beyaz=${readable.ratio.toFixed(2)}, yarı saydam=${translucent.ratio.toFixed(2)}, degrade=${gradient.ratio.toFixed(2)}:1`);
      const splash = page.getByTestId('splash-screen');
      const heading = splash.getByRole('heading', { name: /HM26.*Türk Futbol Menajerlik Oyunu/i });
      await heading.waitFor();
      const headingContrast = await renderedBackdropContrast(page, heading);
      check(`${width}px açılış teması ve gerçek koyu zemindeki kapak yazısı okunur`,
        await page.evaluate((expected) => document.documentElement.dataset.theme === expected, theme)
        && await heading.isVisible() && await splash.getByRole('button', { name: 'Başla', exact: true }).isVisible()
        && !(await splash.getByText(/Çevrimdışı/i).count()) && headingContrast.ratio >= 4.5,
        `${headingContrast.ratio.toFixed(2)}:1`);
      await page.getByRole('button', { name: /Başla|Kayıt Yuvaları/ }).first().click();
      await page.getByText('Yeni Kariyer — Yuva 1').first().click();
      const portraits = await page.getByRole('group', { name: 'Hazır portreler' }).evaluate((group) => {
        const box = group.getBoundingClientRect();
        const buttons = [...group.querySelectorAll('button')].map((button) => button.getBoundingClientRect());
        return buttons.length === 6 && buttons.every((rect) => rect.left >= box.left - 1 && rect.right <= box.right + 1) && buttons.every((rect, i) => buttons.slice(i + 1).every((other) => rect.right <= other.left + 1 || other.right <= rect.left + 1 || rect.bottom <= other.top + 1 || other.bottom <= rect.top + 1));
      });
      check(`${width}px hazır portreler birbirine ve ekrana taşmaz`, portraits && await noPageOverflow(page));
      await page.getByLabel('Menajer Adı').fill(`Tema Testi ${width}`);
      await page.getByText('Eski Futbolcu').first().click();
      for (let i = 0; i < 6 && !(await page.getByText('Denizli Yeşilova').count()); i++) await page.getByRole('button', { name: 'Devam', exact: true }).click();
      const filters = page.getByRole('group', { name: 'Kulüp filtreleri' });
      const all = filters.getByRole('button', { name: 'Tümü', exact: true });
      const filterRatio = await contrastOf(all);
      check(`${width}px seçili kulüp filtresi dolu ve okunabilir`, await all.getAttribute('aria-pressed') === 'true' && await all.evaluate((node) => getComputedStyle(node).backgroundColor !== 'rgba(0, 0, 0, 0)') && filterRatio >= 4.5, `${filterRatio.toFixed(2)}:1`);
      await filters.getByRole('button', { name: 'Zengin Kulüpler' }).click();
      check(`${width}px filtre değişince seçili durum ve yazı korunur`, await filters.getByRole('button', { name: 'Zengin Kulüpler' }).getAttribute('aria-pressed') === 'true' && (await contrastOf(filters.getByRole('button', { name: 'Zengin Kulüpler' }))) >= 4.5);
      await all.click();
      const denizli = page.getByText('Denizli Yeşilova SK', { exact: true });
      check(`${width}px kulüp adı kırpılmadan görünür`, await denizli.evaluate((node) => node.scrollWidth <= node.clientWidth + 1 && getComputedStyle(node).textOverflow !== 'ellipsis'));
      await denizli.click();
      await page.getByRole('button', { name: /Kulüp Brifingine Git/ }).click();
      await page.getByRole('button', { name: /Kariyeri Başlat/ }).click();
      await page.getByRole('button', { name: 'Anladım' }).first().click({ timeout: 1800 }).catch(() => {});
      await goMore('Müsabakalar');
      await page.getByRole('button', { name: 'Fikstür', exact: true }).click();
      const leagues = page.getByRole('group', { name: 'Fikstür ligi' });
      const league = leagues.getByRole('button', { name: 'Miras Zirve' });
      await league.click();
      const leagueRatio = await contrastOf(league);
      check(`${width}px fikstür ligi seçildiğinde metin ve zemin birlikte değişir`, await league.getAttribute('aria-pressed') === 'true' && leagueRatio >= 4.5, `${leagueRatio.toFixed(2)}:1`);
      const themed = await page.evaluate(() => {
        const header = document.querySelector('header');
        const nav = document.querySelector('nav[aria-label="Ana gezinme"] [aria-current="page"]');
        const probe = document.createElement('span'); probe.className = 'text-ink'; document.body.appendChild(probe);
        const colors = { header: getComputedStyle(header).backgroundColor, active: getComputedStyle(nav).backgroundColor, ink: getComputedStyle(probe).color, primary: getComputedStyle(document.body).color };
        probe.remove(); return colors;
      });
      check(`${width}px yarı saydam tema sınıfları ve ink eşlemesi üretilir`, themed.header.includes('0.95') && themed.active.includes('0.05') && themed.ink === themed.primary, JSON.stringify(themed));

      await goMore('Ayarlar');
      await page.locator('[aria-label="Tema seçimi"]').waitFor();
      const target = theme === 'light' ? 'Koyu' : 'Açık';
      const instant = await page.evaluate((label) => {
        const buttons = [...document.querySelector('[aria-label="Tema seçimi"]').querySelectorAll('button')];
        const button = buttons.find((item) => item.textContent.trim() === label);
        button.click();
        return { theme: document.documentElement.dataset.theme, suppressed: document.documentElement.classList.contains('m26-theme-switching'), transition: getComputedStyle(button).transitionDuration };
      }, target);
      check(`${width}px tema değişimi düşük kontrastlı ara kareleri kapatır`, instant.theme !== theme && instant.suppressed && instant.transition === '0s', JSON.stringify(instant));
      await page.waitForFunction((label) => [...document.querySelector('[aria-label="Tema seçimi"]').querySelectorAll('button')].some((button) => button.textContent.trim() === label && button.getAttribute('aria-pressed') === 'true'), target);
      check(`${width}px yeni temada seçili seçenek okunur`, (await contrastOf(page.getByRole('group', { name: 'Tema seçimi' }).getByRole('button', { name: target }))) >= 4.5);
      const sizeGroup = page.getByRole('group', { name: 'Metin boyutu' });
      const big = sizeGroup.getByRole('button', { name: 'Büyük' });
      const normalSize = await big.evaluate((node) => parseFloat(getComputedStyle(node).fontSize));
      await big.click(); await page.waitForFunction(() => document.documentElement.dataset.textSize === 'buyuk');
      const bigSize = await big.evaluate((node) => parseFloat(getComputedStyle(node).fontSize));
      await sizeGroup.getByRole('button', { name: 'Küçük' }).click(); await page.waitForFunction(() => document.documentElement.dataset.textSize === 'kucuk');
      const smallSize = await big.evaluate((node) => parseFloat(getComputedStyle(node).fontSize));
      check(`${width}px metin boyutu sabit piksel etiketlerini de değiştirir`, bigSize > normalSize && smallSize < normalSize, `${smallSize}/${normalSize}/${bigSize}px`);
      await big.click();
      const high = page.getByRole('switch', { name: 'Yüksek kontrast' });
      const reduced = page.getByRole('switch', { name: 'Azaltılmış hareket' });
      await page.waitForFunction(() => !document.documentElement.classList.contains('m26-theme-switching'));
      const motionProbeBefore = await page.evaluate(() => {
        const probe = document.createElement('div');
        probe.id = 'qa-motion-probe';
        Object.assign(probe.style, { position: 'fixed', pointerEvents: 'none', width: '1px', height: '1px', transition: 'transform 10s linear', transform: 'translateX(0px)' });
        document.body.appendChild(probe);
        getComputedStyle(probe).transform; // establish the initial style before starting a real transition
        probe.style.transform = 'translateX(80px)';
        return probe.getAnimations().filter((animation) => animation.transitionProperty === 'transform').length;
      });
      await high.click(); await reduced.click();
      await page.waitForFunction(() => document.documentElement.classList.contains('m26-hc') && document.documentElement.classList.contains('m26-rm'));
      const motionProbeAfter = await page.evaluate(() => {
        const probe = document.getElementById('qa-motion-probe');
        const style = getComputedStyle(probe);
        const result = { property: style.transitionProperty, transform: style.transform, transitions: probe.getAnimations().filter((animation) => animation.transitionProperty).length };
        probe.remove();
        return result;
      });
      check(`${width}px kariyerin azaltılmış hareket tercihi etkin CSS geçişlerini iptal eder`, motionProbeBefore > 0 && motionProbeAfter.property === 'none' && motionProbeAfter.transform === 'matrix(1, 0, 0, 1, 80, 0)' && motionProbeAfter.transitions === 0, JSON.stringify({ before: motionProbeBefore, after: motionProbeAfter }));
      const switchColors = await high.evaluate((button) => {
        const track = button.querySelector('span.relative'); const thumb = track?.firstElementChild;
        return { track: getComputedStyle(track).backgroundColor, thumb: getComputedStyle(thumb).backgroundColor };
      });
      const thumbRatio = await high.evaluate((button) => {
        const parse = (s) => s.match(/[\d.]+/g).slice(0, 3).map(Number).map((v) => v / 255).map((v) => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4).reduce((n, v, i) => n + v * [.2126, .7152, .0722][i], 0);
        const track = button.querySelector('span.relative'); const a = parse(getComputedStyle(track).backgroundColor), b = parse(getComputedStyle(track.firstElementChild).backgroundColor);
        return (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
      });
      check(`${width}px kontrast ve azaltılmış hareket anahtarları görünür ve çalışır`, await high.getAttribute('aria-checked') === 'true' && await reduced.getAttribute('aria-checked') === 'true' && thumbRatio >= 3, `${thumbRatio.toFixed(2)}:1 ${JSON.stringify(switchColors)}`);
      await waitForSave(page, (save) => save?.career?.settings?.textSize === 'buyuk' && save.career.settings.highContrast && save.career.settings.reduceMotion);
      // Block the application bundle for one reload: only the inline bootstrap
      // can apply these preferences, before React has a chance to run.
      const bundle = '**/assets/index-*.js';
      await page.route(bundle, (route) => route.fulfill({ status: 200, contentType: 'text/javascript', body: '// Bootstrap-only check' }));
      await page.reload({ waitUntil: 'load' });
      const boot = await page.evaluate(() => ({
        theme: document.documentElement.dataset.theme,
        size: document.documentElement.dataset.textSize,
        font: getComputedStyle(document.documentElement).fontSize,
        high: document.documentElement.classList.contains('m26-hc'),
        reduced: document.documentElement.classList.contains('m26-rm'),
      }));
      check(`${width}px tema ve konfor tercihleri uygulama açılmadan yüklenir`, boot.theme === (target === 'Koyu' ? 'dark' : 'light') && boot.size === 'buyuk' && boot.font === '18px' && boot.high && boot.reduced, JSON.stringify(boot));
      await page.unroute(bundle);
      await page.reload({ waitUntil: 'networkidle' });
      await page.getByRole('button', { name: /Devam Et/ }).first().click();
      await page.getByRole('button', { name: 'Anladım' }).first().click({ timeout: 1000 }).catch(() => {});
      await goMore('Ayarlar');
      await page.locator('[aria-label="Tema seçimi"]').waitFor();
      await chooseTheme('Sistem');
      await page.emulateMedia({ colorScheme: 'dark' });
      await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
      await page.emulateMedia({ colorScheme: 'light' });
      await page.waitForFunction(() => document.documentElement.dataset.theme === 'light');
      check(`${width}px sistem teması canlı sistem değişimine uyar`, await page.evaluate(() => localStorage.getItem('manager26-theme') === 'auto' && document.documentElement.dataset.theme === 'light'));
      await chooseTheme('Koyu');
      await nav('Merkez').click();
      const paper = page.getByTestId('hub-weekly-paper'); await paper.scrollIntoViewIfNeeded();
      const icon = await paper.evaluate((node) => ({ dark: getComputedStyle(node.querySelector('.gi-dark')).display, ivory: getComputedStyle(node.querySelector('.gi-ivory')).display }));
      check(`${width}px açık gazete ikonunda koyu tema da doğru varlığı kullanır`, icon.dark !== 'none' && icon.ivory === 'none', JSON.stringify(icon));
      await goMore('Ayarlar');
      await page.locator('[aria-label="Tema seçimi"]').waitFor();
      await page.getByRole('switch', { name: 'Yüksek kontrast' }).click();
      await page.getByRole('switch', { name: 'Azaltılmış hareket' }).click();
      await chooseTheme(theme === 'light' ? 'Açık' : 'Koyu');
      await nav('Merkez').click();
      for (let day = 0; day < 8; day++) {
        const next = page.getByRole('button', { name: /Sonraki Gün/ });
        if (!(await next.count())) break;
        await next.first().click();
        // Olaysız gün modal açmaz (P1.1); yalnız dikkat isteyen günde özet kapatılır.
        const summary = page.getByRole('dialog', { name: 'Gün Sonu Özeti' });
        if (await summary.waitFor({ state: 'visible', timeout: 1500 }).then(() => true, () => false)) {
          await summary.getByRole('button', { name: 'Tamam' }).click();
        }
      }
      await page.getByRole('button', { name: /Maç Merkezine Git/ }).first().click();
      await page.getByRole('button', { name: /Maça Başla/ }).first().click();
      await page.getByRole('button', { name: 'Maçı duraklat' }).click();
      const score = page.getByRole('banner', { name: 'Sabit maç skorbordu' });
      const scoreFits = await score.evaluate((header) => {
        const bounds = header.getBoundingClientRect();
        return [...header.querySelectorAll('[data-score-club]')].length === 2 && [...header.querySelectorAll('[data-score-club], [aria-label="Maç oynatma hızı"] button')].every((node) => { const r = node.getBoundingClientRect(); return r.left >= bounds.left && r.right <= bounds.right && node.scrollWidth <= node.clientWidth + 1; });
      });
      check(`${width}px maç skorbordu büyük metinde kulüpleri ve hızı kırpmaz`, scoreFits && (await contrastOf(score.locator('[data-score-club="home"]'))) >= 4.5 && await noPageOverflow(page));
      await page.getByRole('tab', { name: 'Canlı Puan Durumu' }).click();
      const matchRow = page.locator('[data-match-club="true"]').first();
      const matchRatio = await contrastOf(matchRow.locator('.text-primary').first());
      check(`${width}px canlı tablonun vurgulu satırı okunur`, await matchRow.count() > 0 && matchRatio >= 4.5 && await page.getByText('KAYDEDİLMEDİ', { exact: true }).isVisible(), `${matchRatio.toFixed(2)}:1`);
      await page.getByRole('dialog', { name: 'Canlı Puan Durumu' }).getByRole('button', { name: 'Değişiklik', exact: true }).click();
      const panel = page.getByRole('tabpanel', { name: 'Oyuncu Değişikliği' });
      const lists = panel.locator('.grid.grid-cols-2.gap-1');
      const out = lists.nth(0).getByRole('button').first(); const incoming = lists.nth(1).getByRole('button').first();
      await out.click(); await incoming.click();
      const outRatio = await contrastOf(out.locator('span').first()), inRatio = await contrastOf(incoming.locator('span').first());
      check(`${width}px sahadan ve yedekten seçilen oyuncuların ayrıntıları okunur`, await out.getAttribute('aria-pressed') === 'true' && await incoming.getAttribute('aria-pressed') === 'true' && outRatio >= 4.5 && inRatio >= 4.5, `${outRatio.toFixed(2)} / ${inRatio.toFixed(2)}:1`);
      const consoleIcons = await page.getByRole('tablist', { name: 'Maç konsolu sekmeleri' }).evaluate((node) => [...node.querySelectorAll('button')].every((button) => {
        const light = button.querySelector('.gi-ivory'), dark = button.querySelector('.gi-dark');
        return light && dark ? getComputedStyle(light).display !== 'none' && getComputedStyle(dark).display === 'none' : !!button.querySelector('svg');
      }));
      check(`${width}px gece konsolu simgeleri tema ne olursa olsun açık kalır`, consoleIcons);
      check(`${width}px yakalanmamış tarayıcı hatası yok`, errors.length === 0, errors.join(' | '));
    } catch (error) {
      failed++; console.error(`❌ ${width}px senaryo: ${error?.stack ?? error}`);
    } finally { await context.close(); await browser.close(); }
  }
} finally {
  await new Promise((resolve, reject) => { production.httpServer.close((error) => error ? reject(error) : resolve()); production.httpServer.closeAllConnections?.(); });
}

// The existing controlled history fixture provides populated stats without
// simulating an entire season. It is served by Vite's dev server, not shipped.
const fixtureServer = await createServer({ server: { host: '127.0.0.1', port: 5173, strictPort: false }, logLevel: 'silent' });
await fixtureServer.listen();
const fixtureBase = `http://127.0.0.1:${fixtureServer.httpServer.address().port}`;
const fixtureBrowser = await launch();
try {
  const page = await fixtureBrowser.newPage({ viewport: { width: 320, height: 720 }, reducedMotion: 'reduce' });
  await page.goto(`${fixtureBase}/tools/roster-league-fixture.html?scenario=history&theme=light`);
  await page.waitForFunction(() => typeof window.__rosterModel === 'function');
  await page.getByRole('button', { name: 'Test: İstatistik' }).click();
  await page.getByRole('tab', { name: 'Lig Analizi' }).click();
  const table = page.getByRole('region', { name: /Ev ve deplasman istatistikleri/ });
  const before = await table.evaluate((node) => ({ width: node.clientWidth, scroll: node.scrollWidth }));
  await table.focus();
  for (let i = 0; i < 12; i++) await page.keyboard.press('ArrowRight');
  await page.waitForFunction((node) => node.scrollLeft >= node.scrollWidth - node.clientWidth - 1, await table.elementHandle());
  const after = await table.evaluate((node) => ({ left: node.scrollLeft, max: node.scrollWidth - node.clientWidth, focused: document.activeElement === node }));
  check('320px dolu ev/deplasman tablosu klavyeyle son sütununa kayar', before.scroll > before.width && after.focused && after.left >= after.max - 1 && await noPageOverflow(page), JSON.stringify({ before, after }));
} catch (error) { failed++; console.error(`❌ istatistik tablosu: ${error?.stack ?? error}`); }
finally { await fixtureBrowser.close(); await fixtureServer.close(); }

console.log(`\nTHEME-UI BROWSER: ${passed}/${passed + failed} geçti (${widths.map((width) => `${width}px`).join(' + ')})`);
process.exit(failed ? 1 : 0);
