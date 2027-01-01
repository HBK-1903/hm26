// Tur 152: low-intensity weather on the Phaser pitch. Static strokes only, behind players and the ball.
import { readFileSync } from 'node:fs';
import { pitchWeatherStreaks } from '../src/components/assets/pitchPresentation';

let passed = 0, failed = 0;
const check = (label: string, ok: boolean, detail = '') => { ok ? passed++ : failed++; console.log(`${ok ? '✅' : '❌'} ${label}${detail ? ` | ${detail}` : ''}`); };
const W = 370, H = 590;

const rain = pitchWeatherStreaks('yagmur', W, H);
const wind = pitchWeatherStreaks('rüzgar', W, H);
check('rain: a few faint streaks (≤16)', rain.length > 0 && rain.length <= 16, `n=${rain.length}`);
check('wind: a few short dashes (≤6)', wind.length > 0 && wind.length <= 6, `n=${wind.length}`);
check('rain and wind alpha stay faint (≤0.16)', [...rain, ...wind].every((s) => s.alpha > 0 && s.alpha <= 0.16));
check('rain falls diagonally, wind runs flat', rain.every((s) => s.x2 !== s.x1 && s.y2 > s.y1) && wind.every((s) => s.y2 === s.y1 && s.x2 > s.x1));
check('strokes stay inside the field box (start point)', [...rain, ...wind].every((s) => s.x1 >= 0 && s.x1 <= W && s.y1 >= 0 && s.y1 <= H));
for (const weather of ['acik', 'sicak', 'kotuZemin', undefined]) {
  check(`${weather ?? 'none'}: no extra strokes`, pitchWeatherStreaks(weather, W, H).length === 0);
}
const again = JSON.stringify(pitchWeatherStreaks('yagmur', W, H)) === JSON.stringify(rain);
check('rain is deterministic (same field, same marks)', again);
check('empty field draws nothing', pitchWeatherStreaks('yagmur', 0, 0).length === 0);

const scene = readFileSync('src/components/assets/pitchScene.ts', 'utf8');
check('scene: weather layer depth is above turf (0) and below heat (0.6), trail (1), dots (2)', /weatherLayer = this\.add\.graphics\(\)\.setDepth\(0\.4\)/.test(scene));
check('scene: weather strokes are drawn from pitchWeatherStreaks with the engine weather value', /pitchWeatherStreaks\(this\.weather, w, h\)/.test(scene));
check('scene: weather never feeds motion or engine state (no ticker/tween)', !/weatherLayer[^;]*(\btween\b|delayedCall|time\.addEvent)/.test(scene));

console.log(`\nHAVA EFEKTİ: ${passed}/${passed + failed}`);
process.exit(failed ? 1 : 0);
