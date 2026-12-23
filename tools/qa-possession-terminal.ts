// Focused checks for the transient possession ending (terminal) observation.
// Real matches must only expose actors that exist on the correct side; synthetic
// cases prove that inconsistent endings are dropped without corrupting the chain.
import { CLUBS } from '../src/data/clubs';
import { genSquad } from '../src/data/gen';
import { aiDefaultTactic, type MatchInput } from '../src/engine/engine';
import { toSimulationInput } from '../src/engine/adapters/simulationInput';
import { MatchSession } from '../src/engine/session';
import { copyPossessionTrace, traceResolvedPossession, validPossessionTrace, type PossessionTrace } from '../src/engine/possessionTrace';
import type { Possession } from '../src/engine/possession';

let total = 0, failures = 0;
const check = (name: string, result: unknown, details = '') => {
  total++; if (!result) failures++;
  console.log(`${result ? '✅' : '❌'} ${name}${details ? ` | ${details}` : ''}`);
};

// ── 1. Real matches: every observed ending is valid and its actors belong to the right side.
const home = CLUBS[0], away = CLUBS[12];
const homeSquad = genSquad(home, 46001), awaySquad = genSquad(away, 46002);
const input: MatchInput = {
  homeClub: home, awayClub: away, homeSquad, awaySquad,
  homeTactic: aiDefaultTactic(home, away), awayTactic: aiDefaultTactic(away, home),
  seed: 46003, goalPace: 'dengeli', randomness: 'normal', weather: 'acik', userSide: 'home',
};
const kinds: Record<string, number> = {};
const shotOutcomes: Record<string, number> = {};
let observed = 0, withTerminal = 0, invalid = 0, wrongSide = 0, unknownActor = 0;
const homeIds = new Set(homeSquad.map((p) => p.id)), awayIds = new Set(awaySquad.map((p) => p.id));
const sideIds = (side: 'home' | 'away') => side === 'home' ? homeIds : awayIds;
for (const seed of [46003, 46030, 46057, 46101, 46144, 46199]) {
  const session = new MatchSession({ ...toSimulationInput(input), seed });
  let previous: PossessionTrace | null = null;
  while (!session.done) {
    session.step();
    const trace = session.getLastPossessionTrace();
    if (!trace || trace === previous) continue;
    previous = trace;
    observed++;
    if (!validPossessionTrace(trace)) invalid++;
    const attackers = sideIds(trace.side), defenders = sideIds(trace.side === 'home' ? 'away' : 'home');
    const t = trace.terminal;
    if (!t) continue;
    withTerminal++;
    kinds[t.kind] = (kinds[t.kind] ?? 0) + 1;
    if (t.kind === 'shot') shotOutcomes[t.outcome] = (shotOutcomes[t.outcome] ?? 0) + 1;
    const ownActors = [('fromId' in t ? t.fromId : undefined), ('shooterId' in t ? t.shooterId : undefined)].filter(Boolean) as string[];
    const oppActors = [('byId' in t ? t.byId : undefined), ('keeperId' in t ? t.keeperId : undefined), ('blockerId' in t ? t.blockerId : undefined)].filter(Boolean) as string[];
    if (ownActors.some((id) => !attackers.has(id)) || oppActors.some((id) => !defenders.has(id))) wrongSide++;
    if ([...ownActors, ...oppActors].some((id) => !attackers.has(id) && !defenders.has(id))) unknownActor++;
  }
}
check('Gerçek maç izleri geçerli (zincir ve sonuç tutarlı)', invalid === 0, `gözlem=${observed} geçersiz=${invalid}`);
check('Sonuç bilgisi gerçek maçlarda üretiliyor', withTerminal > observed * 0.5, `sonuçlu=${withTerminal}/${observed} türler=${JSON.stringify(kinds)}`);
check('Olay aktörleri doğru tarafta: hücum aktörleri kendi kadrosunda, müdahaleci/kaleci/blokör rakipte', wrongSide === 0 && unknownActor === 0, `yanlış taraf=${wrongSide} bilinmeyen=${unknownActor}`);
check('Gerçek maçlarda kayıp, şut ve pozisyonsuz bitiş görülür', (kinds.dispossessed ?? 0) > 0 && (kinds.shot ?? 0) > 0 && (kinds.recycle ?? 0) > 0,
  `şut sonuçları=${JSON.stringify(shotOutcomes)}`);

