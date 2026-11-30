// Focused real-browser checks using the real shell, IndexedDB and match session.
// Sessions are deterministically seeded at relevant boundaries rather than
// waiting for complete matches at presentation speed.
import { chromium } from 'playwright';
import { createServer as createViteServer } from 'vite';

let server, browser, passed = 0, failed = 0;
const errors = [];
const check = (name, ok, detail = '') => {
  ok ? passed++ : failed++;
  console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ` | ${detail}` : ''}`);
};
const equalPoints = (actual, expected) => actual.length === expected.length && actual.every((point, index) => point.x === expected[index].x && point.y === expected[index].y);
try {
  server = await createViteServer({ server: { host: '0.0.0.0', port: 0, allowedHosts: true }, logLevel: 'silent' });
  await server.listen();
  const port = server.httpServer.address().port;
  browser = await chromium.launch({ ...(process.env.HM26_CHROMIUM ? { executablePath: process.env.HM26_CHROMIUM } : {}), args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const open = async () => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce', locale: 'tr' });
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('dialog', (dialog) => dialog.accept());
    await page.goto(`http://127.0.0.1:${port}/tools/live-resume-fixture.html`, { waitUntil: 'domcontentloaded', timeout: 20000 });
    await page.waitForFunction(() => !!window.__liveStore);
    const notice = page.getByRole('button', { name: 'Anladım' });
    if (await notice.count()) await notice.first().click();
    return { page, context };
  };
  const resume = async (page) => {
    await page.getByRole('button', { name: 'Maça Devam Et', exact: true }).click();
    await page.getByTestId('matchday-live').waitFor();
    await page.waitForFunction(() => document.querySelector('[data-testid="live-checkpoint-status"]')?.textContent?.includes('kaydedildi'));
  };
  const reloadResume = async (page) => {
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!window.__liveStore);
    await resume(page);
  };
  const readCp = (page) => page.evaluate(() => window.__liveStore.snapshot().liveMatchCheckpoint);
  const acknowledged = async (page) => {
    await page.waitForFunction(async () => {
      const before = window.__liveStore.snapshot().liveMatchCheckpoint;
      const saved = await window.__liveStore.read();
      const after = window.__liveStore.snapshot().liveMatchCheckpoint;
      return before && after && before.view.activeTab === 'pitch' && before.checksum === after.checksum && saved?.blob?.liveMatchCheckpoint?.checksum === after.checksum
        && document.querySelector('[data-testid="live-checkpoint-status"]')?.textContent?.includes('kaydedildi');
    }, null, { timeout: 20000 });
  };

  for (const stage of ['off-target', 'woodwork']) {
    const { page, context } = await open();
    const seeded = await page.evaluate((stage) => window.__liveStore.seedPhase1(stage), stage);
    await resume(page);
    const current = page.getByLabel('Son maç gelişmesi');
    const pitch = page.getByTestId('live-phaser');
    await pitch.waitFor();
    const cp = await readCp(page);
    const type = stage === 'off-target' ? 'shot' : 'woodwork';
    check(`${stage}: gerçek çelişkili kaydın anlatımı ve saha sinyali düzeltilir`, (await current.innerText()).includes(seeded.display.text) && await pitch.getAttribute('data-event-action') === type && seeded.raw.text !== seeded.display.text, `seed ${seeded.seed}, ${seeded.raw.minute}′`);
    check(`${stage}: canlı kayıtta ham olay ve motor hash değeri korunur`, cp.stateHash === seeded.stateHash && cp.view.events.at(-1).text === seeded.raw.text && cp.view.events.at(-1).anim.eventType === seeded.raw.anim.eventType);
    check(`${stage}: skor motorun teyitli skorudur`, await page.getByLabel(`Skor ${seeded.score[0]} - ${seeded.score[1]}`).isVisible());
    await page.getByRole('button', { name: 'Maç günlüğünü aç' }).click();
    check(`${stage}: maç günlüğü de düzeltilmiş anlatımı gösterir`, (await page.getByRole('log', { name: 'Maç olay akışı' }).innerText()).includes(seeded.display.text));
    await page.getByRole('dialog', { name: 'Spiker ve Maç Günlüğü' }).getByRole('button', { name: 'Kapat' }).click();
    await reloadResume(page);
    const reopened = await readCp(page);
    check(`${stage}: sayfa yenilenince aynı hash ve dürüst anlatımla açılır`, reopened.stateHash === seeded.stateHash && reopened.view.events.at(-1).text === seeded.raw.text && (await page.getByLabel('Son maç gelişmesi').innerText()).includes(seeded.display.text));
    await context.close();
  }

  {
    const { page, context } = await open();
    const seeded = await page.evaluate(() => window.__liveStore.seedPhase1('batch'));
    await resume(page);
    const last = seeded.batch.at(-1);
    check('Gerçek çok olaylı adımda canlı skor ve son gelişme motorla eşleşir', await page.getByLabel(`Skor ${seeded.score[0]} - ${seeded.score[1]}`).isVisible() && (await page.getByLabel('Son maç gelişmesi').innerText()).includes(last.text), `seed ${seeded.seed}, ${seeded.minute}′`);
    await page.getByRole('button', { name: 'Maç günlüğünü aç' }).click();
    const feed = await page.getByRole('log', { name: 'Maç olay akışı' }).innerText();
    let at = 0;
    const inOrder = seeded.batch.every((event) => {
      const index = feed.indexOf(event.text, at);
      if (index < 0) return false;
      at = index + event.text.length;
      return true;
    });
    check('Aynı adımdaki önemli olay ve ardından gelen satırlar canlı günlükte sırayla korunur', inOrder && seeded.batch.length > 1 && seeded.batch.slice(0, -1).some((event) => ['goal', 'var', 'save', 'card'].includes(event.kind)), seeded.batch.map((event) => event.kind).join(' → '));
    check('Çok olaylı adımın işlenmesi motor hash değerini değiştirmez', (await readCp(page)).stateHash === seeded.stateHash);
    await context.close();
  }

  {
    const { page, context } = await open();
    const seeded = await page.evaluate(() => window.__liveStore.seedPhase1('finished'));
    const reportsBefore = (await page.evaluate(() => window.__liveStore.snapshot())).matchReports.length;
    await resume(page);
    const cp = await readCp(page);
    await page.waitForTimeout(350);
    check('Son düdükte ekran, skor ve işlenmemiş sonuç oyuncuyu bekler', cp.view.phase === 'live' && await page.getByRole('button', { name: /Maç Sonu Röportajına Geç/ }).isVisible() && await page.getByLabel(`Skor ${seeded.score[0]} - ${seeded.score[1]}`).isVisible() && (await page.evaluate(() => window.__liveStore.snapshot())).matchReports.length === reportsBefore && JSON.stringify(seeded.score) === JSON.stringify(seeded.quickScore));
    await page.getByRole('tab', { name: 'Analiz ve Şut Haritası' }).click();
    const map = page.locator('svg[aria-label^="Canlı şut haritası"]');
    await map.waitFor();
    const livePoints = await map.locator('g circle').evaluateAll((nodes) => nodes.map((node) => ({ x: Number(node.getAttribute('cx')), y: Number(node.getAttribute('cy')) })));
    check('Canlı şut haritası hızlı maç noktalarıyla iki eksende aynıdır', seeded.quickShots.length > 0 && equalPoints(livePoints, seeded.quickShots), `${livePoints.length} şut`);
    await page.getByRole('dialog', { name: 'Analiz ve Şut Haritası' }).getByRole('button', { name: 'Kapat' }).click();
    await page.getByRole('dialog', { name: 'Analiz ve Şut Haritası' }).waitFor({ state: 'detached' });
    await acknowledged(page); // wait for the closed desk, not the previous save acknowledgement
    await reloadResume(page);
    check('Sayfa yenilemesinde son düdük otomatik geçiş olmadan korunur', await page.getByRole('button', { name: /Maç Sonu Röportajına Geç/ }).isVisible() && (await readCp(page)).stateHash === seeded.stateHash);
    check('Kapatılan analiz masası gerçek kayıtta kapalı kalır', (await readCp(page)).view.activeTab === 'pitch'
      && await page.getByRole('dialog', { name: 'Analiz ve Şut Haritası' }).count() === 0);
    await page.getByRole('button', { name: /Maç Sonu Röportajına Geç/ }).click();
    await page.getByTestId('post-match-interview').waitFor();
    check('Röportaj yalnız oyuncunun açık seçimiyle açılır', (await readCp(page)).view.phase === 'interview' || await page.getByTestId('post-match-interview').isVisible());
    await page.getByTestId('interview-option-0').click();
    await page.getByTestId('interview-continue').click();
    await page.getByTestId('matchday-report').waitFor();
    check('Analiz açıldığında maç sonucu hâlâ oyuncunun onayını bekler', await page.getByRole('button', { name: 'Sonucu Kaydet — Ana Merkez' }).isVisible() && (await page.evaluate(() => window.__liveStore.snapshot())).matchReports.length === reportsBefore);
    const tabs = page.getByRole('group', { name: 'Maç raporu sekmeleri' });
    await tabs.getByRole('button', { name: 'Analiz', exact: true }).click();
    const reportMap = page.getByText('Vuruş Haritası', { exact: true }).locator('..').locator('svg');
    const reportPoints = await reportMap.locator(':scope > circle').evaluateAll((nodes) => nodes.slice(1).map((node) => ({ x: Number(node.getAttribute('cx')), y: Number(node.getAttribute('cy')) })));
    check('Maç sonu ve hızlı maç haritası aynı koordinatları kullanır', equalPoints(reportPoints, seeded.quickShots), `${reportPoints.length} şut`);
    await tabs.getByRole('button', { name: 'Olaylar', exact: true }).click();
    const reportTexts = await page.getByTestId('match-report-event').evaluateAll((rows) => rows.map((row) => row.querySelectorAll('span')[1]?.textContent));
    check('Canlı maç raporu ile aynı maçın hızlı sonucu olay sırası ve anlatımda eşleşir', JSON.stringify(reportTexts) === JSON.stringify(seeded.quickEvents.map((event) => event.text)), `${reportTexts.length} olay`);
    check('Maç sonu, röportaj ve rapor boyunca motor hash değeri değişmez', (await readCp(page)).stateHash === seeded.stateHash);
    await context.close();
  }
  check('Tarayıcı akışlarında yakalanmamış uygulama hatası yok', errors.length === 0, errors.join(' | '));
} catch (error) {
  failed++;
  console.error('❌ Kısa canlı maç kontrolü:', error);
} finally {
  await browser?.close();
  await server?.close();
}
console.log(`\nAŞAMA 1 CANLI TARAYICI: ${passed}/${passed + failed}`);
if (failed) process.exitCode = 1;
