// HM26 Maç Motoru §6/§7 — Possession zinciri üretimi ve bölge geçişi
// v0.9.10: zincir artık OYUNCU SEVİYESİNDE — her adımda top kimde (ballHolder),
// kime pas (receiver), hangi niyetle (PassIntent) ve rakipte topu kim kapmaya çalışıyor (interceptor).
import { forwardNeighbors, neighbors, laneOf, bandOf, oppositeZone, type ZoneId } from './zones';
import { effective, isActiveOnPitch, type TeamMatchProfile, type LineupSlot } from './profiles';
import { hasMatchFlowV5, hasMatchFlowV6, hasPossessionV4, type MatchRuleset } from './core/simulationInput';
import { foulChance, mismatchWeight, shotIntentCap, transitionFlankMultiplier } from './matchFlow';
import type { PositionGroup, TacticPlan, TriState } from '../types';

export type PassIntent =
  | 'distribute'   // kaleciden oyun kurma
  | 'short'        // kısa güvenli pas
  | 'progressive'  // ileri hat kıran pas
  | 'switch'       // oyunu ters kanada çevirme
  | 'through'      // ara pası
  | 'cross'        // orta
  | 'carry'        // dripling / top taşıma
  | 'backpass'     // geri pas / yeniden kurulum
  | 'long';        // uzun top

export interface PassStep {
  fromId: string; fromName: string; fromGroup: PositionGroup;
  toId: string | null; toName: string | null; toGroup: PositionGroup | null;
  intent: PassIntent;
  zone: ZoneId; // adımın hedef bölgesi
}

export interface Possession {
  owner: 'home' | 'away';
  start: ZoneId;
  end: ZoneId;
  path: ZoneId[];
  steps: number;
  outcome:
    | 'turnover'      // top kaybı
    | 'dangerous'     // tehlikeli kayıp / presle yakanma
    | 'shot'          // şuta çıktı
    | 'foul'          // faul / duran top kazanma
    | 'recycle'       // geri pas / yeniden kurulum
    | 'time';         // zaman yönetimi
  keyPassers: string[]; // oyuncu id'leri (kritik paslar)
  xgPotential: number;  // zincirin ürettiği pozisyon potansiyeli
  channel: 'wide' | 'central';
  // v0.9.10 oyuncu zinciri
  chain: PassStep[];
  ballHolder: LineupSlot | null;   // zincir sonunda top kimde (şut/kayıp anı)
  lastPasser: LineupSlot | null;   // asist adayı (son başarılı pası veren)
  dispossessedBy: LineupSlot | null; // topu kaparak savunmacı
  fouler: LineupSlot | null;       // faulü yapan
  fouled: LineupSlot | null;       // faule maruz kalan
}

export interface PossessionContext {
  minute: number;
  homeScore: number;
  awayScore: number;
  rng: () => number;
  jitter: number;          // §9.3 normalize jitter ±2/±5/±8
  goalPaceMul: number;     // §8.4
  weather: 'acik' | 'yagmur' | 'sicak' | 'rüzgar' | 'kotuZemin'; // §9.2
  /** Only the new rules read these. They are reconstructed on replay. */
  ruleset?: MatchRuleset;
  recoveryHolderId?: string;
  /** Derived from the previous actual recovery, never persisted separately. */
  counterAttack?: boolean;
}

/** §6.3 — Sahiplik kararı: kontrol×pres düellosu + bağlam + jitter */
export function resolvePossessionOwner(
  home: TeamMatchProfile, away: TeamMatchProfile, ctx: PossessionContext
): 'home' | 'away' {
  const diffH = (home.midfield + home.buildUp) / 2 - away.press * 0.9;
  const diffA = (away.midfield + away.buildUp) / 2 - home.press * 0.9;
  // §9.3: farkı tanh ile sıkıştır — büyük kalite farkı possession'ı tamamen tıkamaz
  const homeRoll = ctx.rng(), awayRoll = ctx.rng();
  const pHome = Math.tanh(diffH / 18) * 7 + 1.0 + (homeRoll - 0.5) * ctx.jitter * 6;
  const pAway = Math.tanh(diffA / 18) * 7 + (awayRoll - 0.5) * ctx.jitter * 6;
  // Restarts and loose balls give even an outmatched side a small chance to
  // have the ball. Without this, low-randomness matches could give the weaker
  // team literally zero possessions. Reuse the existing rolls; no score patch.
  const qualityGap = home.raw.baseQuality - away.raw.baseQuality;
  const underdogFloor = 0.12 * Math.max(0, Math.min(1, (Math.abs(qualityGap) - 12) / 16));
  if (qualityGap > 0 && awayRoll < underdogFloor) return 'away';
  if (qualityGap < 0 && homeRoll < underdogFloor) return 'home';
  return pHome >= pAway ? 'home' : 'away';
}

