// P2.2 — rakibe özgü tek öneri: kural seçimi, karar uygulama kapsamı ve MOTOR yönü doğrulaması.
// Her öneri, motor profilinde ilan edilen bedeli gerçekten taşıdığını kanıtlamalıdır.
import { CLUBS } from '../src/data/clubs';
import { genSquad } from '../src/data/gen';
import { aiDefaultTactic } from '../src/engine/tactics';
import { autoLineup, teamProfile, tickFatigue, type LineupSlot } from '../src/engine/profiles';
import { buildMatchSuggestion, wingIndex, suggestionDecision, applyMatchSuggestion, sameFixtureKey, SUGGESTION_WIDTH, type MatchSuggestionInput } from '../src/engine/matchSuggestion';
import type { OpponentScout } from '../src/engine/scout';
import type { TacticPlan, MatchSuggestionDecision } from '../src/types';
import { buildQuickMatchResult } from '../src/engine/quickMatchResult';
import { buildEngineInput } from '../src/engine/adapter';

let passed = 0, failed = 0;
const check = (name: string, ok: unknown, detail = '') => {
  ok ? passed++ : failed++;
  console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ` | ${detail}` : ''}`);
};

const home = CLUBS[0], away = CLUBS[12];
const plan: TacticPlan = aiDefaultTactic(home, away);
const other = { ...aiDefaultTactic(home, away), id: 'other-plan' };

const scout = (played: number, gf: number, ga: number): OpponentScout => ({
  oppClubId: away.id, form: [], played, gf, ga,
  home: { played: 0, wins: 0, draws: 0, losses: 0, gf: 0, ga: 0, points: 0 },
  away: { played: 0, wins: 0, draws: 0, losses: 0, gf: 0, ga: 0, points: 0 },
  rank: 5, points: 10, xgAvailable: false, xgForPerMatch: null, xgAgainstPerMatch: null,
});
const base = (over: Partial<MatchSuggestionInput>): MatchSuggestionInput => ({
  plan, ownStrength: 60, oppStrength: 60, oppScout: scout(0, 0, 0), ownWing: null, oppWing: null, ...over,
});

// ── 1) Kural seçimi ──
const wingCase = buildMatchSuggestion(base({ ownWing: 60, oppWing: 66 }));
check('Kanat farkı ≥4 ise kanat önerisi çıkar', wingCase?.kind === 'wingSqueeze', wingCase?.kind);
check('Kanat önerisi tek alanlı değil: genişlik ve bekler birlikte', wingCase?.changes.width === SUGGESTION_WIDTH && wingCase?.changes.fbAdvanced === false);
check('Kanat önerisinin kanıtı rakip ve kendi ortalamasını taşır', !!wingCase && wingCase.reason.includes('66') && wingCase.reason.includes('60'));
check('Kanat önerisinin bedeli açıkça yazılı', !!wingCase && wingCase.cost.includes('kanat'));
check('Kanat farkı 3 ise öneri çıkmaz (eşik)', buildMatchSuggestion(base({ ownWing: 60, oppWing: 63, oppScout: scout(0, 0, 0) })) === null);
check('Kanat verisi yoksa (wingIndex null) kanat kuralı çalışmaz', buildMatchSuggestion(base({ ownWing: null, oppWing: 80 })) === null);

const pressCase = buildMatchSuggestion(base({ ownStrength: 70, oppStrength: 60, oppScout: scout(4, 6, 8) }));
check('Rakip son maçlarda ≥1,6 gol yedi ve gücümüz düşük değil → yüksek pres', pressCase?.kind === 'highPress', pressCase?.kind);
check('Yüksek pres tek seferde press+tempo değiştirir', pressCase?.changes.press === 'high' && pressCase?.changes.tempo === 'high');
check('Yüksek pres kanıtı gerçek maç ortalamasını yazar', !!pressCase && pressCase.reason.includes('2 gol'));
check('Yüksek pres bedeli kondisyon olarak yazılı', !!pressCase && pressCase.cost.includes('Kondisyon'));
check('Üç maçtan az örnekte pres önerisi çıkmaz', buildMatchSuggestion(base({ ownStrength: 70, oppStrength: 60, oppScout: scout(2, 2, 8) })) === null);
check('Gücümüz rakipten düşükse pres önerisi çıkmaz', buildMatchSuggestion(base({ ownStrength: 50, oppStrength: 60, oppScout: scout(4, 6, 8) })) === null);

const deepCase = buildMatchSuggestion(base({ ownStrength: 50, oppStrength: 60, oppScout: scout(4, 10, 4) }));
check('Rakip ≥2 gol atıyor ve güçlüyse → derin savunma', deepCase?.kind === 'deepBlock', deepCase?.kind);
check('Derin savunma pres düşürür ve savunma hattını derinleştirir', deepCase?.changes.press === 'low' && deepCase?.changes.defLine === 'deep');

// Öncelik: kanat, pres ve derin savunma aynı anda kanıtlandığında yalnız tek öneri çıkar.
const triple = buildMatchSuggestion(base({ ownWing: 50, oppWing: 70, ownStrength: 55, oppStrength: 60, oppScout: scout(5, 12, 9) }));
check('Birden çok kanıt varsa yalnız tek öneri (kanat öncelikli)', triple?.kind === 'wingSqueeze', triple?.kind);

// Plan zaten öneriyle aynıysa aynı kural atlanır (no-op öneri üretilmez).
const alreadyWide = { ...plan, width: SUGGESTION_WIDTH, fbAdvanced: false };
check('Plan zaten dar kanatlıysa kanat önerisi çıkmaz', buildMatchSuggestion(base({ plan: alreadyWide, ownWing: 60, oppWing: 70 })) === null);
const alreadyPress = { ...plan, press: 'high' as const, tempo: 'high' as const };
const pressSkipped = buildMatchSuggestion(base({ plan: alreadyPress, ownStrength: 70, oppStrength: 60, oppScout: scout(4, 6, 8) }));
check('Plan zaten yüksek pres ise pres önerisi atlanır', pressSkipped === null, pressSkipped?.kind ?? 'null');

// ── 2) Kanıt yokken dürüst boşluk ──
check('Hiç kanıt yoksa öneri null (uydurma yok)', buildMatchSuggestion(base({ oppScout: scout(0, 0, 0) })) === null);

// ── 3) Kadro kanadı (gerçek kadro verisi) ──
const homeWing = wingIndex(genSquad(home, 61001));
const awayWing = wingIndex(genSquad(away, 61002));
check('Gerçek kadrodan kanat endeksi üretilir', typeof homeWing === 'number' && typeof awayWing === 'number', `${homeWing} / ${awayWing}`);
check('Kanat endeksi yetersiz oyuncuda null', wingIndex([]) === null);

// ── 4) Karar uygulama kapsamı ──
const fixture = { day: 40, homeId: home.id, awayId: away.id };
const decision = suggestionDecision(wingCase!, plan, fixture, true);
check('Kabul edilen karar planı yalnız değişen alanlarla değiştirir', applyMatchSuggestion(plan, decision, fixture).width === SUGGESTION_WIDTH);
check('Kabul edilen kararda diğer alanlar korunur (formasyon/pres)', applyMatchSuggestion(plan, decision, fixture).formation === plan.formation && applyMatchSuggestion(plan, decision, fixture).press === plan.press);
const rejected = suggestionDecision(wingCase!, plan, fixture, false);
check('Reddedilen karar planı aynen bırakır', applyMatchSuggestion(plan, rejected, fixture) === plan);
check('Farklı gün/maçta karar uygulanmaz', applyMatchSuggestion(plan, decision, { ...fixture, day: 41 }) === plan);
check('Farklı rakipte karar uygulanmaz', applyMatchSuggestion(plan, decision, { ...fixture, awayId: CLUBS[3].id }) === plan);
check('Plan değişmişse (planId farklı) karar uygulanmaz', applyMatchSuggestion(other, decision, fixture) === other);
check('Karar yokken plan aynen döner', applyMatchSuggestion(plan, null, fixture) === plan);
check('sameFixtureKey gün ve iki takımı birlikte ister', sameFixtureKey(decision, fixture) && !sameFixtureKey(decision, { ...fixture, homeId: away.id }));
const stored: MatchSuggestionDecision = JSON.parse(JSON.stringify(decision));
check('Karar kaydı JSON kaydından sonra aynı şekilde uygulanır', applyMatchSuggestion(plan, stored, fixture).width === SUGGESTION_WIDTH);

// ── 5) MOTOR YÖNÜ: ilan edilen bedel motor profilinde gerçekten görünmeli ──
const squad = genSquad(home, 61003);
const slots: LineupSlot[] = autoLineup(squad, plan.formation).slots;
const ctx = { home: true, derby: false, ruleset: 'match-flow-v7' as const };
const profileOf = (tactic: TacticPlan) => teamProfile(slots, tactic, ctx);
const applied = (suggestion: NonNullable<typeof wingCase>, from: TacticPlan) => ({ ...from, ...suggestion.changes });

const wingProfileBase = profileOf(plan);
const wingProfileApplied = profileOf(applied(wingCase!, plan));
check('Kanat önerisi motorda kanat hücumunu düşürür (bedel gerçek)', wingProfileApplied.wideAttack < wingProfileBase.wideAttack,
  `${wingProfileBase.wideAttack.toFixed(3)} → ${wingProfileApplied.wideAttack.toFixed(3)}`);

const pressProfileBase = profileOf(plan);
const pressProfileApplied = profileOf(applied(pressCase!, plan));
check('Yüksek pres motorda pres skorunu yükseltir', pressProfileApplied.press > pressProfileBase.press,
  `${pressProfileBase.press.toFixed(3)} → ${pressProfileApplied.press.toFixed(3)}`);

// Kondisyon bedeli: tempo yüksekken canlı kondisyon daha hızlı düşer.
const fatigueOf = (tactic: TacticPlan): number => {
  const copy = slots.map((s) => ({ ...s }));
  tickFatigue(copy, tactic, 5, false, 0, tactic.press === 'high', false, 1, 5);
  return copy.filter((s) => s.slotGroup !== 'GK').reduce((sum, s) => sum + s.liveFitness, 0) / Math.max(1, copy.filter((s) => s.slotGroup !== 'GK').length);
};
const fatBase = fatigueOf(plan), fatApplied = fatigueOf(applied(pressCase!, plan));
check('Yüksek pres kondisyonu motorda daha hızlı düşürür (bedel gerçek)', fatApplied < fatBase, `${fatBase.toFixed(3)} → ${fatApplied.toFixed(3)}`);

const deepBase = profileOf(plan);
const deepApplied = profileOf(applied(deepCase!, plan));
check('Derin savunma motorda pres skorunu düşürür (bedel gerçek)', deepApplied.press < deepBase.press, `${deepBase.press.toFixed(3)} → ${deepApplied.press.toFixed(3)}`);
check('Derin savunma blok skorunu yükseltir (kazanım gerçek)', deepApplied.block > deepBase.block, `${deepBase.block.toFixed(3)} → ${deepApplied.block.toFixed(3)}`);

// ── 6) Maç girdisi: kabul edilen öneri gerçek maç girdisine ulaşır (aynı tohum, yalnız taktik farkı) ──
const awaySquad = genSquad(away, 61004);
const simWith = (tactic: TacticPlan, seed: number) => buildQuickMatchResult(
  buildEngineInput({
    homeClub: home, awayClub: away, homeSquad: squad, awaySquad,
    homeTactic: tactic, awayTactic: aiDefaultTactic(away, home), seed,
    settings: { goalPace: 'dengeli', randomness: 'normal', weather: 'acik' } as CareerSettings, derby: false, challengeClubId: home.id, challengePoints: 50, riskIds: [],
  }),
  home.id, away.id,
);
let differs = 0;
const seeds = [7001, 7002, 7003, 7004, 7005, 7006];
for (const seed of seeds) {
  const a = simWith(plan, seed), b = simWith(applied(wingCase!, plan), seed);
  if (a.wideH !== b.wideH || a.shotsH !== b.shotsH || a.pressWinsH !== b.pressWinsH || a.xgHome !== b.xgHome) differs++;
}
check('Kabul edilen öneri motor girdisine ulaşır: aynı tohumda maç çıktısı değişir', differs > 0, `${differs}/${seeds.length} tohumda fark`);
// Not: hızlı sonuç yolunda wideH sayacı doldurulmuyor (0); kanat yönü bu yüzden profil seviyesinde (yukarıda) doğrulanır.
console.log(`ℹ️ hızlı sonuçta wideH toplamı (6 tohum): ${seeds.reduce((sum, seed) => sum + simWith(plan, seed).wideH, 0)} — sayaç bu yolda doldurulmuyor`);

console.log(`\nMATCH-SUGGESTION: ${passed}/${passed + failed} kontrol PASS`);
if (failed) process.exitCode = 1;
