// Real browser, GameProvider and MatchSession; every career is an isolated fixture.
import { chromium } from 'playwright';
import { createServer as createNetServer } from 'node:net';
import { createServer as createViteServer } from 'vite';
import { mkdirSync } from 'node:fs';

const probe = createNetServer();
await new Promise((resolve, reject) => { probe.once('error', reject); probe.listen(0, '127.0.0.1', resolve); });
const port = probe.address().port;
await new Promise((resolve) => probe.close(resolve));
const server = await createViteServer({ server: { host: '127.0.0.1', port, strictPort: true }, logLevel: 'silent' });
await server.listen();
const base = `http://127.0.0.1:${port}/tools/live-resume-fixture.html?strict`;
const launch = () => chromium.launch({ ...(process.env.HM26_CHROMIUM ? { executablePath: process.env.HM26_CHROMIUM } : {}),
  headless: true, args: ['--no-sandbox', '--single-process', '--no-zygote', '--disable-dev-shm-usage'] });
const shots = process.env.HM26_SCREENSHOTS;
if (shots) mkdirSync(shots, { recursive: true });
let passed = 0, failed = 0;
const check = (name, ok, detail = '') => { ok ? passed++ : failed++; console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ` | ${detail}` : ''}`); };
const screenshot = async (page, name) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png` }); };
const initial = async (page, profile) => {
  page.setDefaultTimeout(12000);
  await page.goto(base);
  await page.waitForFunction(() => !!window.__liveStore && !!document.querySelector('[data-testid="matchday-prep"]'));
  const notice = page.getByRole('button', { name: 'Anladım' });
  if (await notice.count()) await notice.first().click();
  await page.evaluate((p) => {
    window.__liveStore.setAppearance(p.theme, { reduceMotion: p.reduce, textSize: p.size, highContrast: p.hc });
    window.__liveStore.setIntroPlan();
  }, profile);
  await page.waitForFunction(() => window.__liveStore.snapshot().tactics[1].name === 'Yayın QA Planı');
  await page.getByRole('group', { name: 'Maç planı seçimi' }).locator('button').nth(1).click();
  const facts = await page.evaluate(async () => {
    const facts = window.__liveStore.introFacts(1);
    const { CLUBS, INTERNATIONAL_CLUBS, clubById } = await import('/src/data/clubs.ts');
    const { pitchTeamColors } = await import('/src/components/assets/pitchPresentation.ts');
    const team = clubById(window.__liveStore.snapshot().career.clubId);
    const clubs = [...CLUBS, ...INTERNATIONAL_CLUBS];
    const home = clubs.find((club) => club.name === facts.home.name);
    const away = clubs.find((club) => club.name === facts.away.name);
    if (!home || !away) throw new Error('Fixture clubs not found');
    const colors = pitchTeamColors(home, away), kit = colors[facts.side];
    return { ...facts, teamName: team.name, teamColor: kit.fill, teamTrim: kit.outline, alternateKit: facts.side === 'away' && colors.alternateAway };
  });
  const before = await page.evaluate(() => JSON.stringify(window.__liveStore.snapshot()));
  await page.getByTestId('open-match-broadcast').click();
  await page.getByTestId('broadcast-lineup-open').click();
  return { facts, before };
};
const seek = async (page, value) => {
  await page.getByTestId('walkout-time').evaluate((input, next) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, String(next));
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }, value);
  await page.waitForFunction((next) => Number(document.querySelector('[data-testid="walkout-time"]')?.value) === next
    && document.querySelector('[data-testid="match-walkout"]')?.getAttribute('data-motion') !== 'playing', value);
};
const snap = (page) => page.evaluate(() => {
  const attr = (selector, key) => document.querySelector(selector)?.getAttribute(key) ?? '';
  return {
    time: Number(attr('[data-testid="walkout-scene"]', 'data-time')),
    gate: Number(attr('[data-testid="walkout-gate"]', 'data-open')),
    viewBox: attr('[data-testid="walkout-camera"]', 'viewBox'),
    fan: attr('[data-testid="walkout-fan"]', 'data-wave'),
    phase: attr('[data-testid="match-walkout"]', 'data-phase'),
    players: [...document.querySelectorAll('[data-testid="walkout-player"]')].map((node) => ({
      id: node.getAttribute('data-player-id'), group: node.getAttribute('data-slot-group'), kit: node.getAttribute('data-kit-color'), trim: node.getAttribute('data-kit-trim'),
      name: node.querySelector('title')?.textContent?.split(' · ')[0], progress: Number(node.getAttribute('data-progress')),
      opacity: Number(node.getAttribute('opacity')), transform: node.getAttribute('transform'),
      leg: node.querySelector('[data-testid="walkout-left-leg"]')?.getAttribute('transform'),
      arm: node.querySelector('[data-testid="walkout-left-arm"]')?.getAttribute('transform'),
    })),
  };
});
const layout = (page) => page.evaluate(() => {
  const content = document.querySelector('[data-testid="cinematic-decisions"]');
  const scene = document.querySelector('[data-testid="walkout-scene"]').getBoundingClientRect();
  const rect = (selector) => {
    const node = document.querySelector(selector), r = node?.getBoundingClientRect();
    return r ? { left: r.left, right: r.right, top: r.top, bottom: r.bottom, height: r.height,
      inside: r.left >= -1 && r.right <= innerWidth + 1 && r.top >= -1 && r.bottom <= innerHeight + 1 && r.height >= 44 } : { inside: false };
  };
  const playersFit = [...document.querySelectorAll('[data-testid="walkout-player"]')].every((node) => {
    const r = node.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && r.left >= scene.left - 1 && r.right <= scene.right + 1 && r.top >= scene.top - 1 && r.bottom <= scene.bottom + 1;
  });
  return { noOverflow: document.documentElement.scrollWidth <= innerWidth + 1 && content.scrollWidth <= content.clientWidth + 1,
    scene: { left: scene.left, right: scene.right, top: scene.top, bottom: scene.bottom, width: scene.width, height: scene.height },
    actions: [rect('[data-testid="walkout-back"]'), rect('[data-testid="walkout-start"]')], playersFit };
});