/** Başlangıç bölgesi: gorilla gineme etkisiyle D bandından kurulum veya presle rakipte */
export function resolveStartZone(prof: TeamMatchProfile, rng: () => number, wonByPress: boolean): ZoneId {
  if (wonByPress && rng() < 0.6) {
    const lane: ZoneId[] = rng() < 0.5 ? (rng() < 0.5 ? ['L-A', 'L-M'] as ZoneId[] : ['R-A', 'R-M'] as ZoneId[]) : [rng() < 0.5 ? 'C-M' : 'C-A'];
    return lane[Math.floor(rng() * lane.length)];
  }
  return prof.buildUp > 60 ? (rng() < 0.5 ? 'C-D' : rng() < 0.5 ? 'L-D' : 'R-D') : rng() < 0.4 ? 'C-M' : 'C-D';
}

/** §7.3 — Bölge geçiş düellosu: hücum kanalı - savunma kanalı + taktik eşleşmesi + bağlam + jitter */
function channelAttack(prof: TeamMatchProfile, target: ZoneId): number {
  return laneOf(target) === 'C' ? prof.centralAttack : prof.wideAttack;
}
function channelDefence(prof: TeamMatchProfile, target: ZoneId): number {
  return laneOf(target) === 'C' ? prof.block : prof.block * 0.92; // kenar savunma hafif gevşek
}

/** Aşırı uyan büyümesi (yüksek pres) bedeli: savunma arkası darbe riski */
function highLinePenalty(tactic: TacticPlan): number {
  return tactic.press === 'high' && tactic.defLine === 'high' ? 4 : 0;
}

// ── v0.9.10: bölge → oyuncu havuzları (öncelik sıralı) ────────────────────
const DEF_POOL: Record<string, PositionGroup[]> = {
  D: ['CB', 'DM', 'FB', 'WB'],
  M: ['DM', 'CM', 'CB', 'FB', 'WB'],
  A: ['CB', 'DM', 'CM', 'FB', 'WB'],
};
const ATK_POOL: Record<string, PositionGroup[]> = {
  D: ['DM', 'CB', 'FB', 'WB', 'CM'],
  M: ['CM', 'DM', 'WB', 'AM', 'FB', 'WG'],
  A: ['ST', 'AM', 'WG', 'CM', 'WB', 'FB'],
};
const BAND_ORDER = { D: 0, M: 1, A: 2 } as const;

/** Bounded v4 per-duel probability, not a guarantee that a press produces a shot. */
export function pressRecoveryChance(press: TriState, zone: ZoneId, pressStrength: number, buildUp: number, rawDuel: number): number {
  if (bandOf(zone) === 'A') return 0; // this rule models pressure in the opponent's build-up or midfield
  const base = { low: 0.005, mid: 0.011, high: 0.022 }[press];
  const territory = bandOf(zone) === 'D' ? 1.15 : 0.8;
  const qualityGap = Math.max(-20, Math.min(20, pressStrength - buildUp));
  const contest = Math.max(-20, Math.min(20, -rawDuel));
  return Math.max(0, Math.min(0.06, base * territory * (1 + qualityGap * 0.012 + contest * 0.01)));
}

/** Tactical choice to reset toward a teammate, not a fabricated turnover. */
export function backpassChance(attacking: TacticPlan, defendingPress: TriState): number {
  const base = { safe: 0.14, mid: 0.08, direct: 0.04 }[attacking.passRisk];
  const tempo = { low: 0.02, mid: 0, high: -0.015 }[attacking.tempo];
  const pressure = { low: 0, mid: 0.01, high: 0.02 }[defendingPress];
  return Math.max(0.015, Math.min(0.22, base + tempo + pressure));
}

function laneFit(s: LineupSlot, zone: ZoneId): number {
  const lane = laneOf(zone);
  return ((lane === 'L' && s.player.side === 'L') || (lane === 'R' && s.player.side === 'R') || s.player.side === 'C' || s.player.side === 'ANY') ? 1.05 : 1;
}

