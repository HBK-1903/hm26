// P2.1 · İlk Maç Planı'nda geri alınabilir taktik kararı: kurallar (gün, lig maçı, iş arama).
import { firstPlanTacticUndo } from '../src/data/careerFocus';
import type { Career, TacticPlan } from '../src/types';

let passed = 0, failed = 0;
const check = (name: string, condition: boolean, detail = '') => {
  condition ? passed++ : failed++;
  console.log(`${condition ? '✅' : '❌'} ${name}${detail ? ` | ${detail}` : ''}`);
};

const prev = { formation: '4-3-3' } as unknown as TacticPlan;
const base = { manager: { name: 'Test' }, clubId: 'x', slot: 1, day: 5, week: 1, onboarding: {}, jobSearch: false } as unknown as Career;
const withUndo = (day: number): Career => ({ ...base, day, onboarding: { tacticUndo: { idx: 0, prev, day: 5 } } } as unknown as Career);

const same = firstPlanTacticUndo({ career: withUndo(5), leagueMatchesPlayed: 0 });
check('aynı oyun gününde ve lig maçı öncesi geri alınabilir', same?.idx === 0 && same?.prev === prev);
check('gün ilerleyince geri alma kapanır', firstPlanTacticUndo({ career: withUndo(6), leagueMatchesPlayed: 0 }) === null);
check('ilk lig maçı oynanınca geri alma kapanır', firstPlanTacticUndo({ career: withUndo(5), leagueMatchesPlayed: 1 }) === null);
check('iş arama modunda geri alma yok', firstPlanTacticUndo({ career: { ...withUndo(5), jobSearch: true } as Career, leagueMatchesPlayed: 0 }) === null);
check('kayıt yoksa geri alma yok', firstPlanTacticUndo({ career: base, leagueMatchesPlayed: 0 }) === null);

console.log(`\nTACTIC-UNDO: ${passed}/${passed + failed}`);
if (failed) process.exitCode = 1;
