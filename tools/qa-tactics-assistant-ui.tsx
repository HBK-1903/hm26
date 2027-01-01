// HM26 — Tur 147 Taktik ekranı yardımcı öneri UI QA: öneri kartı, kaynak geçişi, slot paneli ve
// "Öneriyi kadroya uygula" akışı gerçek TacticsScreen üzerinde doğrulanır.
// Çalıştırma: node --import tsx --loader ./tools/qa-live-loader.mjs tools/qa-tactics-assistant-ui.tsx
import { JSDOM } from 'jsdom';
const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://localhost/', pretendToBeVisual: true });
(globalThis as any).window = dom.window;
(globalThis as any).document = dom.window.document;
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true, writable: true });
(globalThis as any).HTMLElement = dom.window.HTMLElement;
(globalThis as any).Element = dom.window.Element;
(globalThis as any).SVGElement = dom.window.SVGElement;
(globalThis as any).getComputedStyle = dom.window.getComputedStyle.bind(dom.window);
dom.window.matchMedia = () => ({ matches: false, media: '', onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent() { return false; } });
Object.defineProperty(globalThis, 'matchMedia', { value: dom.window.matchMedia, configurable: true, writable: true });
(globalThis as any).localStorage = dom.window.localStorage;
(globalThis as any).requestAnimationFrame = (cb: FrameRequestCallback) => setTimeout(() => cb(performance.now()), 16) as unknown as number;
(globalThis as any).cancelAnimationFrame = (id: number) => clearTimeout(id);
(globalThis as any).performance = dom.window.performance;
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
(globalThis as any).Image = dom.window.Image;

import React from 'react';
import { act } from 'react-dom/test-utils';
import { createRoot } from 'react-dom/client';
import { GameProvider } from '../src/store/game';
import { TacticsScreen } from '../src/screens/Tactics';

const career: any = {
  slot: 1,
  manager: { name: 'Test Menajer', portrait: 0, background: 'eskiFutbolcu', era: 'gecis', difficulty: 'dengeli', challengePoints: 0 },
  clubId: process.env.HM26_CLUB ?? 'denizli_yesilova', seed: 12345, day: 1, week: 1,
  settings: { goalPace: 'dengeli', randomness: 'normal', marketRefresh: 'dengeli', boardPressure: 'orta', injuryRate: 'normal', textSize: 'normal', highContrast: false, reduceMotion: false, matchSpeed: 'normal', suggestions: true },
  pending: { marketShortlist: [], activeProject: null },
};

const root = createRoot(dom.window.document.getElementById('root')!);
await act(async () => { root.render(React.createElement(GameProvider, { career }, React.createElement(TacticsScreen))); });
await act(async () => { await new Promise((r) => setTimeout(r, 60)); });

const fail: string[] = [];
const ok = (name: string, cond: boolean, detail = '') => { console.log(`${cond ? '✅' : '❌'} ${name}${detail ? ` | ${detail}` : ''}`); if (!cond) fail.push(name); };
const doc = () => dom.window.document;
const wait = async (ms = 40) => { await act(async () => { await new Promise((r) => setTimeout(r, ms)); }); };
const buttonByText = (text: string, exact = true, allowDisabled = false) => (Array.from(doc().querySelectorAll('button')) as HTMLButtonElement[])
  .find((b) => (exact ? b.textContent?.trim() === text : b.textContent?.includes(text)) && (allowDisabled || !b.disabled)) ?? null;
const assistRows = () => Array.from(doc().querySelectorAll('[data-assist-row]')) as HTMLElement[];
const lineupIds = () => Array.from(doc().querySelectorAll('[data-slot-index][data-lineup-id]')).map((el) => (el as HTMLElement).dataset.lineupId);

// 1) Öneri kartı: 11 satır, özet ve gerekçeler.
const card = doc().querySelector('[data-testid="assistant-card"]');
ok('Yardımcı antrenör öneri kartı görünür', !!card);
ok('Öneri kartında 11 oyuncu satırı var', assistRows().length === 11, `satır=${assistRows().length}`);
const summaryText = doc().querySelector('[data-testid="assistant-summary"]')?.textContent ?? '';
ok('Öneri özeti farkı ya da aynılığı açıkça söyler', /otomatik 11|yuvada farklı/.test(summaryText), summaryText.slice(0, 80));
ok('Her öneri satırında en az bir gerekçe var', assistRows().every((r) => (r.querySelector('span.block.text-secondary')?.textContent ?? '').trim().length > 0));
const compactRows = assistRows().filter((r) => r.dataset.changed === '1');
ok('Farklı yuvalar işaretlenir ve mevcut oyuncu adı gösterilir', compactRows.every((r) => r.textContent?.includes('Şu an:')));

