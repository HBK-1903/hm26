// Focused production-CSS checks for the shared UI control feedback.
// Run after `npm run build`; emulated pointer modes are not physical-device tests.
import { chromium } from 'playwright';
import { preview } from 'vite';

const executablePath = process.env.HM26_CHROMIUM;
const launchOptions = executablePath
  ? { executablePath, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] }
  : { headless: true };
let server;
let browser;
let passed = 0;
let failed = 0;
const check = (label, ok, detail = '') => {
  ok ? passed++ : failed++;
  console.log(`${ok ? '✅' : '❌'} ${label}${detail ? ` | ${detail}` : ''}`);
};
const makeProbes = (page) => page.evaluate(() => {
  document.getElementById('qa-m26-control-probes')?.remove();
  const host = document.createElement('div');
  host.id = 'qa-m26-control-probes';
  host.setAttribute('aria-hidden', 'true');
  const make = (tag, id, role, top, { disabled = false, ariaDisabled = false } = {}) => {
    const element = document.createElement(tag);
    element.id = id;
    element.textContent = id.replace('qa-control-', '');
    if (role) element.setAttribute('role', role);
    if (ariaDisabled) element.setAttribute('aria-disabled', 'true');
    if (tag === 'button') element.type = 'button';
    if (disabled) element.disabled = true;
    if (role === 'button') element.tabIndex = 0;
    Object.assign(element.style, {
      position: 'fixed', left: '12px', top: `${top}px`, zIndex: '2147483647',
      width: '150px', height: '44px', display: 'flex', alignItems: 'center', justifyContent: 'center',
      border: '1px solid white', borderRadius: '8px', backgroundColor: 'rgb(36, 67, 49)',
      color: 'white', font: '14px system-ui, sans-serif',
    });
    host.append(element);
    return element;
  };
  make('button', 'qa-control-native', null, 16);
  make('button', 'qa-control-disabled', null, 72, { disabled: true });
  make('button', 'qa-control-disabled-tab', 'tab', 352, { disabled: true });
  make('button', 'qa-control-switch', 'switch', 128);
  make('button', 'qa-control-tab', 'tab', 184);
  make('div', 'qa-control-card', 'button', 240);
  make('div', 'qa-control-aria-disabled', 'button', 296, { ariaDisabled: true });
  const positioned = make('button', 'qa-control-positioned', null, 408);
  positioned.style.left = '195px';
  positioned.style.top = '430px';
  positioned.style.transform = 'translate(-50%, -50%)';
  document.body.append(host);
  return { width: innerWidth, height: innerHeight };
});
const readControl = (page, id) => page.locator(`#${id}`).evaluate((element) => {
  const style = getComputedStyle(element);
  return {
    transitionProperty: style.transitionProperty.split(',').map((value) => value.trim()),
    transitionDuration: style.transitionDuration,
    scale: style.scale,
    filter: style.filter,
    cursor: style.cursor,
  };
});
const pressAt = async (page, id) => {
  const bounds = await page.locator(`#${id}`).boundingBox();
  if (!bounds) throw new Error(`${id} için görünür kontrol sınırı bulunamadı`);
  await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
  await page.mouse.down();
};
const scaleNumber = (value) => value === 'none' ? 1 : Number.parseFloat(value);

