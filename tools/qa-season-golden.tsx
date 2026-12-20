// HM26 — Sezon simülasyonu altın (golden) regresyon testi (P1.4 · game.tsx bölünmesi koruması).
// Gerçek GameProvider'ı jsdom içinde sürer: her gün advanceDay çağrılır; gün bloke olursa kullanıcının o günkü
// resmi maçı playLeagueMatch ile (motor sonucuyla) oynanır. Her günün tam kayıt durumu (kararlı anahtar sıralamasıyla)
// SHA-256 ile özetlenir. Maç günü, kupa, transfer/teklif, oyuncu gelişimi ve sezon geçişi bu yollardan geçer.
//
// Kullanım:
//   npx tsx tools/qa-season-golden.tsx            → tools/golden/season-sim.json ile karşılaştırır (başarısızsa çıkış 1)
//   npx tsx tools/qa-season-golden.tsx --record   → altın dosyayı yeniden yazar (YALNIZ bilinçli sim değişikliğinde)
//   HM26_GOLDEN_DAYS=620 ...                      → gün sayısı (varsayılan 620: yaklaşık iki sezon)
import 'fake-indexeddb/auto';
import { JSDOM } from 'jsdom';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';

const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://localhost/', pretendToBeVisual: true });
(globalThis as any).window = dom.window;
(globalThis as any).document = dom.window.document;
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true, writable: true });
(globalThis as any).HTMLElement = dom.window.HTMLElement;
(globalThis as any).Element = dom.window.Element;
(globalThis as any).localStorage = dom.window.localStorage;
(globalThis as any).requestAnimationFrame = (cb: FrameRequestCallback) => setTimeout(() => cb(performance.now()), 16) as unknown as number;
(globalThis as any).cancelAnimationFrame = (id: number) => clearTimeout(id);
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

import React from 'react';
import { act } from 'react-dom/test-utils';
import { createRoot } from 'react-dom/client';
import { GameProvider, useGame } from '../src/store/game';
import { internationalFixtures } from '../src/data/international';

const DAYS = Number(process.env.HM26_GOLDEN_DAYS ?? 620);
const GOLDEN = resolve(dirname(new URL(import.meta.url).pathname), 'golden', 'season-sim.json');
const RECORD = process.argv.includes('--record');

// Kararlı JSON: anahtarları sıralar; sayılar ve diziler olduğu gibi kalır.
const stable = (value: unknown): string => JSON.stringify(value, (_k, v) => {
  if (v && typeof v === 'object' && !Array.isArray(v)) return Object.fromEntries(Object.keys(v).sort().map((key) => [key, (v as any)[key]]));
  return v;
});
const digest = (value: unknown) => createHash('sha256').update(stable(value)).digest('hex').slice(0, 16);

const career: any = {
  slot: 1,
  manager: { name: 'Golden', portrait: 0, background: 'eskiFutbolcu', era: 'gecis', difficulty: 'dengeli', challengePoints: 0 },
  clubId: 'denizli_yesilova', seed: 12345, day: 1, week: 1,
  settings: { goalPace: 'dengeli', randomness: 'normal', marketRefresh: 'dengeli', boardPressure: 'orta', injuryRate: 'normal', textSize: 'normal', highContrast: false, reduceMotion: false, matchSpeed: 'normal', suggestions: true },
  pending: { marketShortlist: [], activeProject: null },
};

let gRef: any = null;
const Grab: React.FC = () => { gRef = useGame(); return null; };
const root = createRoot(dom.window.document.getElementById('root')!);
await act(async () => root.render(React.createElement(GameProvider, { career }, React.createElement(Grab, null))));
await act(async () => { await new Promise((r) => setTimeout(r, 50)); });

const lines: string[] = [];
let userMatches = 0;
let blockedUnresolved = 0;
const started = Date.now();

