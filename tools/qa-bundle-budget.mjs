// Paket bütçesi (rapor P1 · performans bütçesi): derlenmiş dist/ çıktısında soğuk açılışta indirilen
// JavaScript'in gzip boyutunu ölçer ve sınırları denetler. Phaser soğuk açılışta İNDİRİLMEMELİ; yalnızca
// canlı maç ekranı açılınca yüklenmelidir. Kullanım: npm run build && node tools/qa-bundle-budget.mjs
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { join, basename } from 'node:path';

const dist = join(process.cwd(), 'dist');
const html = existsSync(join(dist, 'index.html')) ? readFileSync(join(dist, 'index.html'), 'utf8') : '';

// Gzip boyutu (KB, 1 ondalık). Sınırlar mevcut ölçümün ~%10–15 üstünde; regresyonu yakalar, gürültüyü değil.
const BUDGET_KB = {
  initialJsGzip: 250,   // soğuk açılışta indirilen tüm JS (entry + modulepreload)
  entryJsGzip: 240,     // entry chunk
  matchPrepJsGzip: 80,  // Maç Merkezi (lazy)
  phaserPitchJsGzip: 370, // Phaser + saha (yalnızca canlı maçta)
  initialCssGzip: 40,   // soğuk açılış CSS
};

const gz = (file) => gzipSync(readFileSync(file), { level: 9 }).length;
const kb = (bytes) => Math.round((bytes / 1024) * 10) / 10;
const assetsDir = join(dist, 'assets');
const files = existsSync(assetsDir) ? readdirSync(assetsDir) : [];
const pick = (re) => files.find((f) => re.test(f));

const entryMatch = html.match(/<script type="module"[^>]*src="\/assets\/([^"]+\.js)"/);
const preloads = [...html.matchAll(/rel="modulepreload"[^>]*href="\/assets\/([^"]+\.js)"/g)].map((m) => m[1]);
const cssLinks = [...html.matchAll(/rel="stylesheet"[^>]*href="\/assets\/([^"]+\.css)"/g)].map((m) => m[1]);
const entry = entryMatch?.[1] ?? pick(/^index-.*\.js$/);
const initialJs = [...new Set([entry, ...preloads].filter(Boolean))];

const failures = [];
const rows = [];
const check = (name, actualKb, budgetKb) => {
  const ok = actualKb <= budgetKb;
  rows.push(`${ok ? 'PASS' : 'FAIL'}  ${name.padEnd(34)} ${String(actualKb).padStart(8)} KB  (sınır ${budgetKb} KB)`);
  if (!ok) failures.push(`${name}: ${actualKb} KB > ${budgetKb} KB`);
};

if (!entry || !existsSync(join(dist, 'index.html'))) {
  console.error('dist/index.html bulunamadı. Önce `npm run build` çalıştırın.');
  process.exit(1);
}

const initialJsBytes = initialJs.reduce((sum, f) => sum + gz(join(assetsDir, f)), 0);
check('soğuk açılış JS (gzip)', kb(initialJsBytes), BUDGET_KB.initialJsGzip);
check('entry JS (gzip)', kb(gz(join(assetsDir, entry))), BUDGET_KB.entryJsGzip);
const matchPrep = pick(/^MatchPrep-.*\.js$/);
if (matchPrep) check('MatchPrep JS (gzip, lazy)', kb(gz(join(assetsDir, matchPrep))), BUDGET_KB.matchPrepJsGzip);
const phaser = pick(/^(phaser|PhaserPitch)-.*\.js$/);
if (phaser) check('Phaser/saha JS (gzip, lazy)', kb(gz(join(assetsDir, phaser))), BUDGET_KB.phaserPitchJsGzip);
else failures.push('Phaser/saha chunk\'ı bulunamadı');
const cssBytes = cssLinks.reduce((sum, f) => sum + gz(join(assetsDir, f)), 0);
check('soğuk açılış CSS (gzip)', kb(cssBytes), BUDGET_KB.initialCssGzip);

// Phaser soğuk açılışta indirilmemeli: entry'nin statik/preload zincirinde olmamalı.
const phaserPreloaded = initialJs.some((f) => /^(phaser|PhaserPitch)-/.test(f));
rows.push(`${phaserPreloaded ? 'FAIL' : 'PASS'}  ${'Phaser soğuk açılışta yüklenmiyor'.padEnd(34)} ${phaserPreloaded ? 'evet' : 'hayır'}`);
if (phaserPreloaded) failures.push('Phaser soğuk açılış JS zincirinde (modulepreload/statik import)');

console.log('HM26 paket bütçesi (gzip, seviye 9)');
console.log(rows.join('\n'));
console.log(`\nSoğuk açılış dosyaları: ${initialJs.join(', ')}`);
console.log(`Soğuk açılış CSS: ${cssLinks.join(', ') || '(yok)'} · ${basename(entry)}`);
if (failures.length) {
  console.error(`\nBÜTÇE AŞILDI (${failures.length}):\n- ${failures.join('\n- ')}`);
  process.exitCode = 1;
} else {
  console.log(`\nPAKET-BÜTÇESI: ${rows.length}/${rows.length}`);
}
