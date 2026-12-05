// Production Chromium: new market, old shortlist/academy, negotiation, save and offline reload.
// Each context has isolated synthetic IndexedDB data; no user save is accessed.
import { chromium } from 'playwright';
import { readFileSync, mkdirSync } from 'node:fs';

const base = process.env.HM26_BASE_URL || 'http://127.0.0.1:4173';
const executablePath = process.env.HM26_CHROMIUM;
const fixture = JSON.parse(readFileSync(new URL('./fixtures/wage-balance-before.json', import.meta.url), 'utf8'));
// Tek süreçli Chromium, ilk bağlam kapanınca tarayıcıyı da sonlandırabilir; her görünüm kendi tarayıcısını açar.
const launchBrowser = () => chromium.launch(executablePath
  ? { executablePath, headless: true, args: ['--no-sandbox', '--single-process', '--no-zygote', '--disable-dev-shm-usage'] }
  : { headless: true });
let passed = 0, failed = 0;
const check = (name, condition, detail = '') => { condition ? passed++ : failed++; console.log(`${condition ? '✅' : '❌'} ${name}${detail ? ` | ${detail}` : ''}`); };
const readSave = (page) => page.evaluate(async () => {
  const db = await new Promise((resolve, reject) => { const r = indexedDB.open('manager26', 1); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
  const entry = await new Promise((resolve, reject) => { const r = db.transaction('saves').objectStore('saves').get(1); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
  db.close(); return entry?.blob ?? null;
});
const waitSave = async (page, predicate) => {
  const deadline = Date.now() + 12000;
  while (Date.now() < deadline) { const blob = await readSave(page); if (blob && predicate(blob)) return blob; await page.waitForTimeout(100); }
  throw new Error('Beklenen IndexedDB kaydı zamanında oluşmadı');
};
// The old page can still have an in-flight pagehide save. Mutate this isolated
// fixture and advance its existing save revision in the same transaction so a
// stale writer cannot overwrite it; do not rely on a fixed sleep.
const patchSyntheticSave = (page, input) => page.evaluate(async (input) => {
  const db = await new Promise((resolve, reject) => { const r = indexedDB.open('manager26', 1); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('saves', 'readwrite'), store = tx.objectStore('saves'), request = store.get(1);
      let result;
      request.onsuccess = () => {
        try {
          const entry = request.result, b = entry?.blob;
          if (!b || !Number.isFinite(entry.meta?.updatedAt)) throw new Error('Sentetik kariyer kaydı veya sürümü bulunamadı');
          if (input.kind === 'legacy') {
            const { old, current, academy } = input;
            const club = b.career.clubId, own = `${club}_GK_0`;
            const unsigned = { ...old, id: 'fa_99999_2', clubId: 'free', contractYears: 0 };
            const signed = { ...current, id: 'fa_99999_3', clubId: club, contractYears: 3, wage: 321 };
            const bosman = { ...current, id: 'wage-test-bosman', name: 'Maaş Test Bosman', clubId: 'FA', contractYears: 0, wage: 222 };
            const registeredAcademy = { ...academy[3], clubId: 'manisa_spil', wage: 145 };
            b.playerPatch[own] = { ...(b.playerPatch[own] ?? {}), wage: 777 };
            b.extraPlayers.push(signed, bosman, registeredAcademy);
            b.playerClub[signed.id] = club; b.playerClub[bosman.id] = 'FA'; b.playerClub[registeredAcademy.id] = registeredAcademy.clubId;
            b.extraSquads[club] = [...(b.extraSquads[club] ?? []), academy[1]];
            b.budget.wbExtra = (b.budget.wbExtra ?? 0) + 1.5;
            b.career.day = 10; b.day = 10; entry.meta.day = 10;
            b.career.academyIntake = { day: 8, expiresDay: 18, seasonNo: 1, academyLevel: 3, candidates: academy,
              signed: [academy[1].id], passed: [academy[2].id], signingFees: { [academy[1].id]: 0.2 } };
            b.career.pending.marketShortlist = [unsigned.id, signed.id, bosman.id];
            b.career.pending.marketShortlistPlayers = [unsigned, { ...current, id: signed.id, clubId: 'free' }, bosman];
            result = { club, own, unsigned: unsigned.id, signed: signed.id, bosman: bosman.id, oldWage: unsigned.wage, oldGen: unsigned.ratings.gen,
              academy: academy.map(({ id, wage, ratings }) => ({ id, wage, gen: ratings.gen })) };
          } else if (input.kind === 'budget') {
            b.budget.wbExtra = Math.round(((b.budget.wbExtra ?? 0) + input.deltaB / 1000) * 1000) / 1000;
          } else throw new Error('Bilinmeyen sentetik fixture değişikliği');
          entry.meta.updatedAt = Math.max(Date.now(), entry.meta.updatedAt + 1);
          store.put(entry);
        } catch (error) { reject(error); tx.abort(); }
      };
      tx.oncomplete = () => resolve(result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new Error('Sentetik kayıt işlemi iptal edildi'));
    });
  } finally { db.close(); }
}, input);
const screenshot = async (page, name) => {
  if (!process.env.HM26_SCREENSHOTS) return;
  mkdirSync(process.env.HM26_SCREENSHOTS, { recursive: true });
  await page.screenshot({ path: `${process.env.HM26_SCREENSHOTS}/${name}.png` });
};
const nav = (page, label) => page.locator('nav[aria-label="Ana gezinme"] button', { hasText: label });
const openAcademy = async (page) => {
  await nav(page, 'Daha').click();
  await page.getByRole('dialog', { name: 'Kulüp ve kariyer' }).getByRole('button', { name: 'Kulüp', exact: true }).click();
  await page.getByRole('button', { name: 'Akademi', exact: true }).click();
};

for (const [width, theme] of [[320, 'light'], [390, 'dark']]) {
  const browser = await launchBrowser();
  const context = await browser.newContext({ viewport: { width, height: 844 }, locale: 'tr', reducedMotion: 'reduce' });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addInitScript((pref) => {
    localStorage.setItem('manager26-theme', pref);
    localStorage.setItem('m26_audio', JSON.stringify({ master: 0, fx: 0, crowd: 0, music: 0 }));
  }, theme);
  try {
    await page.goto(base, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: /Başla|Kayıt Yuvaları/ }).first().click();
    await page.getByText('Yeni Kariyer — Yuva 1').first().click();
    await page.locator('input').first().fill('Maaş Testi');
    await page.getByText('Eski Futbolcu').first().click();
    for (let i = 0; i < 6 && !(await page.getByText('Denizli Yeşilova').count()); i++) await page.getByRole('button', { name: 'Devam', exact: true }).first().click();
    await page.getByText('Denizli Yeşilova').first().click();
    await page.getByRole('button', { name: /Kulüp Brifingine Git/ }).click();
    await page.getByRole('button', { name: /Kariyeri Başlat/ }).click();
    await page.getByRole('button', { name: 'Anladım' }).first().click({ timeout: 2500 }).catch(() => {});
    await waitSave(page, () => true);
    await nav(page, 'Piyasa').click();
    await page.getByRole('button', { name: 'Oyuncu Ara', exact: true }).click();
    await page.locator('button[data-filter="free"]').click();
    const generatedRow = page.getByTestId('market-player').filter({ hasText: 'Yerli oyuncu' }).filter({ hasText: 'Ücret referansı' }).first();
    const generatedText = await generatedRow.innerText();
    const gen = Number((generatedText.match(/(\d+)\s*GEN/) || [])[1]);
    const reference = Number(((await generatedRow.getByTestId('market-reference-wage').innerText()).match(/₺(\d+) bin\/ay/) || [])[1]);
    check(`${width}px ${theme}: yeni Geçit serbestinin maaş referansı kadro ölçeğinde ve kartta açık`, gen >= 45 && reference === Math.round(gen * 0.5), `GEN=${gen}, referans=${reference}`);
    check(`${width}px ${theme}: tercih edilen tema etkin`, await page.evaluate((expected) => document.documentElement.dataset.theme === expected, theme));

    // Leave the game; patch only its isolated synthetic slot transactionally.
    await page.goto(base, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: /Devam Et/ }).first().waitFor();
    const ids = await patchSyntheticSave(page, { kind: 'legacy', old: fixture.legacyFreePreviousCycle,
      current: fixture.legacyFreeCurrentCycle, academy: fixture.legacyAcademyCandidates });
    await page.reload({ waitUntil: 'networkidle' });
    await page.getByRole('button', { name: /Devam Et/ }).first().click();
    await page.getByRole('button', { name: 'Anladım' }).first().click({ timeout: 2000 }).catch(() => {});
    await openAcademy(page);
    const academyRow = (id) => page.locator(`[data-testid="academy-candidate"][data-player-id="${id}"]`);
    const academyWage = Math.round(ids.academy[0].gen * 0.5 * 0.8);
    const pendingAcademy = academyRow(ids.academy[0].id);
    const beforeAcademy = await readSave(page);
    check(`${width}px: eski akademide yalnız karar bekleyen adayın yeni ücreti gösterilir`,
      (await pendingAcademy.innerText()).includes(`Maaş ₺${academyWage} bin/ay`)
      && (await academyRow(ids.academy[1].id).innerText()).includes(`Maaş ₺${ids.academy[1].wage} bin/ay`)
      && (await academyRow(ids.academy[2].id).innerText()).includes(`Maaş ₺${ids.academy[2].wage} bin/ay`)
      && beforeAcademy.career.academyIntake.candidates.find((p) => p.id === ids.academy[0].id)?.wage === ids.academy[0].wage);
    check(`${width}px: başka kulüpte kayıtlı akademi adayı yeniden imzalanamaz`,
      (await academyRow(ids.academy[3].id).innerText()).includes('Maaş ₺145 bin/ay')
      && await academyRow(ids.academy[3].id).getByRole('button', { name: /^İmzala/ }).isDisabled());
    const academyBox = await pendingAcademy.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { width: innerWidth, scroll: document.documentElement.scrollWidth, left: r.left, right: r.right, inner: el.scrollWidth, client: el.clientWidth };
    });
    check(`${width}px: akademi aday kartı yatay taşmaz`, academyBox.scroll <= width && academyBox.left >= 0
      && academyBox.right <= width && academyBox.inner <= academyBox.client, JSON.stringify(academyBox));
    await pendingAcademy.scrollIntoViewIfNeeded();
    await screenshot(page, `academy-${width}-${theme}`);
    await pendingAcademy.getByRole('button', { name: /^İmzala/ }).click();
    const academySave = await waitSave(page, (blob) => blob.career.academyIntake?.signed?.includes(ids.academy[0].id)
      && blob.extraSquads?.[ids.club]?.find((p) => p.id === ids.academy[0].id)?.wage === academyWage);
    check(`${width}px: akademi imzası eski sözleşmeleri koruyarak gerçek IndexedDB’ye yazılır`,
      academySave.extraSquads[ids.club].find((p) => p.id === ids.academy[1].id)?.wage === ids.academy[1].wage
      && academySave.extraPlayers.find((p) => p.id === ids.academy[3].id)?.wage === 145
      && academySave.career.academyIntake.passed.includes(ids.academy[2].id)
      && academySave.inbox.some((item) => item.id === `aks-${ids.academy[0].id}` && item.body.includes(`maaş ₺${academyWage} bin/ay`)));
    await nav(page, 'Piyasa').click();
    await page.getByRole('button', { name: /Kısa Liste/ }).click();
    const row = (id) => page.locator(`[data-testid="market-player"][data-player-id="${id}"]`);
    const expectedBase = Math.round(ids.oldGen * 0.5);
    check(`${width}px: eski kısa listede yalnız imzasız adayın yeni referansı gösterilir`,
      (await row(ids.unsigned).getByTestId('market-reference-wage').innerText()).includes(`₺${expectedBase} bin/ay`)
      && (await row(ids.signed).getByTestId('market-reference-wage').innerText()).includes('₺321 bin/ay')
      && (await row(ids.bosman).getByTestId('market-reference-wage').innerText()).includes('₺222 bin/ay'));
    await row(ids.unsigned).getByRole('button', { name: /karşılaştır$/ }).click();
    check(`${width}px: karşılaştırma aynı teklif referansını ve birimi gösterir`, (await page.getByTestId('comparison-table').innerText()).includes(`₺${expectedBase} bin/ay`));
    await page.getByRole('dialog', { name: 'Oyuncu Karşılaştırma Masası' }).getByRole('button', { name: /kapat/i }).click();
    await row(ids.unsigned).getByRole('button', { name: 'Teklif', exact: true }).click();
    await page.getByTestId('transfer-send-seller').click();
    await page.getByRole('button', { name: '5 yıl', exact: true }).click();
    await page.getByRole('button', { name: 'Rotasyon', exact: true }).click();
    const slider = page.getByRole('slider', { name: 'Aylık maaş teklifi' });
    const expected = Number(await slider.inputValue());
    const min = Number(await slider.getAttribute('min'));
    const panel = page.getByTestId('transfer-wage-panel');
    const panelText = await panel.innerText();
    check(`${width}px: 5 yıl/rotasyon beklentisi referansın altında ve gerçek maaş alanıyla açık`, min < expected && expected < expectedBase
      && panelText.includes(`Ücret referansı: ₺${expectedBase} bin/ay`) && panelText.includes(`Güncel beklenti: ₺${expected} bin/ay`)
      && panelText.includes('Kullanılabilir maaş alanı:') && !panelText.includes('takasla')
      && await page.getByRole('button', { name: '5 yıl', exact: true }).getAttribute('aria-pressed') === 'true'
      && await page.getByRole('button', { name: 'Rotasyon', exact: true }).getAttribute('aria-pressed') === 'true');
    await slider.focus(); await slider.press('ArrowLeft');
    const lower = Number(await slider.inputValue());
    check(`${width}px: kaydırıcı klavye ve erişilebilir tutarla çalışır`, lower === expected - 1 && (await slider.getAttribute('aria-valuetext')).includes(`${lower} bin`));
    await page.getByTestId('transfer-match-wage').click();
    check(`${width}px: beklentiye eşitle tam tutarı geri getirir`, Number(await slider.inputValue()) === expected);
    const layout = await page.evaluate(() => {
      const panel = document.querySelector('[data-testid="transfer-wage-panel"]');
      const slider = panel?.querySelector('input');
      const button = panel?.querySelector('button');
      const p = panel?.getBoundingClientRect(), s = slider?.getBoundingClientRect(), b = button?.getBoundingClientRect();
      return { width: innerWidth, scroll: document.documentElement.scrollWidth, panelScroll: panel?.scrollWidth, panelClient: panel?.clientWidth,
        panelLeft: p?.left, panelRight: p?.right, sliderLeft: s?.left, sliderRight: s?.right, buttonHeight: b?.height };
    });
    check(`${width}px ${theme}: maaş paneli, kaydırıcı ve düğme taşmadan görünür`, layout.scroll <= width + 1 && layout.panelScroll <= layout.panelClient + 1
      && layout.panelLeft >= 0 && layout.panelRight <= width && layout.sliderLeft >= 0 && layout.sliderRight <= width && layout.buttonHeight >= 40, JSON.stringify(layout));
    await screenshot(page, `wage-panel-${width}-${theme}`);

    // Constrain this isolated fixture to exactly the affordable negotiated
    // wage. This makes the budget test independent of the generated payroll.
    const room = Number((panelText.match(/Kullanılabilir maaş alanı:\s*₺(\d+) bin\/ay/) || [])[1]);
    if (!Number.isSafeInteger(room) || room <= expected) throw new Error(`Sınır fixture'ı için maaş alanı uygun değil: ${room}, beklenti ${expected}`);
    await page.goto(base, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: /Devam Et/ }).first().waitFor();
    await patchSyntheticSave(page, { kind: 'budget', deltaB: expected - room });
    await page.reload({ waitUntil: 'networkidle' });
    await page.getByRole('button', { name: /Devam Et/ }).first().click();
    await page.getByRole('button', { name: 'Anladım' }).first().click({ timeout: 2000 }).catch(() => {});
    await nav(page, 'Piyasa').click(); await page.getByRole('button', { name: /Kısa Liste/ }).click();
    await row(ids.unsigned).getByRole('button', { name: 'Teklif', exact: true }).click();
    await page.getByTestId('transfer-send-seller').click();
    await page.getByTestId('transfer-reply-player-calm').click();
    const constrainedText = await panel.innerText();
    check(`${width}px: talep bütçeyi aşınca açıklanır ve teklif engellenir`,
      constrainedText.includes(`Kullanılabilir maaş alanı: ₺${expected} bin/ay`)
      && constrainedText.includes('Güncel beklenti maaş alanını') && !constrainedText.includes('takasla')
      && await page.getByTestId('transfer-send-player').isDisabled());
    await page.getByRole('button', { name: '5 yıl', exact: true }).click();
    await page.getByRole('button', { name: 'Rotasyon', exact: true }).click();
    await page.getByTestId('transfer-reply-player-calm').click();
    check(`${width}px: rol ve süreyle maaş tavanına tam sığan teklif açılır`,
      Number(await slider.inputValue()) === expected && await page.getByTestId('transfer-send-player').isEnabled());
    await slider.focus(); await slider.press('ArrowRight');
    await page.getByTestId('transfer-reply-player-calm').click();
    check(`${width}px: tavanın 1 bin üzerinde teklif yine engellenir`, Number(await slider.inputValue()) === expected + 1
      && await page.getByTestId('transfer-send-player').isDisabled()
      && await page.getByRole('alert').filter({ hasText: 'Maaş bütçesi aşılıyor' }).isVisible());
    await slider.focus(); await slider.press('ArrowLeft');
    await page.getByTestId('transfer-reply-player-calm').click();
    check(`${width}px: tavan sınırına dönülünce teklif tekrar açılır`, Number(await slider.inputValue()) === expected
      && await page.getByTestId('transfer-send-player').isEnabled());
    await page.getByTestId('transfer-send-player').click();
    check(`${width}px: referans altındaki teklif kabul edilir ve imzadan önce gözden geçirilir`, await page.getByTestId('transfer-review').isVisible());
    await page.getByTestId('transfer-review').click();
    await page.getByTestId('transfer-sign').click();
    await page.getByTestId('transfer-signing').waitFor();
    const saved = await waitSave(page, (blob) => blob.playerClub?.[ids.unsigned] === ids.club && blob.playerPatch?.[ids.unsigned]?.wage === expected);
    check(`${width}px: yeni sözleşme IndexedDB’ye seçilen ücretle kaydedilir; eski sözleşmeler korunur`,
      saved.version === 5 && saved.playerPatch?.[ids.own]?.wage === 777
      && saved.extraPlayers?.find((p) => p.id === ids.signed)?.wage === 321
      && saved.extraPlayers?.find((p) => p.id === ids.bosman)?.wage === 222);
    await page.getByTestId('transfer-open-reveal').click();
    await page.getByRole('button', { name: 'Piyasada Kal' }).click();
    await page.reload({ waitUntil: 'networkidle' });
    await page.getByRole('button', { name: /Devam Et/ }).first().click();
    await page.getByRole('button', { name: 'Anladım' }).first().click({ timeout: 2000 }).catch(() => {});
    await nav(page, 'Piyasa').click(); await page.getByRole('button', { name: /Kısa Liste/ }).click();
    check(`${width}px: yeniden açılınca kısa listedeki kayıtlı oyuncunun gerçek yeni maaşı görünür`,
      (await row(ids.unsigned).getByTestId('market-reference-wage').innerText()).includes(`Mevcut maaş: ₺${expected} bin/ay`)
      && await row(ids.unsigned).getByRole('button', { name: 'Kadromuzda' }).isDisabled());
    const worker = await page.evaluate(async () => { const reg = await navigator.serviceWorker.ready; return !!reg.active && !!navigator.serviceWorker.controller; });
    await context.setOffline(true);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: /Devam Et/ }).first().click();
    await page.getByRole('button', { name: 'Anladım' }).first().click({ timeout: 2000 }).catch(() => {});
    await nav(page, 'Piyasa').click(); await page.getByRole('button', { name: /Kısa Liste/ }).click();
    check(`${width}px: üretim uygulaması çevrimdışı yeniden açıldığında yeni ve eski maaşları korur`, worker
      && (await row(ids.unsigned).getByTestId('market-reference-wage').innerText()).includes(`₺${expected} bin/ay`)
      && (await row(ids.signed).getByTestId('market-reference-wage').innerText()).includes('₺321 bin/ay'));
    await openAcademy(page);
    check(`${width}px: akademi imzası ve önceki sözleşme çevrimdışı açılışta da korunur`,
      (await academyRow(ids.academy[0].id).innerText()).includes(`Maaş ₺${academyWage} bin/ay`)
      && (await academyRow(ids.academy[0].id).innerText()).includes('Kadroya katıldı')
      && (await academyRow(ids.academy[1].id).innerText()).includes(`Maaş ₺${ids.academy[1].wage} bin/ay`));
    check(`${width}px: yakalanmamış uygulama hatası yok`, errors.length === 0, errors.join(' | '));
  } catch (error) {
    failed++; console.error(`❌ ${width}px ${theme} tarayıcı akışı:`, error);
    await screenshot(page, `wage-failure-${width}-${theme}`).catch(() => {});
  } finally { await context.close(); await browser.close(); }
}
console.log(`\nWAGE-BALANCE-BROWSER: ${passed}/${passed + failed}`);
if (failed) process.exitCode = 1;