// ── 2. Synthetic chain: a loss by the carrier is credited only to the engine's defender.
const synthetic = {
  owner: 'home', start: 'C-D', end: 'C-M', path: ['C-D', 'C-M'],
  chain: [
    { fromId: 'keeper', toId: null, intent: 'distribute', zone: 'C-D' },
    { fromId: 'keeper', toId: 'mid', intent: 'progressive', zone: 'C-M' },
  ],
  steps: 1, outcome: 'turnover', keyPassers: [], xgPotential: 0, channel: 'central',
  ballHolder: { player: { id: 'mid' } }, dispossessedBy: { player: { id: 'rival-cm' } },
  lastPasser: null, fouler: null, fouled: null,
} as unknown as Possession;
const lostTrace = traceResolvedPossession(synthetic);
check('Top kaybı: kaybeden taşıyıcı ve gerçek müdahaleci sonuç olarak kaydedilir',
  !!lostTrace && lostTrace.terminal?.kind === 'dispossessed' && lostTrace.terminal.fromId === 'mid' && lostTrace.terminal.byId === 'rival-cm'
  && lostTrace.terminal.zone === 'C-M' && lostTrace.actions.length === 1, JSON.stringify(lostTrace?.terminal));
check('Müdahaleci bilinmiyorsa aktör uydurulmaz (byId yok, zincir korunur)',
  (() => { const t = traceResolvedPossession({ ...synthetic, dispossessedBy: null } as unknown as Possession); return !!t && t.terminal?.kind === 'dispossessed' && t.terminal.byId === undefined && t.actions.length === 1; })());
check('Sonuç zincirle tutarsızsa yalnız sonuç düşer, zincir kabul edilir',
  (() => { const t = traceResolvedPossession({ ...synthetic, ballHolder: { player: { id: 'other' } } } as unknown as Possession); return !!t && t.terminal === undefined && t.actions.length === 1; })());

// ── 3. Guards: malformed endings are rejected by the validator.
const baseTrace = lostTrace as PossessionTrace;
const bad: [string, unknown][] = [
  ['zone uyuşmazlığı', { ...baseTrace, terminal: { ...baseTrace.terminal!, zone: 'C-D' } }],
  ['kayıp oyuncusu zincirle bağlı değil', { ...baseTrace, terminal: { kind: 'dispossessed', zone: 'C-M', fromId: 'nobody' } }],
  ['bilinmeyen tür', { ...baseTrace, terminal: { kind: 'interception', zone: 'C-M', fromId: 'mid' } }],
  ['engelleme sonucunda blokör yok', { ...baseTrace, terminal: { kind: 'shot', zone: 'C-M', shooterId: 'mid', outcome: 'blocked' } }],
  ['VAR iptali yalnız gol için', { ...baseTrace, terminal: { kind: 'shot', zone: 'C-M', shooterId: 'mid', outcome: 'save', overturned: true } }],
];
for (const [name, value] of bad) check(`Geçersiz sonuç reddedilir: ${name}`, !validPossessionTrace(value));

// ── 4. Copies are isolated from the engine's observation.
const copy = copyPossessionTrace(baseTrace)!;
(copy.terminal as { fromId: string }).fromId = 'changed';
check('Sonuç kopyası gözlemi değiştiremez', baseTrace.terminal?.kind === 'dispossessed' && baseTrace.terminal.fromId === 'mid');

console.log(`\nPOSSESSION-TERMINAL: ${total - failures}/${total}`);
process.exit(failures ? 1 : 0);