/** Bölgedeki en uygun oyuncu — öncelik havuzu + şerit uyumu + etkin güç */
function slotAt(slots: LineupSlot[], zone: ZoneId, pools: Record<string, PositionGroup[]>, rng: () => number): LineupSlot | null {
  const live = slots.filter(isActiveOnPitch);
  const ordered = pools[bandOf(zone)] ?? [];
  const pool: LineupSlot[] = [];
  for (const grp of ordered) for (const s of live) if (s.slotGroup === grp && !pool.includes(s)) pool.push(s);
  if (!pool.length) return null;
  const scored = pool.map((s) => ({ s, k: effective(s) * laneFit(s, zone) * (0.92 + rng() * 0.24) }));
  scored.sort((a, b) => b.k - a.k);
  // teknik üst 2'den rastgele seçim — her zincir aynı oyuncuya kilitlenmesin
  return scored[Math.floor(rng() * Math.min(2, scored.length))].s;
}

/** Savunmacı: bölgede taşıyıcıyı karşılayan presçi/top kapan */
function interceptorAt(defSlots: LineupSlot[] | undefined, zone: ZoneId, carrier: LineupSlot | null, rng: () => number): LineupSlot | null {
  if (!defSlots || !defSlots.length) return null;
  return slotAt(defSlots, zone, DEF_POOL, rng) ?? null;
}

/** Adım niyeti: bant/şerit hareketi + hedef oyuncu + taktik */
function intentOf(fromZone: ZoneId, toZone: ZoneId, receiver: LineupSlot | null, fromGroup: PositionGroup | null, tac: TacticPlan): PassIntent {
  if (fromGroup === 'GK') return 'distribute';
  const fb = bandOf(fromZone), tb = bandOf(toZone);
  const fl = laneOf(fromZone), tl = laneOf(toZone);
  if (fb === tb && fl === tl) return 'carry'; // dripling — top oyuncuda ilerledi
  if (fb === 'M' && tb === 'A' && tl !== 'C') return 'cross';
  if (tb === 'A' && fl !== 'C' && tl === 'C' && fb === 'A') return 'cross';
  if (fb === 'D' && tb === 'A') return 'long';
  const laneJump = Math.abs({ L: 0, C: 1, R: 2 }[fl] - { L: 0, C: 1, R: 2 }[tl]);
  if (laneJump >= 2 || (laneJump === 1 && fb === tb && fromZone.startsWith('C'))) return 'switch';
  if (tb === 'A' && fb === 'M' && tac.passRisk === 'direct') return 'through';
  const order = { D: 0, M: 1, A: 2 } as const;
  if (order[tb] > order[fb] || (tb === fb && fl !== tl && tac.tempo === 'high')) return 'progressive';
  if (order[tb] < order[fb]) return 'backpass';
  return 'short';
}

/**
 * Tek bir possession zinciri üret — v0.9.10: oyuncu-oyuncu pas ağı.
 * MAX_STEPS = 6; her adımda: top kimde → kime/bölgeye → düello (taşıyıcı tek/thk × presçi def/men) → sonuç.
 */
