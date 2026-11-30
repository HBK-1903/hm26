// Versioned tactic influence, historical checkpoint replay, and a bounded paired balance sample.
import { readFileSync } from 'node:fs';
import { CLUBS } from '../src/data/clubs';
import { genSquad } from '../src/data/gen';
import { aiDefaultTactic } from '../src/engine/tactics';
import { autoLineup, teamProfile } from '../src/engine/profiles';
import { MatchSession } from '../src/engine/session';
import { toSimulationInput } from '../src/engine/adapters/simulationInput';
import { SimulationCore } from '../src/engine/core/simulation';
import { replaySimulation } from '../src/engine/core/replayCore';
import { liveSessionHash, makeLiveCheckpoint, restoreLiveCheckpoint, validLiveCheckpoint, type LiveMatchCheckpoint, type LiveMatchViewState } from '../src/engine/liveCheckpoint';
import { deterministicReplayHash } from '../src/engine/core/commandLog';
import { buildThemedInterview, interviewToneOfQuote } from '../src/data/interview';
import type { DemoFixture, TacticPlan } from '../src/types';
import type { MatchInput } from '../src/engine/engine';

let passed = 0; const failures: string[] = [];
const check = (name: string, condition: unknown, detail = '') => { if (condition) passed++; else failures.push(name); console.log(`${condition ? '✅' : '❌'} ${name}${detail ? ` | ${detail}` : ''}`); };
const home = CLUBS[0], away = CLUBS[12];
const ht = { ...aiDefaultTactic(home, away), midLine: 'mid', strikerSupport: 'mid' } as TacticPlan;
const at = { ...aiDefaultTactic(away, home), midLine: 'mid', strikerSupport: 'mid' } as TacticPlan;
const input: MatchInput = { homeClub: home, awayClub: away, homeSquad: genSquad(home, 45001), awaySquad: genSquad(away, 45002), homeTactic: ht, awayTactic: at, seed: 45003, goalPace: 'dengeli', randomness: 'normal', userSide: 'home' };
const slots = autoLineup(input.homeSquad, ht.formation).slots;
const profile = (plan: TacticPlan, v2 = true) => teamProfile(slots, plan, { home: true, derby: false, ...(v2 ? { ruleset: 'tactics-v2' as const } : {}) });
const neutral = profile(ht), oldNeutral = profile(ht, false);
check('Nötr orta saha ve forvet mesafesi eski profil hesaplarıyla birebir aynıdır', JSON.stringify(neutral) === JSON.stringify(oldNeutral));
const lowLine = profile({ ...ht, midLine: 'low' }), highLine = profile({ ...ht, midLine: 'high' });
check('Yüksek çizgi orta saha/pres lehine, savunma bloğu aleyhine çalışır', highLine.midfield > lowLine.midfield && highLine.press > lowLine.press && highLine.block < lowLine.block);
const close = profile({ ...ht, strikerSupport: 'low' }), far = profile({ ...ht, strikerSupport: 'high' });
check('Yakın destek bağlantıyı, uzak destek geçiş ve son bölgeyi güçlendirir', close.buildUp > far.buildUp && close.midfield > far.midfield && close.centralAttack > far.centralAttack && close.finalThird < far.finalThird && close.transition < far.transition);
check('Aynı kontroller işaretsiz eski kuralda geçmiş davranışı korur', JSON.stringify(profile({ ...ht, midLine: 'low', strikerSupport: 'low' }, false)) === JSON.stringify(profile({ ...ht, midLine: 'high', strikerSupport: 'high' }, false)));
const latest = toSimulationInput(input);
const draft = { ...latest, ruleset: 'tactics-v2' as const };
const legacyInput = { ...draft, ruleset: undefined };
check('Yeni maç girdisi güncel motor kuralını açıkça taşır', latest.ruleset === 'match-flow-v8');
check('Nötr planla yeni ve eski çekirdek tam sonuçta da aynıdır', JSON.stringify(new SimulationCore(draft).finishNow()) === JSON.stringify(new SimulationCore(legacyInput).finishNow()));

const oldCheckpoint = JSON.parse(readFileSync('tools/fixtures/legacy-live-tactics-v1.json', 'utf8')) as LiveMatchCheckpoint;
const oldSession = restoreLiveCheckpoint(oldCheckpoint, 1, home.id, 3);
check('Değişiklik öncesi gerçek checkpoint, iki komut ve aynı hash ile açılır', !oldCheckpoint.input.ruleset && oldCheckpoint.commands.length === 2 && oldCheckpoint.stateHash === 'fdc05aa4' && oldCheckpoint.checksum === '35c3a3e7' && validLiveCheckpoint(oldCheckpoint) && liveSessionHash(oldSession) === 'fdc05aa4');
const oldOther = restoreLiveCheckpoint(oldCheckpoint, 1, home.id, 3);
check('İşaretsiz checkpointin maç sonuna kadar tekrarı deterministiktir', JSON.stringify(oldSession.finishNow()) === JSON.stringify(oldOther.finishNow()) && JSON.stringify(oldSession.getCoreEvents()) === JSON.stringify(oldOther.getCoreEvents()));
const invalid: any = JSON.parse(JSON.stringify(oldCheckpoint)); invalid.input.ruleset = 'future-v3';
const { checksum: _checksum, ...body } = invalid; invalid.checksum = deterministicReplayHash(body);
check('Bilinmeyen maç kuralı checksum yeniden yazılsa da sessizce açılmaz', !validLiveCheckpoint(invalid));

