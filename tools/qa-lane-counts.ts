// Focused check: wing/centre split for the match report is derived from the shot map.
import { laneCountsFromShots } from '../src/engine/adapter';

let passed = 0, failed = 0;
const check = (name: string, ok: unknown, detail = '') => { ok ? passed++ : failed++; console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ` | ${detail}` : ''}`); };
const dot = (side: 'home' | 'away', x: number) => ({ side, x });

const counts = laneCountsFromShots([dot('home', 20), dot('home', 80), dot('home', 50), dot('away', 22), dot('away', 78), dot('away', 50), dot('away', 50)]);
check('Ev sahibi kanat ve merkez şutlarını ayırır', counts.wideH === 2 && counts.centralH === 1, JSON.stringify(counts));
check('Deplasman kanat ve merkez şutlarını ayırır', counts.wideA === 2 && counts.centralA === 2, JSON.stringify(counts));
check('Şut yoksa tüm sayılar sıfırdır', JSON.stringify(laneCountsFromShots([])) === JSON.stringify({ wideH: 0, wideA: 0, centralH: 0, centralA: 0 }));
check('Merkez sınırındaki (35 ve 65) şut merkez sayılır', laneCountsFromShots([dot('home', 35), dot('home', 65)]).centralH === 2);

console.log(`\nLANE COUNTS: ${passed}/${passed + failed}`);
if (failed) process.exit(1);