try {
  for (const profile of [
    { name: '320-light', width: 320, height: 720, theme: 'light', reduce: false, size: 'normal', hc: false },
    { name: '320-short', width: 320, height: 480, theme: 'light', reduce: false, size: 'normal', hc: false },
    { name: '390-dark-large', width: 390, height: 844, theme: 'dark', reduce: true, size: 'buyuk', hc: true },
    { name: '844-landscape', width: 844, height: 390, theme: 'light', reduce: false, size: 'buyuk', hc: false },
    { name: '1280-desktop', width: 1280, height: 800, theme: 'dark', reduce: false, size: 'normal', hc: false },
  ]) {
    const browser = await launch();
    const context = await browser.newContext({ viewport: { width: profile.width, height: profile.height }, locale: 'tr-TR' });
    const page = await context.newPage();
    const errors = []; page.on('pageerror', (error) => errors.push(error.message));
    try {
      const { facts, before } = await initial(page, profile);
      const open = page.getByTestId('broadcast-open-walkout');
      await open.dispatchEvent('click', { detail: 2 });
      check(`${profile.name}: tekrarlı dokunuş seremoniyi kazara açmaz`, await page.getByTestId('match-broadcast-intro').getAttribute('data-stage') === 'lineup');
      await open.click();
      const ceremony = page.getByTestId('match-walkout'); await ceremony.waitFor();
      const scene = page.getByTestId('walkout-scene');
      const players = (await snap(page)).players;
      check(`${profile.name}: sahnede gerçek seçili oyuncular, sıra, mevkiler ve canlı maçtaki forma renkleri var`,
        JSON.stringify(players.map(({ id, group, name }) => ({ id, group, name }))) === JSON.stringify(facts.slots.map(({ id, group, name }) => ({ id, group, name })))
        && players.length === 11 && players.every((p) => p.kit === facts.teamColor && p.trim === facts.teamTrim)
        && await ceremony.getAttribute('data-kit') === (facts.alternateKit ? 'alternate' : 'primary')
        && (await ceremony.innerText()).includes('Alternatif forma') === facts.alternateKit);
      check(`${profile.name}: gerçek ev sahibi stadı ve takım gösterilir, maç henüz başlamaz`, (await scene.getByTestId('walkout-camera').getAttribute('aria-label')).includes(facts.home.stadium)
        && (await ceremony.innerText()).includes(facts.teamName) && await page.getByRole('timer').count() === 0);
      check(`${profile.name}: sahne başlığı klavye odağını alır`, await page.getByRole('heading', { name: 'Takım sahaya çıkıyor' }).evaluate((node) => node === document.activeElement));
      await page.getByTestId('walkout-start').dispatchEvent('click', { detail: 2 });
      check(`${profile.name}: tekrarlı dokunuş seremoniden maçı yanlışlıkla başlatmaz`, await ceremony.isVisible() && await page.getByRole('timer').count() === 0);
      if (profile.reduce) {
        check(`${profile.name}: oyun içi azaltılmış hareket son kareyi gösterir ve yeniden oynatmayı kapatır`, await ceremony.getAttribute('data-motion') === 'reduced'
          && await ceremony.getAttribute('data-phase') === 'Takım sahada dizildi' && await page.getByTestId('walkout-replay').isDisabled());
      } else {
        await page.waitForFunction(() => Number(document.querySelector('[data-testid="walkout-scene"]')?.getAttribute('data-time')) >= 1_200);
        const movingGate = await snap(page);
        check(`${profile.name}: açılış gerçekten ilerler ve tünel kapıları hareket eder`, await ceremony.getAttribute('data-motion') === 'playing' && movingGate.gate > 0);
        await page.getByTestId('walkout-play').click();
        const paused = await snap(page); await page.waitForTimeout(250);
        check(`${profile.name}: duraklatma kamera, kapı, tribün ve oyuncuları dondurur`, await ceremony.getAttribute('data-motion') === 'paused' && JSON.stringify(paused) === JSON.stringify(await snap(page)));
      }
      await seek(page, 350);
      const walking = await snap(page);
      check(`${profile.name}: tünelden çıkanlar sırayla hareket eder, yürüyüş ve tribün tek saate bağlıdır`, walking.gate === 1
        && walking.players.filter((p) => p.progress > 0).length > 0 && walking.players.filter((p) => p.progress > 0).length < 11
        && walking.players.some((p) => p.progress > 0 && p.progress < 1 && p.leg !== 'rotate(0.00 -7 -25)'));
      await screenshot(page, `walkout-${profile.name}-walking`);
      if (profile.name === '320-light') {
        await page.getByTestId('walkout-play').click();
        await page.waitForFunction((time) => Number(document.querySelector('[data-testid="walkout-scene"]')?.getAttribute('data-time')) > time + 300, walking.time);
        const liveWalk = await snap(page);
        check('Gerçek zamanlı oynatmada oyuncu adımı, kol/bacak ritmi ve tribün değişir', liveWalk.players[0].transform !== walking.players[0].transform
          && liveWalk.players[0].leg !== walking.players[0].leg && liveWalk.players[0].arm !== walking.players[0].arm && liveWalk.fan !== walking.fan);
        await page.getByTestId('walkout-play').click();
        await seek(page, 350);
      }
      await seek(page, 700);
      const later = await snap(page);
      check(`${profile.name}: yürüyenler ilerler, diğer seçili oyuncular da sırayla çıkar`, later.players.every((p) => p.progress > 0)
        && later.players[0].progress > walking.players[0].progress && later.players[0].transform !== walking.players[0].transform && later.fan !== walking.fan);
      await seek(page, 350);
      check(`${profile.name}: aynı sahne zamanı tamamen aynı kareyi geri getirir`, JSON.stringify(walking) === JSON.stringify(await snap(page)));
      const slider = page.getByRole('slider', { name: 'Sahaya çıkış sahnesi zamanı' });
      await slider.focus(); await page.keyboard.press('End');
      await page.waitForFunction(() => document.querySelector('[data-testid="match-walkout"]')?.getAttribute('data-phase') === 'Takım sahada dizildi');
      const final = await snap(page), bounds = await layout(page);
      check(`${profile.name}: son karede tüm seçili 11 sabit ve sahne içinde`, final.players.every((p) => p.progress === 1 && p.opacity === 1)
        && bounds.playersFit && final.gate === 1, JSON.stringify(bounds.scene));
      check(`${profile.name}: sahne ve 44px manuel eylemler taşmadan erişilir`, bounds.noOverflow && bounds.actions.every((r) => r.inside), JSON.stringify(bounds));
      await screenshot(page, `walkout-${profile.name}-final`);
      await page.getByTestId('walkout-roster').locator('summary').click();
      const rosterText = await page.getByTestId('walkout-roster').innerText();
      check(`${profile.name}: gerçek oyuncu adları yazılı kadroda bulunur`, await page.getByTestId('walkout-roster').locator('li').count() === facts.slots.length
        && facts.slots.every((p) => rosterText.includes(p.name)));
      check(`${profile.name}: son kare kendiliğinden maçı veya kariyeri ilerletmez`, await page.getByRole('timer').count() === 0
        && before === await page.evaluate(() => JSON.stringify(window.__liveStore.snapshot())));

      if (profile.name === '320-light') {
        let focusInside = true;
        for (let i = 0; i < 16; i++) {
          await page.keyboard.press('Tab');
          focusInside &&= await page.getByRole('dialog', { name: 'Maç Önü Yayını' }).evaluate((node) => node.contains(document.activeElement));
        }
        check('Seremoni kontrollerinde klavyeyle dolaşırken odak açık diyalogda kalır', focusInside);
        await page.getByTestId('walkout-replay').click();
        await page.waitForFunction(() => Number(document.querySelector('[data-testid="walkout-scene"]')?.getAttribute('data-time')) > 200);
        check('Yeniden oynat sahneyi baştan ve gerçek zamanla başlatır', await ceremony.getAttribute('data-motion') === 'playing' && (await snap(page)).time < 2_300);
        await page.getByTestId('cinematic-camera-toggle').click();
        check('Sabit kamera seçimi yürüyüşü durdurmadan geniş kadraja geçer', await ceremony.getAttribute('data-camera') === 'fixed'
          && (await snap(page)).viewBox === '0 0 640 420' && await ceremony.getAttribute('data-motion') === 'playing');
        await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, value: true }); document.dispatchEvent(new Event('visibilitychange')); });
        await page.waitForFunction(() => document.querySelector('[data-testid="match-walkout"]')?.getAttribute('data-motion') === 'paused');
        const hidden = await snap(page); await page.waitForTimeout(250);
        await page.evaluate(() => { delete document.hidden; document.dispatchEvent(new Event('visibilitychange')); });
        check('Arka planda sahne ve tribün durur, geri dönünce otomatik devam etmez', JSON.stringify(hidden) === JSON.stringify(await snap(page))
          && !(await page.evaluate(() => window.__liveStore.introAudio().active)) && await page.getByRole('button', { name: /Tribünü aç/ }).isVisible());
        await page.getByTestId('walkout-play').click();
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await page.waitForFunction(() => document.querySelector('[data-testid="match-walkout"]')?.getAttribute('data-motion') === 'reduced'
          && document.querySelector('[data-testid="match-walkout"]')?.getAttribute('data-phase') === 'Takım sahada dizildi');
        const reduced = await snap(page); await page.waitForTimeout(250);
        check('Sistem azaltılmış hareketi son kareyi sabitler ve otomatik oynatmayı kapatır', JSON.stringify(reduced) === JSON.stringify(await snap(page))
          && await page.getByTestId('walkout-play').isDisabled() && await page.getByTestId('walkout-replay').isDisabled());
        await seek(page, 350); const reducedSeek = await snap(page); await page.waitForTimeout(200);
        check('Azaltılmış harekette sürgü seçilen kareyi sabit gösterir', JSON.stringify(reducedSeek) === JSON.stringify(await snap(page)) && reducedSeek.phase === 'Takım sahaya çıkıyor');
        await page.emulateMedia({ reducedMotion: 'no-preference' });
        await page.waitForFunction(() => document.querySelector('[data-testid="match-walkout"]')?.getAttribute('data-motion') === 'paused');
        check('Azaltılmış hareket kapanınca sahne kendiliğinden başlamaz', await page.getByTestId('walkout-play').isEnabled());
      }
      await page.getByTestId('walkout-back').press('Enter');
      await page.waitForFunction(() => document.activeElement?.getAttribute('data-testid') === 'broadcast-open-walkout');
      check(`${profile.name}: geri dönüş kadroyu açar ve odağı sahne düğmesine verir`, await page.getByTestId('match-broadcast-intro').getAttribute('data-stage') === 'lineup');
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => document.activeElement?.getAttribute('data-testid') === 'open-match-broadcast');
      check(`${profile.name}: Escape hazırlığa döner, sahne ve ses kapanır`, await page.getByTestId('match-walkout').count() === 0 && !(await page.evaluate(() => window.__liveStore.introAudio().active)));
      check(`${profile.name}: yakalanmamış uygulama hatası yok`, errors.length === 0, errors.join(' | '));
    } catch (error) { failed++; console.error(`❌ ${profile.name} akışı kesildi:`, error?.stack ?? error); }
    finally { await context.close(); await browser.close(); }
  }

  // The scene shares the real audio engine with the opening, without changing saved preferences.
  {
    const browser = await launch();
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'tr-TR' });
    const page = await context.newPage();
    try {
      await page.goto(base);
      await page.waitForFunction(() => !!window.__liveStore && !!document.querySelector('[data-testid="matchday-prep"]'));
      const notice = page.getByRole('button', { name: 'Anladım' });
      if (await notice.count()) await notice.first().click();
      await page.evaluate(() => window.__liveStore.setIntroAudio({ master: 1, crowd: 1, fx: 0 }));
      const prefs = await page.evaluate(() => window.__liveStore.introAudio().prefs);
      await page.getByTestId('open-match-broadcast').click();
      await page.waitForFunction(() => window.__liveStore.introAudio().active && window.__liveStore.introAudio().bed);
      await page.getByTestId('broadcast-lineup-open').click();
      await page.getByTestId('broadcast-open-walkout').click();
      check('Tribün ses ayarları sahaya çıkışta korunur; gerçek yerel tribün döngüsü sürer',
        await page.evaluate((expected) => {
          const audio = window.__liveStore.introAudio();
          return audio.active && audio.bed && JSON.stringify(audio.prefs) === JSON.stringify(expected);
        }, prefs));
      await page.getByRole('button', { name: /Tribünü sustur/ }).click();
      await page.waitForFunction(() => !window.__liveStore.introAudio().active && !window.__liveStore.introAudio().bed);
      check('Seremoni ses düğmesi gerçek prosedürel ve kayıtlı tribün kaynaklarını durdurur',
        await page.getByRole('button', { name: /Tribünü aç/ }).isVisible());
      await page.getByRole('button', { name: /Tribünü aç/ }).click();
      await page.waitForFunction(() => window.__liveStore.introAudio().active && window.__liveStore.introAudio().bed);
      await page.getByTestId('walkout-back').press('Enter');
      check('Kadroya dönüşte tribün devam eder ve global ses ayarları değiştirilmez',
        await page.evaluate((expected) => {
          const audio = window.__liveStore.introAudio();
          return audio.active && audio.bed && JSON.stringify(audio.prefs) === JSON.stringify(expected);
        }, prefs));
      await page.getByTestId('broadcast-open-walkout').press('Enter');
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => !window.__liveStore.introAudio().active && !window.__liveStore.introAudio().bed);
      check('Seremoni kapatılınca bütün tribün kaynakları temizlenir',
        await page.getByTestId('match-walkout').count() === 0 && await page.getByRole('timer').count() === 0);
      for (const muted of [{ master: 0, crowd: 1 }, { master: 1, crowd: 0 }]) {
        await page.evaluate((setting) => window.__liveStore.setIntroAudio(setting), muted);
        await page.getByTestId('open-match-broadcast').press('Enter');
        await page.getByTestId('broadcast-lineup-open').press('Enter');
        await page.getByTestId('broadcast-open-walkout').press('Enter');
        check(`Seremonide ${muted.master ? 'tribün' : 'ana'} ses sıfırken ses açılmaz ve neden belirtilir`,
          await page.getByRole('button', { name: 'Ses ayarlardan kapalı' }).isDisabled()
          && await page.evaluate(() => !window.__liveStore.introAudio().active && !window.__liveStore.introAudio().bed));
        await page.keyboard.press('Escape');
      }
    } catch (error) { failed++; console.error('❌ Seremoni ses akışı kesildi:', error?.stack ?? error); }
    finally { await context.close(); await browser.close(); }
  }

  // One uninterrupted real-time run: the scene must remain open at the end.
  {
    const browser = await launch();
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'tr-TR' });
    const page = await context.newPage();
    const errors = []; page.on('pageerror', (error) => errors.push(error.message));
    try {
      await initial(page, { theme: 'light', reduce: false, size: 'normal', hc: false });
      await page.getByTestId('broadcast-open-walkout').click();
      await page.waitForFunction(() => document.querySelector('[data-testid="match-walkout"]')?.getAttribute('data-motion') === 'paused'
        && document.querySelector('[data-testid="match-walkout"]')?.getAttribute('data-phase') === 'Takım sahada dizildi', null, { timeout: 25_000 });
      const final = await snap(page);
      check('Seremoni baştan sona kendi süresinde oynar, 11 oyuncuda kalır ve maçı başlatmaz', final.players.length === 11
        && final.players.every((p) => p.progress === 1) && await page.getByRole('timer').count() === 0);
      await page.getByTestId('walkout-replay').click();
      await page.waitForFunction(() => document.querySelector('[data-testid="match-walkout"]')?.getAttribute('data-motion') === 'playing');
      await page.getByTestId('walkout-start').press('Enter');
      await page.getByRole('timer').waitFor();
      check('Kullanıcı isterse oynayan sahneyi atlayıp gerçek canlı maçı başlatır', await page.getByTestId('match-walkout').count() === 0 && await page.getByRole('timer').isVisible());
      check('Tam oynatma ve başlangıçta uygulama hatası yok', errors.length === 0, errors.join(' | '));
    } catch (error) { failed++; console.error('❌ Tam oynatma akışı kesildi:', error?.stack ?? error); }
    finally { await context.close(); await browser.close(); }
  }
} finally { await server.close(); }
console.log(`\nSAHAYA ÇIKIŞ CHROMIUM: ${passed}/${passed + failed}`);
if (failed) process.exitCode = 1;