// 2) Kaynak geçişi: öneri görünümünde saha salt okunur 11 yuva gösterir, etkileşimli yuvalar kalkar.
const assistTab = buttonByText('Yardımcı öneri');
ok('"Yardımcı öneri" kaynak düğmesi var', !!assistTab);
await act(async () => { assistTab?.click(); });
await wait();
ok('Öneri görünümünde saha kaynağı işaretli', doc().querySelector('[data-pitch-source="assistant"]') !== null);
ok('Öneri görünümünde 11 öneri yuvası çizilir', doc().querySelectorAll('[data-assist-slot-index]').length === 11, `adet=${doc().querySelectorAll('[data-assist-slot-index]').length}`);
ok('Öneri görünümünde düzenlenebilir yuva yok', doc().querySelectorAll('[data-slot-index]').length === 0);
const changedPitch = doc().querySelectorAll('[data-assist-slot-index][data-changed="1"]').length;
ok('Öneri sahasındaki farklı yuva sayısı kartla aynı', changedPitch === compactRows.length, `saha=${changedPitch} kart=${compactRows.length}`);
await act(async () => { buttonByText('Mevcut 11')?.click(); });
await wait();
ok('Mevcut 11 görünümüne dönünce yuvalar yeniden düzenlenebilir', doc().querySelectorAll('[data-slot-index]').length === 11);

// 3) Slot paneli: yuvaya dokunulunca mevcut oyuncu, öneri ve gerekçeler açılır.
const slotBtn = doc().querySelector('[data-slot-index="0"]') as HTMLElement | null;
await act(async () => { slotBtn?.click(); });
await wait();
ok('Yuvaya dokunulunca oyuncu paneli açılır', !!doc().querySelector('[data-testid="slot-detail"]'));

// 4) Öneriyi kadroya uygula: 11 sıra, öneriyle birebir eşleşir.
await act(async () => { doc().querySelector('[data-testid="assistant-card"]') && buttonByText('Mevcut 11')?.click(); });
await wait();
const expectedOrder = assistRows().map((r) => r.dataset.assistRow);
const apply = buttonByText('Öneriyi kadroya uygula');
if (apply) {
  await act(async () => { apply.click(); });
  await wait(80);
  const after = lineupIds();
  ok('Öneriyi kadroya uygula: 11 oyuncu öneriyle aynı yuvalara yazılır', after.length === 11 && after.every((id, i) => id === expectedOrder[i]), `yerleşen=${after.length}`);
  ok('Uygulama sonrası manuel dizilim işareti görünür', Array.from(doc().querySelectorAll('span')).some((sp) => sp.textContent?.trim() === 'Manuel dizilim'));
  ok('Uygulanan öneri kartta "kadroda" olarak işaretlenir', !!buttonByText('Öneri kadroda', true, true));
  const autoBtn = buttonByText('Otomatik 11');
  ok('Manuel dizilim varken "Otomatik 11" sıfırlama düğmesi görünür', !!autoBtn);
  await act(async () => { autoBtn?.click(); });
  await wait(60);
  ok('"Otomatik 11" sonrası manuel dizilim işareti kalkar', !Array.from(doc().querySelectorAll('span')).some((sp) => sp.textContent?.trim() === 'Manuel dizilim'));
} else {
  ok('Öneri zaten kadroda görünür', !!buttonByText('Öneri kadroda', true, true));
}

// Yedek seçiliyken ilk 11 önerisi: panel çıkar, bir adaya dokunmak yedeği o yuvaya alır.
{
  await act(async () => { buttonByText('Mevcut 11')?.click(); });
  await wait();
  const benchBtn = doc().querySelector('button[aria-label*="sahaya almak için seç"]:not([disabled])') as HTMLButtonElement | null;
  const benchId = benchBtn?.getAttribute('data-roster-id') ?? '';
  await act(async () => { benchBtn?.click(); });
  await wait();
  const panel = doc().querySelector('[data-testid="bench-starter-offers"]');
  const offers = Array.from(doc().querySelectorAll('[data-starter-offer]')) as HTMLElement[];
  ok('Yedek seçilince ilk 11 öneri paneli görünür', !!panel && offers.length >= 1, `aday=${offers.length}`);
  ok('Öneri paneli en fazla 3 aday gösterir', offers.length <= 3, `aday=${offers.length}`);
  if (offers.length) {
    const idx = offers[0].getAttribute('data-starter-offer');
    const label = offers[0].getAttribute('aria-label') ?? '';
    ok('Öneri satırı çıkan ve giren oyuncuyu adıyla söyler', label.includes('çıksın') && label.includes('girsin'), label.slice(0, 80));
    await act(async () => { offers[0].click(); });
    await wait(60);
    const placed = doc().querySelector(`[data-slot-index="${idx}"]`)?.getAttribute('data-lineup-id');
    ok('Öneriye dokunulunca yedek önerilen yuvaya girer', !!benchId && placed === benchId, `yuva=${idx} beklenen=${benchId} gerçek=${placed}`);
  }
}

console.log(`\nTAKTIK-ASISTAN-UI: ${fail.length === 0 ? 'PASS' : `FAIL (${fail.length})`}`);
process.exit(fail.length ? 1 : 0);