export function runPossession(
  owner: 'home' | 'away',
  startZone: ZoneId,
  attProf: TeamMatchProfile,
  defProf: TeamMatchProfile,
  attTactic: TacticPlan,
  defTactic: TacticPlan,
  attSlots: LineupSlot[],
  defSlots: LineupSlot[] | undefined,
  ctx: PossessionContext
): Possession {
  const rng = ctx.rng;
  let zone = startZone;
  const path: ZoneId[] = [zone];
  const chain: PassStep[] = [];
  const keyPassers: string[] = [];
  let xgPotential = 0;
  let channel: 'wide' | 'central' = laneOf(startZone) === 'C' ? 'central' : 'wide';
  const MAX = 6;

  // Topun ilk sahibi: D bandında kaleci pasla başlayabilir (buildUp güçlüyse %28)
  let holder: LineupSlot | null;
  const gk = attSlots.find((s) => isActiveOnPitch(s) && s.slotGroup === 'GK');
  const recoveryHolder = hasPossessionV4(ctx.ruleset) && ctx.recoveryHolderId
    ? attSlots.find((s) => s.player.id === ctx.recoveryHolderId && isActiveOnPitch(s)) : undefined;
  if (recoveryHolder) {
    holder = recoveryHolder;
  } else if (bandOf(startZone) === 'D' && gk && attProf.buildUp > 58 && rng() < 0.28) {
    holder = gk;
    chain.push({ fromId: gk.player.id, fromName: gk.player.name, fromGroup: 'GK', toId: null, toName: null, toGroup: null, intent: 'distribute', zone: startZone });
  } else {
    holder = bandOf(startZone) === 'A' ? slotAt(attSlots, startZone, ATK_POOL, rng) : slotAt(attSlots, startZone, ATK_POOL, rng);
    if (!holder) holder = attSlots.find(isActiveOnPitch) ?? null;
  }
  const finish = (outcome: Possession['outcome'], steps: number, end: ZoneId, extra?: Partial<Possession>): Possession =>
    ({ owner, start: startZone, path, keyPassers, channel, chain, lastPasser: null, dispossessedBy: null, fouler: null, fouled: null,
       outcome, steps, end, ballHolder: holder, xgPotential, ...extra });

  // No active player means this side cannot build an actor chain or take a shot.
  if (!holder) return finish('turnover', 0, zone);

  // Zaman yönetimi (§11.3): önde + son bölüm (leading narrows risk)
  const leading = owner === 'home' ? ctx.homeScore > ctx.awayScore : ctx.awayScore > ctx.homeScore;
  // Continuity gives a weaker side more genuine possessions than the old
  // independent chains did. Ease its legacy resistance in smoothly instead
  // of applying two full bonuses at a hard ten-point boundary.
  const resilience = hasMatchFlowV6(ctx.ruleset) ? mismatchWeight(defProf.raw.baseQuality - attProf.raw.baseQuality) : 0;
  const underdogBoost = hasMatchFlowV6(ctx.ruleset)
    ? 0.030 * resilience : (attProf.raw.baseQuality < defProf.raw.baseQuality - 10) ? 0.040 : 0;
  if (leading && ctx.minute >= 80 && rng() < 0.45) {
    return finish('time', 1, zone);
  }

  let lastPasser: LineupSlot | null = null;
  const defenceAt = (target: ZoneId) => channelDefence(defProf, target) * (hasMatchFlowV5(ctx.ruleset)
    ? transitionFlankMultiplier(laneOf(target) !== 'C', defTactic.fbAdvanced, !!ctx.counterAttack) : 1);

  for (let step = 0; step < MAX; step++) {
    // Eylem seçimi (§7.1–§7.2)
    const options = forwardNeighbors(zone);
    const targets = options.length ? options : [zone];

    // Hücum yönü tercihi (§5.2 Hücum yönü)
    let target = targets[Math.floor(rng() * targets.length)];
    if (attTactic.direction !== 'balanced' && rng() < 0.35) {
      const pref = attTactic.direction === 'center' ? 'C' : attTactic.direction === 'left' ? 'L' : 'R';
      const prefTargets = targets.filter((o) => laneOf(o) === pref);
      if (prefTargets.length) target = prefTargets[Math.floor(rng() * prefTargets.length)];
    }
    // Kanat planı: kanada aktarım ağırlığı
    if (attTactic.plan === 'kanat' && rng() < 0.3) {
      const wings = targets.filter((o) => laneOf(o) !== 'C');
      if (wings.length) target = wings[Math.floor(rng() * wings.length)];
    }
    // Yukarıya baskın tempo: dripling şansı (aynı bölgede top taşıma)
    if (rng() < (attTactic.tempo === 'high' ? 0.07 : 0.04)) target = zone;
    if (hasPossessionV4(ctx.ruleset)) {
      // One adjacent lower band, only when another active teammate can receive.
      // The historical forward-only target selection above is left untouched.
      const backward = neighbors(zone).filter((candidate) => BAND_ORDER[bandOf(candidate)] < BAND_ORDER[bandOf(zone)]
        && attSlots.some((slot) => isActiveOnPitch(slot) && slot.player.id !== holder?.player.id && ATK_POOL[bandOf(candidate)].includes(slot.slotGroup)));
      if (backward.length && rng() < backpassChance(attTactic, defTactic.press)) target = backward[Math.floor(rng() * backward.length)];
    }
    channel = laneOf(target) === 'C' ? 'central' : 'wide';

    // Pas hedefi (oyuncu) + presçi
    const backpass = hasPossessionV4(ctx.ruleset) && BAND_ORDER[bandOf(target)] < BAND_ORDER[bandOf(zone)];
    const receiverSlots = backpass ? attSlots.filter((slot) => slot.player.id !== holder?.player.id) : attSlots;
    const receiver: LineupSlot | null = target === zone ? holder : slotAt(receiverSlots, target, ATK_POOL, rng) ?? holder;
    const interceptor = interceptorAt(defSlots, target, holder, rng);
    const intent = backpass ? 'backpass' : intentOf(zone, target, receiver, holder?.slotGroup ?? null, attTactic);

    // Düello — v0.9.10: oyuncu kalitesi çekirdeği (taşıyıcı tek/men ve fiz vs presçi def/men)
    const carrierSkill = holder ? (holder.player.ratings.tek * 0.45 + holder.player.ratings.men * 0.3 + holder.player.ratings.fiz * 0.25) * (holder.liveFitness / 100) : 50;
    const pressSkill = interceptor ? (interceptor.player.ratings.def * 0.5 + interceptor.player.ratings.men * 0.3 + interceptor.player.ratings.fiz * 0.2) * (interceptor.liveFitness / 100) : defenceAt(target);
    const aScore = channelAttack(attProf, target) * 0.45 + carrierSkill * 0.75 + (attProf.transition * (bandOf(target) === 'D' ? 0.2 : 0.1));
    const dScore = defenceAt(target) * 0.45 + pressSkill * 0.75 + highLinePenalty(defTactic) * -0.5;
    // Hava (§9.2): yağmurda teknik hata artar
    const weatherPen = ctx.weather === 'yagmur' ? -1.5 : ctx.weather === 'kotuZemin' ? -0.8 : 0;
    // niyet zorluğu: hat kıran paslar daha riskli
    const intentRisk = intent === 'through' ? -1.3 : intent === 'cross' ? -0.7 : intent === 'long' ? -1.1 : intent === 'switch' ? -0.4 : intent === 'progressive' ? 0.7 : intent === 'backpass' ? 1.4 : intent === 'short' ? 0.6 : 0;
    let rawDuel = (aScore - dScore) * 0.505 + intentRisk + weatherPen + (rng() - 0.5) * ctx.jitter;
    // A modest weaker-side resistance leaves upsets possible without turning
    // the quality threshold into a sudden, doubled advantage. Keep every
    // earlier ruleset's calculation and random stream unchanged.
    if (hasMatchFlowV6(ctx.ruleset)) rawDuel += 9 * resilience;
    else if (attProf.raw.baseQuality < defProf.raw.baseQuality - 10) rawDuel += 10.5;
    if (hasPossessionV4(ctx.ruleset) && defSlots?.length && bandOf(zone) !== 'A') {
      // A pressing player must actually be active in a plausible pool for the
      // recovery region. That region is expressed from the winner's perspective.
      const recoveryZone = oppositeZone(zone);
      const eligible = defSlots.some((slot) => isActiveOnPitch(slot) && ATK_POOL[bandOf(recoveryZone)].includes(slot.slotGroup));
      if (eligible && rng() < pressRecoveryChance(defTactic.press, zone, defProf.press, attProf.buildUp, rawDuel)) {
        const presser = slotAt(defSlots, recoveryZone, ATK_POOL, rng);
        if (presser) return finish('dangerous', step + 1, zone, { dispossessedBy: presser });
      }
    }
    // §15.2: güçlü takım uzun vadede üstün kalır ama skor patlaması olmaz — ±8 soft-cap
    const duel = rawDuel >= 0 ? Math.min(8, 8 * (1 - Math.exp(-rawDuel / 8))) : Math.max(-8, -8 * (1 - Math.exp(rawDuel / 8)));

    if (hasMatchFlowV5(ctx.ruleset) && interceptor && rng() < foulChance(defTactic.press, rawDuel, ctx.weather)) {
      return finish('foul', step + 1, zone, { fouler: interceptor, fouled: holder });
    }
    if (duel < -8) {
      // Historical branch: retain it and its RNG exactly for old replays.
      if (rng() < 0.2 + Math.max(0, defProf.transition - 60) * 0.004) {
        return finish('dangerous', step + 1, zone, { dispossessedBy: interceptor, xgPotential: 0.05 });
      }
      return finish('turnover', step + 1, zone, { dispossessedBy: interceptor });
    }
    if (duel < -2) return finish('turnover', step + 1, zone, { dispossessedBy: interceptor });
    if (!hasMatchFlowV5(ctx.ruleset) && duel < -1.4) { // historical narrow foul interval
      if (rng() < 0.35) return finish('foul', step + 1, zone, { fouler: interceptor, fouled: holder, xgPotential: 0.012 });
    }
    if (duel < 0) {
      // v5 has already resolved a foul against the actual defender above.
      if (!hasMatchFlowV5(ctx.ruleset) && rng() < 0.25) return finish('foul', step + 1, zone, { fouler: interceptor, fouled: holder });
      return finish('recycle', step + 1, zone);
    }

    // Başarılı adım — top oyuncu değiştirdi
    const prevHolder = holder;
    zone = target;
    path.push(zone);
    if (receiver && receiver !== holder) { holder = receiver; lastPasser = prevHolder; }
    chain.push({
      fromId: prevHolder?.player.id ?? '', fromName: prevHolder?.player.name ?? '?', fromGroup: prevHolder?.slotGroup ?? 'CM',
      toId: receiver?.player.id ?? null, toName: receiver?.player.name ?? null, toGroup: receiver?.slotGroup ?? null,
      intent, zone,
    });
    if (receiver && (intent === 'progressive' || intent === 'through' || intent === 'switch' || intent === 'cross' || intent === 'long')) {
      keyPassers.push(receiver.player.id);
    }

    // Ceza sahası girişi/şut fırsatı (§8.1)
    const inBox = bandOf(zone) === 'A';
    const shotPull =
      (inBox ? 0.05 : bandOf(zone) === 'M' ? 0.004 : 0.0012) +
      (attTactic.passRisk === 'direct' ? 0.006 : 0) +
      (ctx.minute >= 75 && !leading ? 0.012 : 0) +     // risk arttırımı (§11.3)
      Math.tanh((channelAttack(attProf, zone) - defenceAt(zone)) / 12) * 0.018;
    // A reset pass spends one of the same six actions, so v4 modestly raises
    // shot intent and its per-action cap to offset fewer forward-only chains.
    // The actual shot probabilities and goal outcomes are not post-edited.
    const shotIntent = hasPossessionV4(ctx.ruleset) ? 1.2 : 1;
    const cap = hasMatchFlowV6(ctx.ruleset)
      ? shotIntentCap(attProf.raw.baseQuality - defProf.raw.baseQuality)
      : (attProf.raw.baseQuality > defProf.raw.baseQuality + 10 ? 0.055 : 0.078);
    const shotChanceCap = cap * shotIntent;
    const cappedPull = Math.max(0, Math.min(shotChanceCap, (shotPull + underdogBoost) * ctx.goalPaceMul * 1.2 * shotIntent));
    if (rng() < cappedPull) {
      // Şut: top KİMDEYSE o vurur (v0.9.10 top-oyuncu ayrımı); uygun değilse esnek havuza düş
      const shooter = holder && ['ST', 'AM', 'WG', 'CM', 'DM', 'WB', 'FB', 'CB'].includes(holder.slotGroup) ? holder : pickSlot(attSlots, zone, true);
      const shooterEff = shooter ? effective(shooter) : 50;
      xgPotential = qualityToXG(attProf.finalThird, defProf.block, defProf.keeper, shooterEff, attProf.raw.baseQuality - defProf.raw.baseQuality, zone, rng);
      // QA-DENGE (v0.4.4): düşük-kalite maçlarda alt-lig kaos payı — zayıf hücumlar gerçek hayatta daha
      // rastgele/kaotik pozisyonlar üretir; zirve kalitesinde (~70+) çarpan ≈1.0, kök kalitesinde (~50) ×~1.45
      xgPotential *= 1 + Math.max(0, (64 - (attProf.finalThird + shooterEff) / 2) * 0.032);
      // büyük güç farkında xG tavanı: tek şut 0.48'i geçmez (§8.2 büyük bir bir bandı)
      xgPotential = Math.min(0.48, xgPotential);
      return finish('shot', step + 1, zone, { ballHolder: shooter, lastPasser });
    }
    xgPotential += Math.max(0, duel) * 0.004;
  }
  xgPotential = xgPotential * 0.4;
  if (hasMatchFlowV5(ctx.ruleset)) {
    // The six recorded actions all succeeded. Resolve a separate final duel
    // against an actual active defender, rather than attributing a random
    // terminal turnover to a player chosen later by the presentation layer.
    const challenger = interceptorAt(defSlots, zone, holder, rng);
    if (challenger && holder) {
      const carrierSkill = (holder.player.ratings.tek * 0.45 + holder.player.ratings.men * 0.3 + holder.player.ratings.fiz * 0.25) * holder.liveFitness / 100;
      const defenderSkill = (challenger.player.ratings.def * 0.5 + challenger.player.ratings.men * 0.3 + challenger.player.ratings.fiz * 0.2) * challenger.liveFitness / 100;
      const winChance = Math.max(0.28, Math.min(0.72, 0.5 + (defenderSkill - carrierSkill) * 0.006));
      if (rng() < winChance) return finish('turnover', MAX, zone, { lastPasser, dispossessedBy: challenger });
    }
    // No defender or a failed challenge: the existing holder retains the ball.
    return finish('recycle', MAX, zone, { lastPasser });
  }
  // Earlier rules keep their original random terminal result and RNG stream.
  return finish(rng() < 0.5 ? 'recycle' : 'turnover', MAX, zone, { lastPasser });
}

