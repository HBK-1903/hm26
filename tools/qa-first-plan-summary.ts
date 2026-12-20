// İlk Maç Planı özetleri (P2.1 devamı): yalnız tamamlanan adımda ve gerçek veriyle özet çıkar.
import { firstMatchPlan } from '../src/data/careerFocus';
import type { Career } from '../src/types';

let passed = 0, failed = 0;
const check = (name: string, condition: boolean, detail = '') => {
  condition ? passed++ : failed++;
  console.log(`${condition ? '✅' : '❌'} ${name}${detail ? ` | ${detail}` : ''}`);
};

const base = { manager: { name: 'Test' }, clubId: 'x', slot: 1, day: 1, week: 1, onboarding: {}, trainingFocus: undefined, jobSearch: false } as unknown as Career;
const squad = { total: 24, unavailable: 3 };

const none = firstMatchPlan({ career: base, leagueMatchesPlayed: 0, squad, planLabel: 'Hücum · 4-3-3' });
check('hiçbir adım tamamlanmadıysa özet yok', none.steps.every((s) => s.summary === undefined));

const squadDone = firstMatchPlan({ career: { ...base, onboarding: { squadReviewed: true } } as Career, leagueMatchesPlayed: 0, squad, planLabel: 'Hücum · 4-3-3' });
const squadStep = squadDone.steps.find((s) => s.id === 'squad');
check('kadro tamamlanınca gerçek sayılarla özet çıkar', squadStep?.summary === '21/24 oyuncu uygun, 3 sakat veya cezalı.', squadStep?.summary);
check('kadro özeti yoksa (veri 0) özet üretilmez', firstMatchPlan({ career: { ...base, onboarding: { squadReviewed: true } } as Career, leagueMatchesPlayed: 0, squad: { total: 0, unavailable: 0 } }).steps[0].summary === undefined);

const tacticsDone = firstMatchPlan({ career: { ...base, onboarding: { tacticsReviewed: true } } as Career, leagueMatchesPlayed: 0, planLabel: 'Hücum · 4-3-3' });
check('taktik tamamlanınca plan adı özette', tacticsDone.steps.find((s) => s.id === 'tactics')?.summary?.startsWith('Plan: Hücum · 4-3-3') === true);

const trainingDone = firstMatchPlan({ career: { ...base, trainingFocus: 'Fizik' } as Career, leagueMatchesPlayed: 0 });
check('antrenman odağı seçilince özet çıkar', trainingDone.steps.find((s) => s.id === 'training')?.summary?.startsWith('Odak: Fizik') === true);

const played = firstMatchPlan({ career: { ...base, onboarding: { squadReviewed: true } } as Career, leagueMatchesPlayed: 1, squad });
check('ilk lig maçı oynanınca rehber görünmez', played.visible === false);

console.log(`\nFIRST-PLAN-SUMMARY: ${passed}/${passed + failed}`);
if (failed) process.exitCode = 1;
