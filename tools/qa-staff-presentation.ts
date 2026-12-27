// Yardımcı kadro (Tur 131f) checks: deterministic, RNG-free, presentation only, and wired into Kadro and the live match.
import { readFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { CLUBS } from '../src/data/clubs';
import { clubStaff, STAFF_ROLES, staffHash } from '../src/data/staff';
import { genSquad } from '../src/data/gen';
import { isBlacklistedName } from '../src/data/names';

let pass = 0;
let fail = 0;
const check = (label: string, ok: boolean, detail = '') => {
  if (ok) pass += 1; else fail += 1;
  console.log(`${ok ? '✅' : '❌'} ${label}${!ok && detail ? ` | ${detail}` : ''}`);
};

const sample = CLUBS.filter((c) => !c.isInternational).slice(0, 60);

// 1. Shape: four roles, non-empty names, plausible tenure.
const shapeOk = sample.every((club) => {
  const staff = clubStaff(club);
  return staff.length === STAFF_ROLES.length
    && staff.every((m, i) => m.role === STAFF_ROLES[i].id && m.name.trim().split(' ').length === 2 && m.yearsAtClub >= 1 && m.yearsAtClub <= 9);
});
check('every club has the four support-staff roles with a two-word name and 1–9 years', shapeOk);

// 2. Determinism: the same club always gets the same staff.
const stable = sample.every((club) => JSON.stringify(clubStaff(club)) === JSON.stringify(clubStaff({ id: club.id })));
check('the same club id always produces the same staff', stable);

// 3. Variety: different clubs usually get different staff (the hash is not degenerate).
const names = sample.map((club) => clubStaff(club).map((m) => m.name).join('|'));
const distinct = new Set(names).size;
check('clubs get varied staff (at least 90% distinct lines)', distinct >= Math.floor(sample.length * 0.9), `distinct=${distinct}/${sample.length}`);

// 4. No real-name blacklist hits.
check('staff names avoid the real-player blacklist', sample.every((club) => clubStaff(club).every((m) => !isBlacklistedName(m.name))));

// 5. Hash sanity: known FNV-1a values (empty string = offset basis; 'a' = 0xe40c292c).
check('staffHash matches FNV-1a reference values', staffHash('') === 0x811c9dc5 && staffHash('a') === 0xe40c292c,
  `empty=${staffHash('').toString(16)} a=${staffHash('a').toString(16)}`);

// 6. RNG-free and kayıt-free: the module must not import engine RNG, the store, or save code.
const staffSource = readFileSync('src/data/staff.ts', 'utf8');
check('src/data/staff.ts uses no RNG (no mulberry32, Math.random or wall clock)',
  !/mulberry32|Math\.random|Date\.now|new Date\(/.test(staffSource.replace(/\/\/.*$/gm, '')));
check('src/data/staff.ts does not import the store or the engine',
  !/from '\.\.\/store|from '\.\.\/engine/.test(staffSource));
const mentionsStaff = (dir: string) => execSync(`grep -rl "clubStaff\\|data/staff" ${dir} || true`, { encoding: 'utf8' }).trim();
check('no save schema or engine code mentions staff', ['src/store', 'src/engine', 'src/types.ts'].every((dir) => mentionsStaff(dir) === ''),
  ['src/store', 'src/engine', 'src/types.ts'].map((dir) => `${dir}:${mentionsStaff(dir)}`).join(' '));

// 7. Squad generation is untouched: the same seed gives the same squad, and gen.ts does not import staff.
const club = sample[0];
const a = JSON.stringify(genSquad(club, 20260803));
const b = JSON.stringify(genSquad(club, 20260803));
check('genSquad is unchanged by the staff module (same seed, same squad)', a === b);
check('gen.ts does not import the staff module', !/data\/staff/.test(readFileSync('src/data/gen.ts', 'utf8')));

// 8. Wiring: Kadro shows the section; the live match shows the strip beside the metrics strip.
const squad = readFileSync('src/screens/Squad.tsx', 'utf8');
check('Kadro ekranı yardımcı kadro bölümünü gösterir (data-testid="squad-staff", salt okunur)',
  /data-testid="squad-staff"/.test(squad) && /clubStaff\(g\.myClub\)/.test(squad));
const live = readFileSync('src/screens/LiveMatch.tsx', 'utf8');
check('canlı maç yardımcı kadro şeridini metrik şeridinin hemen altında gösterir',
  /<LiveMetricsStrip[^\n]*\/>\s*\n\s*<LiveStaffStrip club=\{g\.myClub\} \/>/.test(live));
check('LiveStaffStrip reads only the club (no match state)',
  /LiveStaffStrip: React\.FC<\{ club: Pick<Club, 'id' \| 'name'> \}>/.test(readFileSync('src/components/match/LiveStaffStrip.tsx', 'utf8')));

console.log(`\n${pass}/${pass + fail} yardımcı kadro kontrolü geçti.`);
if (fail > 0) process.exit(1);