/** Zincirde eylem gerçekleştiren oyuncu: bölge hedefli en uygun slot (şut yedeği için korunuyor) */
export function pickSlot(slots: LineupSlot[], zone: ZoneId, shooterBias = false): LineupSlot | null {
  const inAttack = bandOf(zone) === 'A';
  const pool = inAttack
    ? slots.filter((s) => isActiveOnPitch(s) && ['ST', 'AM', 'WG'].includes(s.slotGroup))
    : bandOf(zone) === 'M'
      ? slots.filter((s) => isActiveOnPitch(s) && ['DM', 'CM', 'AM', 'WB', 'FB'].includes(s.slotGroup))
      : slots.filter((s) => isActiveOnPitch(s) && ['CB', 'FB', 'WB', 'DM'].includes(s.slotGroup));
  if (!pool.length) return null;
  const sorted = [...pool].sort((a, b) =>
    (shooterBias ? b.player.ratings.att - a.player.ratings.att : effective(b) * laneFit(b, zone) - effective(a) * laneFit(a, zone)));
  return sorted[0];
}

/**
 * A big quality advantage creates opportunities, not an automatic one-on-one on
 * every shot. In extreme mismatches the defending team can still close space,
 * especially when the shot starts far from its goal. This depends on the live
 * team profiles and shot zone, never on the score or on the number of goals.
 */