const live = new MatchSession(draft);
for (let i = 0; i < 8; i++) live.step();
const changed = { ...live.getTactic('home'), midLine: 'high' as const, strikerSupport: 'high' as const };
const accepted = live.queueTactic('home', changed);
const leaving = live.getSlots('home').find((slot) => slot.slotGroup !== 'GK')!, entering = live.getBench('home')[0];
const sub = live.queueSub('home', leaving.player.id, entering.id);
live.step();
check('Canlı talimat ve oyuncu değişikliği uygulandığında v2 taktiği korunur', accepted && sub && live.getTactic('home').midLine === 'high' && live.getTactic('home').strikerSupport === 'high' && live.getSlots('home').some((slot) => slot.player.id === entering.id));
const fixture: DemoFixture = { day: 3, round: 1, homeId: home.id, awayId: away.id, comp: 'lig', played: false };
const view: LiveMatchViewState = { events: [], speed: 'x2', paused: true, activeTab: 'pitch', pitchView: 'pitch', heatEnabled: false, heatTeam: 'all', heatSamples: [], showTouchline: false, showTeamTalk: false, teamTalkPromptShown: false, crowdShoutUsed: false, decision: null, lastDecisionShown: '', showSubPicker: false, showTacticPicker: false, coachFired: [], phase: 'live', interviewChoice: null, managerSuspendedAtStart: false, managerCards: 0 };
const checkpoint = JSON.parse(JSON.stringify(makeLiveCheckpoint(live, fixture, 1, 0, view))) as LiveMatchCheckpoint;
const restored = restoreLiveCheckpoint(checkpoint, 1, home.id, 3);
check('Yeni taktik ve değişiklik komutlu checkpoint JSON sonrası aynı anda açılır', checkpoint.input.ruleset === 'tactics-v2' && liveSessionHash(live) === liveSessionHash(restored));
const final = live.finishNow(), restoredFinal = restored.finishNow(), replay = replaySimulation(live.getSimulationInput(), live.getCommandLog());
check('Yeni kural canlı devam ve çekirdek tekrarında aynı skor, olay ve istatistiği üretir', JSON.stringify(final) === JSON.stringify(restoredFinal) && JSON.stringify(final) === JSON.stringify(replay.result) && JSON.stringify(live.getCoreEvents()) === JSON.stringify(replay.events));

const oldQuote = 'Devrede planı değiştirdik ve oyuncular sahada birebir uyguladı. Bu kulübün nasıl cevap vereceğini biliyordum.';
const current = buildThemedInterview('comeback', 'win', away.short)!.options.find((option) => option.id === 'comeback-taktik')!;
check('Kanıtsız devre değişikliği söylenmez, eski arşiv alıntısı tanınır', !current.quote.includes('Devrede planı değiştirdik') && interviewToneOfQuote(oldQuote)?.optionId === 'comeback-taktik' && interviewToneOfQuote(current.quote)?.optionId === 'comeback-taktik');

// Same squads/opponent, paired seeds; this is a bounded regression sample,
// not a claim of statistical equilibrium for the entire game.
const cases = 150;
type Aggregate = { goals: number; xg: number; zero: number; changed: number };
const results: Record<'mid' | 'forward', { low: Aggregate; high: Aggregate }> = {
  mid: { low: { goals: 0, xg: 0, zero: 0, changed: 0 }, high: { goals: 0, xg: 0, zero: 0, changed: 0 } },
  forward: { low: { goals: 0, xg: 0, zero: 0, changed: 0 }, high: { goals: 0, xg: 0, zero: 0, changed: 0 } },
};
for (const key of ['mid', 'forward'] as const) {
  for (let i = 0; i < cases; i++) {
    const seed = input.seed + i * 97;
    const low = new MatchSession({ ...input, seed, homeTactic: { ...ht, ...(key === 'mid' ? { midLine: 'low' as const } : { strikerSupport: 'low' as const }) } });
    const high = new MatchSession({ ...input, seed, homeTactic: { ...ht, ...(key === 'mid' ? { midLine: 'high' as const } : { strikerSupport: 'high' as const }) } });
    const a = low.finishNow().stats, b = high.finishNow().stats;
    for (const [stats, aggregate] of [[a, results[key].low], [b, results[key].high]] as const) {
      aggregate.goals += stats.hg + stats.ag; aggregate.xg += stats.xgH + stats.xgA; if (stats.hg === 0 && stats.ag === 0) aggregate.zero++;
    }
    if (JSON.stringify(a) !== JSON.stringify(b)) results[key].low.changed++;
  }
  const { low, high } = results[key];
  const detail = `değişen ${low.changed}/${cases}; gol ${(low.goals / cases).toFixed(2)}→${(high.goals / cases).toFixed(2)}; xG ${(low.xg / cases).toFixed(2)}→${(high.xg / cases).toFixed(2)}; 0-0 ${(100 * low.zero / cases).toFixed(1)}%→${(100 * high.zero / cases).toFixed(1)}%`;
  check(`${key === 'mid' ? 'Orta saha çizgisi' : 'Forvet mesafesi'} örnek maçlarda etkili ve geniş denge sınırları içinde`, low.changed > 0 && [low, high].every((row) => row.goals / cases >= 0.8 && row.goals / cases <= 4.5 && row.xg / cases >= 0.8 && row.xg / cases <= 4.5 && row.zero / cases < 0.4) && Math.abs(low.goals - high.goals) / cases < 0.8 && Math.abs(low.xg - high.xg) / cases < 0.8, detail);
}
console.log(`\nTACTICS-V2: ${passed}/${passed + failures.length} geçti; ${cases * 4} eşlenik örnek maç`);
if (failures.length) { console.error('Başarısız:', failures.join(', ')); process.exitCode = 1; }