try {
  server = await preview({ preview: { host: '127.0.0.1', port: 0, strictPort: true }, logLevel: 'silent' });
  const base = `http://127.0.0.1:${server.httpServer.address().port}`;
  browser = await chromium.launch(launchOptions);

  // Desktop pointer: hover is deliberate and enabled, while press/selected
  // feedback remains immediately testable in the actual production bundle.
  {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'no-preference', serviceWorkers: 'block' });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    try {
      await page.goto(base, { waitUntil: 'domcontentloaded' });
      await page.locator('[data-testid="splash-screen"]').waitFor();
      await makeProbes(page);
      const desktopPointer = await page.evaluate(() => matchMedia('(hover: hover) and (pointer: fine)').matches);
      check('Masaüstü tarayıcı fare hover kipinde', desktopPointer);

      for (const [id, label] of [
        ['qa-control-native', 'Ortak buton'],
        ['qa-control-switch', 'Anahtar rolü'],
        ['qa-control-tab', 'Sekme rolü'],
        ['qa-control-card', 'Tıklanabilir kart'],
      ]) {
        const style = await readControl(page, id);
        check(`${label}: basma ve durum geçişleri tanımlı`,
          style.transitionProperty.includes('scale')
          && style.transitionProperty.includes('filter')
          && style.transitionProperty.includes('border-color')
          && !style.transitionProperty.includes('background-color')
          && !style.transitionProperty.includes('color')
          && !style.transitionProperty.includes('opacity')
          && style.transitionDuration.includes('0.12s'), JSON.stringify(style));
      }

      const bounds = await page.locator('#qa-control-native').boundingBox();
      if (!bounds) throw new Error('Ortak buton sınırı bulunamadı');
      await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
      await page.waitForFunction(() => {
        const match = getComputedStyle(document.getElementById('qa-control-native')).filter.match(/brightness\(([^)]+)\)/);
        return !!match && Number.parseFloat(match[1]) > 1.02;
      });
      const hovered = await readControl(page, 'qa-control-native');
      const hoverBrightness = Number.parseFloat(hovered.filter.match(/brightness\(([^)]+)\)/)?.[1] ?? '1');
      check('Hover rengi yalnız fareyle, hafif parlaklıkla tepki verir', Math.abs(hoverBrightness - 1.025) < 0.006, hovered.filter);

      await page.mouse.down();
      await page.waitForFunction(() => {
        const style = getComputedStyle(document.getElementById('qa-control-native'));
        const scale = style.scale === 'none' ? 1 : Number.parseFloat(style.scale);
        const match = style.filter.match(/brightness\(([^)]+)\)/);
        return scale < 0.99 && !!match && Number.parseFloat(match[1]) > 1.035;
      });
      const pressed = await readControl(page, 'qa-control-native');
      const pressBrightness = Number.parseFloat(pressed.filter.match(/brightness\(([^)]+)\)/)?.[1] ?? '1');
      check('Basılı tutuş hafifçe küçülür ve aydınlanır', scaleNumber(pressed.scale) < 0.99 && pressBrightness > 1.035, JSON.stringify(pressed));
      await page.mouse.up();
      await page.mouse.move(350, 700);
      await page.waitForFunction(() => {
        const style = getComputedStyle(document.getElementById('qa-control-native'));
        const scale = style.scale === 'none' ? 1 : Number.parseFloat(style.scale);
        return scale > 0.999 && style.filter === 'none';
      });
      check('Bırakınca ölçek ve hover etkisi normale döner', true);

      await pressAt(page, 'qa-control-disabled');
      const disabled = await readControl(page, 'qa-control-disabled');
      check('Devre dışı buton basma animasyonu almaz', scaleNumber(disabled.scale) > 0.999 && disabled.filter === 'none', JSON.stringify(disabled));
      await page.mouse.up(); await page.mouse.move(350, 700);

      await pressAt(page, 'qa-control-disabled-tab');
      const disabledTab = await readControl(page, 'qa-control-disabled-tab');
      check('Devre dışı sekme animasyon listesine alınmaz', scaleNumber(disabledTab.scale) > 0.999 && !disabledTab.transitionProperty.includes('scale'), JSON.stringify(disabledTab));
      await page.mouse.up(); await page.mouse.move(350, 700);

      await pressAt(page, 'qa-control-aria-disabled');
      const ariaDisabled = await readControl(page, 'qa-control-aria-disabled');
      check('ARIA devre dışı özel kontrol basma animasyonu almaz', scaleNumber(ariaDisabled.scale) > 0.999 && !ariaDisabled.transitionProperty.includes('scale'), JSON.stringify(ariaDisabled));
      await page.mouse.up(); await page.mouse.move(350, 700);

      const positionedButton = page.locator('#qa-control-positioned');
      const transformBeforePress = await positionedButton.evaluate((element) => getComputedStyle(element).transform);
      await pressAt(page, 'qa-control-positioned');
      await page.waitForFunction(() => {
        const value = getComputedStyle(document.getElementById('qa-control-positioned')).scale;
        return value !== 'none' && Number.parseFloat(value) < 0.99;
      });
      const positionedDuringPress = await positionedButton.evaluate((element) => ({
        scale: getComputedStyle(element).scale,
        transform: getComputedStyle(element).transform,
      }));
      check('Basılı butonun önceden var olan konumlandırma transformu korunur',
        scaleNumber(positionedDuringPress.scale) < 0.99 && positionedDuringPress.transform === transformBeforePress,
        JSON.stringify({ before: transformBeforePress, during: positionedDuringPress }));
      await page.mouse.up(); await page.mouse.move(350, 700);

      // A settings toggle or theme switch should not interpolate its thumb or
      // change-size feedback while the user's saved reduced-motion setting is on.
      await page.evaluate(() => document.documentElement.classList.add('m26-rm'));
      await pressAt(page, 'qa-control-switch');
      const careerReduced = await readControl(page, 'qa-control-switch');
      check('Kariyer azaltılmış hareket ayarı basma ölçeğini kaldırır', scaleNumber(careerReduced.scale) > 0.999 && careerReduced.transitionProperty.join(',') === 'none', JSON.stringify(careerReduced));
      await page.mouse.up(); await page.mouse.move(350, 700);
      await page.evaluate(() => document.documentElement.classList.remove('m26-rm'));

      await page.emulateMedia({ reducedMotion: 'reduce' });
      await pressAt(page, 'qa-control-tab');
      const systemReduced = await readControl(page, 'qa-control-tab');
      check('Sistem azaltılmış hareket tercihi basma ölçeğini kaldırır', scaleNumber(systemReduced.scale) > 0.999 && systemReduced.transitionProperty.join(',') === 'none', JSON.stringify(systemReduced));
      await page.mouse.up();
      check('Production CSS etkileşim akışında tarayıcı hatası yok', errors.length === 0, errors.join(' | '));
    } catch (error) {
      failed++; console.error(`❌ Masaüstü buton tepkileri: ${error?.stack ?? error}`);
    }
    await context.close();
  }

  // Touch emulation has no hover affordance, but press feedback still works.
  {
    const context = await browser.newContext({
      viewport: { width: 320, height: 720 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2,
      reducedMotion: 'no-preference', serviceWorkers: 'block',
    });
    const page = await context.newPage();
    try {
      await page.goto(base, { waitUntil: 'domcontentloaded' });
      await page.locator('[data-testid="splash-screen"]').waitFor();
      await makeProbes(page);
      const pointerModes = await page.evaluate(() => ({
        coarse: matchMedia('(pointer: coarse)').matches,
        hover: matchMedia('(hover: hover) and (pointer: fine)').matches,
      }));
      check('320 px dokunmatik profilde hover efekti kapalı', pointerModes.coarse && !pointerModes.hover, JSON.stringify(pointerModes));
      await page.mouse.move(80, 38);
      const hover = await readControl(page, 'qa-control-native');
      check('Dokunmatik profilde fare hover filtresi uygulanmaz', hover.filter === 'none', hover.filter);
      await page.mouse.down();
      await page.waitForFunction(() => Number.parseFloat(getComputedStyle(document.getElementById('qa-control-native')).scale) < 0.999);
      const pressed = await readControl(page, 'qa-control-native');
      check('Dokunmatik profilde basma tepkisi çalışır', scaleNumber(pressed.scale) < 0.999, JSON.stringify(pressed));
      await page.mouse.up();
      await page.waitForFunction(() => { const value = getComputedStyle(document.getElementById('qa-control-native')).scale; return (value === 'none' ? 1 : Number.parseFloat(value)) > 0.999; });
    } catch (error) {
      failed++; console.error(`❌ Dokunmatik buton tepkileri: ${error?.stack ?? error}`);
    }
    await context.close();
  }
} catch (error) {
  failed++; console.error(`❌ Buton feedback tarayıcı testi: ${error?.stack ?? error}`);
} finally {
  await browser?.close();
  await server?.close();
}
console.log(`\nBUTTON-FEEDBACK: ${passed}/${passed + failed}`);
if (failed) process.exit(1);