export function clearChanceRetention(qualityAdvantage: number, zone: ZoneId): number {
  const mismatch = Math.max(0, Math.min(1, (qualityAdvantage - 10) / 18));
  const resistance = bandOf(zone) === 'A' ? 0.60 : bandOf(zone) === 'M' ? 0.75 : 0.90;
  return 1 - mismatch * resistance;
}

/** §8.2 — kalite ve savunma konumu → xG bandı */
function qualityToXG(finalThird: number, block: number, keeper: number, shooterEff: number, qualityAdvantage: number, zone: ZoneId, rng: () => number): number {
  const q = (finalThird + shooterEff) / 2 - (block * 0.5 + keeper * 0.4);
  if (q > 24) {
    const retention = clearChanceRetention(qualityAdvantage, zone);
    // With no extreme mismatch, preserve the established chance distribution and RNG stream.
    if (retention === 1 || rng() < retention) return 0.30 + rng() * 0.18;
    // A closed-down attempt is less dangerous the further it is from goal.
    const band = bandOf(zone);
    return band === 'A' ? 0.14 + rng() * 0.11 : band === 'M' ? 0.09 + rng() * 0.10 : 0.04 + rng() * 0.08;
  }
  if (rng() < 0.04) return 0.30 + rng() * 0.18; // rare one-on-one for either side
  if (q > 16) return 0.16 + rng() * 0.14;  // ceza sahası neti
  if (q > 9)  return 0.07 + rng() * 0.09;  // orta sonrası
  if (q > 3)  return 0.03 + rng() * 0.05;  // ceza yayı
  return 0.01 + rng() * 0.03;              // uzaktan baskılı
}