for (let i = 0; i < DAYS; i++) {
  const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  let result: any = null;
  await act(async () => { result = gRef.advanceDay(); });
  for (let tries = 0; result.blocked && tries < 3; tries++) {
    const snap = gRef.snapshotForBackup();
    const club = snap.career.clubId;
    // Uygulamanın allMyFixtures kaynaklarıyla aynı: lig, kupa, hazırlık, uluslararası.
    const mine = (f: any) => f.homeId === club || f.awayId === club;
    const pool = [
      ...(snap.fixtures ?? []).filter((f: any) => f.comp === 'lig' && mine(f)),
      ...(snap.cup?.fixtures ?? []).filter(mine),
      ...(snap.friendlies ?? []).filter(mine),
      ...internationalFixtures(snap.international?.cups ?? []).filter(mine),
      // Kupa turları (allMyFixtures ile aynı: kazananı olmayan veya şampiyonluğu henüz belli olmayan eşleşmeler).
      ...(snap.cup?.rounds ?? []).flatMap((r: any) => r.ties
        .filter((t: any) => mine(t) && (t.winner || !snap.cup.champion))
        .map((t: any) => ({ ...t, round: 0, played: !!t.winner, day: t.winner ? r.day : Math.max(r.day, snap.career.day), comp: 'kupa-ko', koRound: r.name }))),
    ];
    const fx = pool.find((f: any) => f.day === snap.career.day && !f.played);
    if (!fx) break;
    await act(async () => { gRef.playLeagueMatch(fx); });
    await flush();
    userMatches++;
    await act(async () => { result = gRef.advanceDay(); });
  }
  if (result.blocked) { blockedUnresolved++; lines.push(`BLOCKED day=${gRef.snapshotForBackup().career.day} reason=${result.reason ?? ''}`); break; }
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  const snap = gRef.snapshotForBackup();
  // Sürüm ve geçici alanlar karşılaştırmaya girmez (kayıt sürümü, kayıt revizyonu).
  const { version: _version, updatedAt: _updatedAt, ...stateForHash } = snap as any;
  lines.push(`${String(snap.career.day).padStart(4, '0')} s${snap.seasonNo ?? '?'} ${digest(stateForHash)}`);
}

const elapsed = Math.round((Date.now() - started) / 1000);
const summary = { days: lines.length, userMatches, blockedUnresolved, lastDay: gRef.snapshotForBackup().career.day, seasonNo: gRef.snapshotForBackup().seasonNo ?? null };
const payload = { version: 1, note: 'Sezon sim altın özeti. Yalnızca bilinçli sim değişikliğinde --record ile güncellenir.', summary, lines };

if (RECORD) {
  mkdirSync(dirname(GOLDEN), { recursive: true });
  writeFileSync(GOLDEN, JSON.stringify(payload, null, 2) + '\n');
  console.log(`GOLDEN-RECORDED ${GOLDEN} | ${JSON.stringify(summary)} | ${elapsed}s`);
  process.exit(0);
}

if (!existsSync(GOLDEN)) {
  console.error(`GOLDEN-MISSING ${GOLDEN}. Önce --record ile oluşturun.`);
  process.exit(1);
}
const expected = JSON.parse(readFileSync(GOLDEN, 'utf8'));
let firstDiff = -1;
for (let i = 0; i < Math.max(lines.length, expected.lines.length); i++) {
  if (lines[i] !== expected.lines[i]) { firstDiff = i; break; }
}
const ok = firstDiff === -1 && summary.days === expected.summary.days && blockedUnresolved === 0;
console.log(`SEASON-GOLDEN ${ok ? 'PASS' : 'FAIL'} | gün ${summary.days}/${expected.summary.days} | kullanıcı maçı ${userMatches} | ${elapsed}s`);
if (!ok) {
  console.log(`  ilk fark satırı: ${firstDiff}`);
  console.log(`  beklenen: ${expected.lines[firstDiff] ?? '(yok)'}`);
  console.log(`  gerçek  : ${lines[firstDiff] ?? '(yok)'}`);
}
process.exit(ok ? 0 : 1);
