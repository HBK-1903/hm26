// HM26 — Taktik ekranı (Tur 147 yeniden tasarım). Etkileşim kuralları (yuva takası, yedek onayı,
// mevki uyarıları, kulübe sheet'i, maç yedek seçimi) eski sürümle aynıdır ve testler bunlara dayanır.
// Yeni: yardımcı antrenörün önerdiği 11 saha üzerinde görülebilir ve tek dokunuşla uygulanabilir;
// seçilen yuva için mevcut oyuncu, öneri ve gerekçeler yan panelde gösterilir.
import React, { useEffect, useMemo, useState } from 'react';
import { useGame } from '../store/game';
import { Card, Btn, Badge, Sheet, Seg } from '../components/ui/kit';
import { GameIcon } from '../components/icons';
import { FORMATIONS, GAME_PLANS, PLAN_SLOTS } from '../data/meta';
import { autoLineup, FORMATION_SLOTS } from '../engine/profiles';
import { boardToEngine, engineSlotForBoard, engineToBoard } from '../engine/lineupOrder';
import { positionMod } from '../engine/ratings';
import { canSlotGroup, cohesionEffectPct, cohesionFactor, fitnessRing, tacticalFamiliarity } from '../engine/tacticsStudio';
import { ASSISTANT_BENCH_SIZE, assistantBoardIds, assistantLineup, differingEngineSlots, starterOffersForBench } from '../engine/assistantCoach';
import { Formation, Player } from '../types';
import { positionLabel, positionShortLabel, tacticalSlotLabel, type TacticalSlotGroup } from '../data/positionLabels';
import { ATTACK_DIRECTION_LABELS, DEFENSIVE_LINE_LABELS, gamePlanLabel, MIDFIELD_LINE_LABELS, PASS_RISK_LABELS, STRIKER_SUPPORT_LABELS, TEMPO_LABELS, TRI_STATE_LABELS } from '../data/tacticLabels';

// Saha koordinatları (formasyon bazlı; yüzde) — §9.1 taban
const SHAPE: Record<Formation, { guide: string; slots: { x: number; y: number; group: TacticalSlotGroup }[] }> = {
  '4-3-3': { guide: '4-3-3', slots: [{ x: 50, y: 90, group: 'GK' }, { x: 12, y: 74, group: 'FB/WB' }, { x: 33, y: 76, group: 'CB' }, { x: 67, y: 76, group: 'CB' }, { x: 88, y: 74, group: 'FB/WB' }, { x: 25, y: 50, group: 'CM' }, { x: 50, y: 55, group: 'DM/CM' }, { x: 75, y: 50, group: 'CM' }, { x: 15, y: 24, group: 'WG' }, { x: 50, y: 18, group: 'ST' }, { x: 85, y: 24, group: 'WG' }] },
  '4-2-3-1': { guide: '4-2-3-1', slots: [{ x: 50, y: 90, group: 'GK' }, { x: 12, y: 74, group: 'FB/WB' }, { x: 33, y: 76, group: 'CB' }, { x: 67, y: 76, group: 'CB' }, { x: 88, y: 74, group: 'FB/WB' }, { x: 36, y: 56, group: 'DM/CM' }, { x: 64, y: 56, group: 'DM/CM' }, { x: 15, y: 34, group: 'WG/AM' }, { x: 50, y: 36, group: 'AM' }, { x: 85, y: 34, group: 'WG/AM' }, { x: 50, y: 14, group: 'ST' }] },
  '4-4-2': { guide: '4-4-2', slots: [{ x: 50, y: 90, group: 'GK' }, { x: 12, y: 74, group: 'FB/WB' }, { x: 33, y: 76, group: 'CB' }, { x: 67, y: 76, group: 'CB' }, { x: 88, y: 74, group: 'FB/WB' }, { x: 14, y: 48, group: 'WG/CM' }, { x: 38, y: 52, group: 'CM' }, { x: 62, y: 52, group: 'CM' }, { x: 86, y: 48, group: 'WG/CM' }, { x: 35, y: 18, group: 'ST' }, { x: 65, y: 18, group: 'ST' }] },
  '4-1-4-1': { guide: '4-1-4-1', slots: [{ x: 50, y: 90, group: 'GK' }, { x: 12, y: 74, group: 'FB/WB' }, { x: 33, y: 76, group: 'CB' }, { x: 67, y: 76, group: 'CB' }, { x: 88, y: 74, group: 'FB/WB' }, { x: 50, y: 62, group: 'DM' }, { x: 15, y: 42, group: 'WG/CM' }, { x: 38, y: 46, group: 'CM' }, { x: 62, y: 46, group: 'CM' }, { x: 85, y: 42, group: 'WG/CM' }, { x: 50, y: 15, group: 'ST' }] },
  '3-5-2': { guide: '3-5-2', slots: [{ x: 50, y: 90, group: 'GK' }, { x: 25, y: 76, group: 'CB' }, { x: 50, y: 78, group: 'CB' }, { x: 75, y: 76, group: 'CB' }, { x: 8, y: 50, group: 'WB' }, { x: 30, y: 54, group: 'CM' }, { x: 50, y: 58, group: 'DM/CM' }, { x: 70, y: 54, group: 'CM' }, { x: 92, y: 50, group: 'WB' }, { x: 38, y: 18, group: 'ST' }, { x: 62, y: 18, group: 'ST' }] },
  '5-3-2': { guide: '5-3-2', slots: [{ x: 50, y: 90, group: 'GK' }, { x: 10, y: 76, group: 'FB/WB' }, { x: 30, y: 80, group: 'CB' }, { x: 50, y: 82, group: 'CB' }, { x: 70, y: 80, group: 'CB' }, { x: 90, y: 76, group: 'FB/WB' }, { x: 30, y: 52, group: 'CM' }, { x: 50, y: 56, group: 'DM/CM' }, { x: 70, y: 52, group: 'CM' }, { x: 40, y: 18, group: 'ST' }, { x: 60, y: 18, group: 'ST' }] },
};

type PitchSource = 'mine' | 'assistant';
type Tab = 'formation' | 'plan' | 'instr';

const lineOf = (y: number): string => (y >= 85 ? 'Kale' : y >= 65 ? 'Savunma' : y >= 40 ? 'Orta saha' : 'Hücum');
const avg = (values: number[]): number => (values.length ? Math.round(values.reduce((a, b) => a + b, 0) / values.length) : 0);

export const TacticsScreen: React.FC<{ pendingXI?: Player | null; onClearXI?: () => void; initialPlanIdx?: number; onPlanChange?: (index: number) => void; initialDrawer?: 'setpieces' }> = ({ pendingXI, onClearXI, initialPlanIdx = 0, onPlanChange, initialDrawer }) => {
  const g = useGame();
  // İlk maç rehberi: taktik ekranı açılınca adım bir kez işaretlenir.
  useEffect(() => {
    if (!g.career.onboarding?.tacticsReviewed) g.setCareer((c) => ({ ...c, onboarding: { ...c.onboarding, tacticsReviewed: true } }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // The match-prep desk starts on the selected match plan, not always slot 1.
  const [planIdx, setPlanIdx] = useState(() => Math.max(0, Math.min(g.tactics.length - 1, initialPlanIdx)));
  const plan = g.tactics[planIdx];
  const [tab, setTab] = useState<Tab>('formation');
  const [drawer, setDrawer] = useState<'setpieces' | 'roster' | 'bench' | null>(null);
  // Open the nested sheet after its parent desk has registered its focus trap.
  useEffect(() => { if (initialDrawer) setDrawer(initialDrawer); }, [initialDrawer]);
  const [benchDraft, setBenchDraft] = useState<string[]>([]);
  const [editName, setEditName] = useState(false);
  const [availabilityWarning, setAvailabilityWarning] = useState<string | null>(null);
  const [pitchSource, setPitchSource] = useState<PitchSource>('mine');
  const riskSet = useMemo(() => new Set(g.riskPlayIds ?? []), [g.riskPlayIds]);
  const xi = useMemo(() => autoLineup(
    g.mySquad, plan.formation,
    plan.customLineup?.length === 11 ? boardToEngine(plan.formation, plan.customLineup) : undefined,
    riskSet, plan.customBench,
  ), [g.mySquad, plan.formation, plan.customLineup, plan.customBench, riskSet]);
  const [slotPick, setSlotPick] = useState<number | null>(null); // FAZ 2: dokunulan saha yuvası
  // v0.9.4 G2-açıklama: uyumsuz hedefe iki aşamalı onay (ilk dokun uyarı/bilgi, ikinci dokun işlemi uygular)
  const [arm, setArm] = useState<string | null>(null);
  // v0.9.5: yedek kartlar da her zaman tıklanabilir — önce yedeğe dokun, sonra uyumlu yuvaya dokun (kulübeden-sahaya akışı)
  const [benchPick, setBenchPick] = useState<string | null>(null);

  // Use the engine's actual selection in board order, including replacements for
  // sold, duplicate, injured or suspended IDs in older manual lineups.
  const lineupIds = useMemo(() => engineToBoard(plan.formation, xi.slots.map((slot) => slot.player.id)), [xi, plan.formation]);
  const boardSlotGroups = useMemo(() => engineToBoard(plan.formation, FORMATION_SLOTS[plan.formation]), [plan.formation]);
  const lineup = lineupIds.map((id) => g.mySquad.find((p) => p.id === id) ?? null);
  const benchAll = useMemo(() => {
    const seen = new Set(lineupIds.filter(Boolean) as string[]);
    return g.mySquad.filter((player) => {
      if (seen.has(player.id)) return false;
      seen.add(player.id);
      return true;
    }).sort((a, b) => b.ratings.gen - a.ratings.gen);
  }, [g.mySquad, lineupIds]);
  // Saved bench preferences come first, but never hide the rest of the squad or
  // duplicate a player already on the board (old saves can contain stale IDs).
  const benchById = new Map(benchAll.map((player) => [player.id, player]));
  const preferred = [...new Set(plan.customBench ?? [])].flatMap((id) => {
    const player = benchById.get(id);
    return player ? [player] : [];
  });
  const preferredIds = new Set(preferred.map((player) => player.id));
  const bench = [...preferred, ...benchAll.filter((player) => !preferredIds.has(player.id))];
  const matchBenchIds = new Set(xi.bench.map((player) => player.id));
  const forcedIds = new Set((plan.customLineup?.length === 11 ? plan.customLineup : []).filter((id): id is string => !!id));
  // Match the engine's eligibility exactly, including approved injury risks and
  // low-fitness players explicitly forced in an old manual lineup.
  const benchEligible = (player: Player) => player.suspendedMatches <= 0
    && (player.injuredDays <= 0 || !!g.riskPlayIds?.includes(player.id))
    && (player.fitness >= 40 || forcedIds.has(player.id));
  const benchLimit = Math.min(ASSISTANT_BENCH_SIZE, benchAll.filter(benchEligible).length);
  const openBenchSelection = () => {
    setBenchDraft(xi.bench.map((player) => player.id));
    setDrawer('bench');
  };

  // Yardımcı antrenör önerisi: motor 11'i ve yedekleri, mevcut maç verisiyle birlikte hesaplanır.
  const assistant = useMemo(() => assistantLineup({
    squad: g.mySquad, formation: plan.formation, riskIds: riskSet, reports: g.matchReports ?? [],
  }), [g.mySquad, plan.formation, riskSet, g.matchReports]);
  const assistantIds = useMemo(() => assistantBoardIds(assistant), [assistant]);
  const assistantBenchIds = useMemo(() => assistant.bench.map((b) => b.playerId), [assistant]);
  const assistantBench = useMemo(() => new Set(assistantBenchIds), [assistantBenchIds]);
  const assistantReasons = useMemo(() => new Map(assistant.xi.map((p) => [p.playerId, p.reasons])), [assistant]);
  const diffBoardSlots = useMemo(() => differingEngineSlots(assistantIds, lineupIds), [assistantIds, lineupIds]);
  const sameAsCurrent = diffBoardSlots.length === 0 && assistantBenchIds.every((id, i) => plan.customBench?.[i] === id) && (plan.customBench?.length ?? 0) === assistantBenchIds.length;
  const assistantPlayers = assistantIds.map((id) => (id ? g.mySquad.find((p) => p.id === id) ?? null : null));

  const swapSlot = (slotIdx: number, newId: string) => {
    const next11 = [...lineupIds];
    const old = next11[slotIdx];
    const inIdx = next11.indexOf(newId);
    next11[slotIdx] = newId;
    // Find the previous slot before replacing it, otherwise an earlier target creates a duplicate.
    if (inIdx !== -1 && inIdx !== slotIdx) next11[inIdx] = old;
    // Do not discard a manually chosen match bench when the XI changes. If a
    // selected substitute goes on, the displaced starter takes that place.
    const nextBench = plan.customBench && [...new Set(plan.customBench
      .map((id) => id === newId ? old : id)
      .filter((id): id is string => !!id && !next11.includes(id)))].slice(0, ASSISTANT_BENCH_SIZE);
    setPlan({ customLineup: next11, ...(plan.customBench ? { customBench: nextBench } : {}) });
    setSlotPick(null);
    setBenchPick(null);
  };

  // Dalga 9: 11 içi yer değiştirme — seçili yuvadaki oyuncu ile dokunulan yuva takaslanır
  const swapXI = (a: number, b: number) => {
    if (a === b) return;
    const next11 = [...lineupIds];
    [next11[a], next11[b]] = [next11[b], next11[a]];
    setPlan({ customLineup: next11 });
    setSlotPick(null);
    setBenchPick(null);
  };

  const unavailable = (player: Player): string | null => player.suspendedMatches > 0
    ? `${player.name} cezalı olduğu için maçta oynayamaz.`
    : player.injuredDays > 0 && !g.riskPlayIds?.includes(player.id)
      ? `${player.name} sakat. Maç hazırlığında iğne onayı verilmeden oynayamaz.`
      : null;

  // Jr-09/QA: uyumlu yuva parlatması — saf kural engine/tacticsStudio'da (QA ile ortak)
  const canSlot = (slotGroup: string, p: Player): boolean => canSlotGroup(slotGroup, p);
  // Yedek seçiliyken ilk 11'den çıkabilecek adaylar (yardımcı antrenör puanıyla, en fazla 3).
  const benchPicked = benchPick ? benchAll.find((b) => b.id === benchPick) ?? null : null;
  const starterOffers = useMemo(() => (benchPicked && !pendingXI ? starterOffersForBench({
    bench: benchPicked,
    // Motor yuvası (puanlama) ile tahta yuvası (mevki uyumu) birlikte kontrol edilir; böylece önerilen oyuncuya dokununca ek onay çıkmaz.
    starters: lineup.flatMap((p, i) => (p && canSlot(SHAPE[plan.formation].slots[i].group, benchPicked)
      ? [{ index: i, player: p, slotGroup: FORMATION_SLOTS[plan.formation][engineSlotForBoard(plan.formation, i)] }] : [])),
    reports: g.matchReports ?? [],
  }) : []), [benchPicked, pendingXI, lineup, plan.formation, g.matchReports]);
  const reduceMotion = !!g.career.settings.reduceMotion;
  const familiarity = tacticalFamiliarity(plan);
  const cohesionPct = cohesionEffectPct(plan);
  const cohesionTitle = cohesionFactor(plan) === 1
    ? 'maç etkisi: nötr (bu planla henüz maç oynanmadı veya uyum %80’de)'
    : `maç etkisi: pas/top kontrolü kanalları ${cohesionPct}%`;

  // v0.9.4: yuvanın MOTOR mevki grubu (FORMATION_SLOTS) üzerinden gerçek güç cezası yüzdesi
  const penaltyOf = (slotIdx: number, p: Player): number => {
    const g0 = FORMATION_SLOTS[plan.formation]?.[engineSlotForBoard(plan.formation, slotIdx)];
    if (!g0) return 7;
    return Math.round((1 - positionMod(p, g0)) * 100);
  };

  // recordUndo: İlk Maç Planı'nda ilk lig maçından önceki değişiklik aynı gün geri alınabilir.
  const setPlan = (patch: Partial<typeof plan>) => g.updateTactic(planIdx, { ...plan, ...patch }, { recordUndo: true });

  const clearSelection = () => { setArm(null); setSlotPick(null); setBenchPick(null); setAvailabilityWarning(null); };

  const onSlotTap = (i: number) => {
    // Jr-09/QA: Kadro'dan "İlk 11'e Al" ile gelen oyuncu doğrudan dokunulan yuvaya yerleşir
    if (pendingXI) {
      const reason = unavailable(pendingXI);
      if (reason) { setAvailabilityWarning(reason); return; }
      setAvailabilityWarning(null);
      // v0.9.4: uyumsuz hedef → önce açıklama, tekrar dokun onaylama
      if (!canSlot(SHAPE[plan.formation].slots[i].group, pendingXI)) {
        const key = `pend:${i}`;
        if (arm !== key) { setArm(key); return; }
      }
      setArm(null);
      swapSlot(i, pendingXI.id);
      onClearXI?.();
      return;
    }
    // v0.9.5: önce yedek seçildiyse dokunulan yuvaya sahaya alınır (uyumsuzsal gerçek ceza %si + iki aşamalı onay)
    if (benchPick) {
      const bp = benchAll.find((b) => b.id === benchPick);
      if (!bp) { setBenchPick(null); setArm(null); return; }
      const reason = unavailable(bp);
      if (reason) { setAvailabilityWarning(reason); return; }
      setAvailabilityWarning(null);
      if (!canSlot(SHAPE[plan.formation].slots[i].group, bp)) {
        const key = `bp:${benchPick}:${i}`;
        if (arm !== key) { setArm(key); return; }
      }
      setArm(null);
      swapSlot(i, benchPick);
      return;
    }
    setArm(null);
    if (slotPick === null || slotPick === i) { setSlotPick(slotPick === i ? null : i); return; }
    swapXI(slotPick, i);
  };

  const onBenchTap = (player: Player, fromRoster = false) => {
    if (pendingXI) return;
    const reason = unavailable(player);
    if (reason) { setAvailabilityWarning(reason); return; }
    setAvailabilityWarning(null);
    if (slotPick === null) {
      setArm(null);
      setBenchPick(benchPick === player.id ? null : player.id);
      if (fromRoster) setDrawer(null);
      return;
    }
    const group = SHAPE[plan.formation].slots[slotPick]?.group ?? 'GK';
    if (!canSlot(group, player)) {
      const key = `bench:${player.id}`;
      if (arm !== key) { setArm(key); return; }
    }
    setArm(null);
    swapSlot(slotPick, player.id);
    if (fromRoster) setDrawer(null);
  };

  // Yardımcı öneriyi tek tek uygulamak: önerilen oyuncu ilgili yuvaya aynı onay akışıyla gelir.
  const applyAssistantSlot = (slotIdx: number) => {
    const id = assistantIds[slotIdx];
    const player = id ? g.mySquad.find((p) => p.id === id) : undefined;
    if (!player || lineupIds[slotIdx] === player.id) return;
    const reason = unavailable(player);
    if (reason) { setAvailabilityWarning(reason); return; }
    setAvailabilityWarning(null);
    setSlotPick(null);
    setBenchPick(null);
    swapSlot(slotIdx, player.id);
  };

  // Tüm öneriyi (11 + yedek) tek adımda kadroya yazar; manuel dizilim olarak kaydedilir ve geri alınabilir.
  const applyAssistant = () => {
    clearSelection();
    setPlan({ customLineup: assistantIds, customBench: assistantBenchIds.slice(0, ASSISTANT_BENCH_SIZE) });
    setPitchSource('mine');
  };

  const rosterWarning = slotPick !== null && arm?.startsWith('bench:')
    ? benchAll.find((player) => player.id === arm.slice(6))
    : undefined;

  // Özet: seçili 11 üzerinden tek bakışta okunan göstergeler.
  const summary = useMemo(() => {
    const starters = lineup.filter((p): p is Player => !!p);
    const outOfPosition = lineup.filter((p, i) => p && !canSlot(boardSlotGroups[i] ?? 'GK', p)).length;
    return {
      gen: avg(starters.map((p) => p.ratings.gen)),
      fitness: avg(starters.map((p) => p.fitness)),
      outOfPosition,
      tired: starters.filter((p) => p.fitness < 60).length,
      riskApproved: starters.filter((p) => p.injuredDays > 0).length,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lineup, boardSlotGroups]);

  const selectedBoardGroup = slotPick !== null ? SHAPE[plan.formation].slots[slotPick]?.group ?? null : null;
  const selectedPlayer = slotPick !== null ? lineup[slotPick] ?? null : null;

  return (
    <div className="h-full flex flex-col">
      {/* Üst bant: başlık, diziliş, plan şeridi, uyum */}
      <div className="px-4 pt-4 pb-2 shrink-0">
        <div className="flex items-start justify-between mb-2.5 gap-2">
          <div className="min-w-0">
            <h1 className="text-primary font-bold text-[22px] tracking-tight leading-none mb-1">Taktik</h1>
            <p className="text-muted text-[11px] truncate">{g.myClub.name}</p>
          </div>
          <button onClick={() => setTab('formation')} className="shrink-0 min-h-[44px] px-3 rounded-lg text-[11px] font-bold border border-line bg-surface text-primary flex items-center gap-1.5" aria-label={`Dizilişi değiştir, mevcut ${plan.formation}`}>
            <span className="num">{plan.formation}</span>
            <span className="w-4 h-4 inline-block text-muted"><GameIcon id={('settings') as string} className="w-full h-full" /></span>
          </button>
        </div>
        <div className="flex flex-wrap gap-1.5" aria-label="Taktik planları">
          {g.tactics.map((_, i) => (
            <button key={i} aria-pressed={i === planIdx} onClick={() => { clearSelection(); setPlanIdx(i); onPlanChange?.(i); }} className={`shrink-0 min-h-[44px] px-3 rounded-lg text-[11px] font-bold border ${i === planIdx ? 'text-amber border-amber/60 bg-amber/10' : 'text-muted border-line bg-surface'}`}>
              {PLAN_SLOTS[i]}
            </button>
          ))}
        </div>
        <div className="flex items-center justify-between mt-2 gap-2">
          {editName ? (
            <input autoFocus value={plan.name} onChange={(e) => setPlan({ name: e.target.value || plan.name })} onBlur={() => setEditName(false)} className="bg-base border border-line rounded-lg px-2 py-1 text-[12px] text-primary w-36" />
          ) : (
            <button onClick={() => setEditName(true)} className="text-muted text-[10px] min-h-[44px] text-left min-w-0 truncate">{slotPick === null ? <>{plan.name} ✎ · dokunarak düzenle</> : 'Bir oyuncu daha seç: yer değiştir'}</button>
          )}
          <span className="flex items-center gap-2 shrink-0">
            <span
              className="flex items-center gap-1 rounded-full border px-2 py-1"
              style={{ borderColor: familiarity.percent >= 85 ? 'rgba(74,222,128,.55)' : familiarity.percent >= 70 ? 'rgba(243,198,78,.55)' : 'rgba(239,68,68,.55)' }}
              title={`${familiarity.fresh ? `Yeni ${plan.formation} dizilişi — ilk ${3 - familiarity.matches} maç alışma dönemi` : `${plan.formation} formasyonunda ${familiarity.matches} maç`} · ${cohesionTitle}`}
              data-cohesion-chip
            >
              <span className="text-[11px] text-amber" aria-hidden="true">★</span>
              <span className="num text-[11px] font-extrabold text-primary">%{familiarity.percent}</span>
              <span className="text-[9px] text-muted font-semibold">uyum</span>
              {cohesionPct && <span className={`num text-[9.5px] font-extrabold ${cohesionPct.startsWith('+') ? 'text-ok' : 'text-danger'}`}>{cohesionPct}%</span>}
            </span>
            {plan.customLineup && <span className="text-[9px] text-muted border border-line rounded px-1.5 py-0.5">Manuel dizilim</span>}
            {plan.customLineup && <button type="button" onClick={() => { clearSelection(); setPlan({ customLineup: undefined }); }} className="text-amber text-[10.5px] font-bold min-h-[44px] underline underline-offset-2">Otomatik 11</button>}
          </span>
        </div>
        {familiarity.fresh && (
          <p className="text-warn text-[10px] mt-1.5 leading-snug">Yeni {plan.formation} dizilişi: takımın alışması için {3 - familiarity.matches} maç daha var; uyum maç oynadıkça %99’a tırmanır.</p>
        )}
      </div>

      <div className="flex-1 overflow-y-auto no-scrollbar px-4 pt-1 pb-6 space-y-3">
        {availabilityWarning && drawer !== 'roster' && <div role="alert" className="bg-warn/10 border border-warn/40 rounded-lg px-3 py-2 text-[12px] text-warn">{availabilityWarning}</div>}
        {pendingXI && (
          <div className="flex items-center justify-between gap-2 bg-ok/10 border border-ok/40 rounded-lg px-2.5 py-1.5 text-[11.5px] text-ok font-semibold m26-in">
            <span>Sahaya al: <b>{pendingXI.name}</b> — uygun yuvalar yeşil parlıyor, birine dokun.</span>
            <button className="min-w-[44px] min-h-[44px] text-danger font-bold shrink-0" onClick={() => { setArm(null); setAvailabilityWarning(null); onClearXI?.(); }} aria-label="İlk 11 atamasını iptal et">✕</button>
          </div>
        )}
        {/* v0.9.4 G2: uyumsuz atama açıklamaları */}
        {pendingXI && arm?.startsWith('pend:') && (() => {
          const i = +arm.slice(5);
          const sg = SHAPE[plan.formation].slots[i]?.group ?? '?';
          return (
            <div className="flex items-start gap-2 bg-warn/10 border border-warn/40 rounded-lg px-2.5 py-2 text-[12px] text-warn font-medium m26-in" role="alert">
              <GameIcon id="info" className="shrink-0 mt-px w-4 h-4" />
              <span><b>{pendingXI.name}</b>'in doğal mevkisi <b>{positionLabel(pendingXI.group)}</b>; {i + 1}. saha yuvası <b>{tacticalSlotLabel(sg)}</b> kabul ediyor. Maç motoru bu uyumsuzluk için gücünü yaklaşık <b>%{penaltyOf(i, pendingXI)}</b> düşürür. Yine de seçmek için aynı yuvaya tekrar dokun.</span>
            </div>
          );
        })()}
        {!pendingXI && slotPick !== null && lineup[slotPick] && !canSlot(SHAPE[plan.formation].slots[slotPick].group, lineup[slotPick]!) && (
          <div className="flex items-start gap-2 bg-warn/10 border border-warn/40 rounded-lg px-2.5 py-2 text-[12px] text-warn font-medium m26-in" role="alert">
            <GameIcon id="info" className="shrink-0 mt-px w-4 h-4" />
            <span><b>{lineup[slotPick]!.name}</b>'in doğal mevkisi <b>{positionLabel(lineup[slotPick]!.group)}</b>; bu formasyondaki saha görevi <b>{positionLabel(boardSlotGroups[slotPick] ?? 'GK')}</b> ({tacticalSlotLabel(SHAPE[plan.formation].slots[slotPick].group)}) olarak sahada. Mevki uyumsuzluğu gücünü yaklaşık <b>%{penaltyOf(slotPick, lineup[slotPick]!)}</b> düşürür.</span>
          </div>
        )}
        {!pendingXI && arm?.startsWith('bp:') && (() => {
          const parts = arm.split(':');
          const bp = benchAll.find((x) => x.id === parts[1]);
          const i = +parts[2];
          if (!bp) return null;
          const sg = SHAPE[plan.formation].slots[i]?.group ?? '?';
          return (
            <div className="flex items-start gap-2 bg-warn/10 border border-warn/40 rounded-lg px-2.5 py-2 text-[12px] text-warn font-medium m26-in" role="alert">
              <GameIcon id="info" className="shrink-0 mt-px w-4 h-4" />
              <span><b>{bp.name}</b>'in doğal mevkisi <b>{positionLabel(bp.group)}</b>; {i + 1}. saha yuvası <b>{tacticalSlotLabel(sg)}</b> kabul ediyor. Bu uyumsuzluk gücünü yaklaşık <b>%{penaltyOf(i, bp)}</b> düşürür. Yine de seçmek için aynı yuvaya tekrar dokun.</span>
            </div>
          );
        })()}
        {!pendingXI && slotPick !== null && arm?.startsWith('bench:') && (() => {
          const pid = arm.slice(6);
          const bp = benchAll.find((x) => x.id === pid);
          if (!bp) return null;
          return (
            <div className="flex items-start gap-2 bg-warn/10 border border-warn/40 rounded-lg px-2.5 py-2 text-[12px] text-warn font-medium m26-in" role="alert">
              <GameIcon id="info" className="shrink-0 mt-px w-4 h-4" />
              <span><b>{bp.name}</b>'in doğal mevkisi <b>{positionLabel(bp.group)}</b>; seçili saha yuvası <b>{tacticalSlotLabel(SHAPE[plan.formation].slots[slotPick]?.group)}</b> kabul ediyor. Mevki uyumsuzluğu gücünü yaklaşık <b>%{penaltyOf(slotPick, bp)}</b> düşürür. Yine de seçmek için tekrar dokun.</span>
            </div>
          );
        })()}

        {benchPicked && !pendingXI && starterOffers.length > 0 && (
          <div className="bg-surface border border-amber/40 rounded-xl px-3 py-2.5 space-y-2 m26-in" data-testid="bench-starter-offers" aria-label={`${benchPicked.name} için ilk 11'den çıkarılabilecek oyuncular`}>
            <div>
              <p className="text-primary text-[12px] font-bold">{benchPicked.name} için ilk 11 önerisi</p>
              <p className="text-muted text-[10.5px] leading-snug">Yedek, seçeceğiniz ilk 11 oyuncusunun yerine sahaya girer. Uyumlu yuvalar puan farkına göre sıralanır; fark negatifse yedek bu yuvada daha zayıftır.</p>
            </div>
            {starterOffers.map((offer) => {
              const starter = lineup[offer.index];
              if (!starter) return null;
              return (
                <button key={offer.index} type="button" data-starter-offer={offer.index} onClick={() => onSlotTap(offer.index)}
                  aria-label={`${starter.name} çıksın, ${benchPicked.name} girsin. Yuva ${offer.index + 1}, ${positionShortLabel(offer.slotGroup)}, puan farkı ${offer.gainPct >= 0 ? '+' : '−'}%${Math.abs(offer.gainPct)}`}
                  className="w-full min-h-[52px] flex items-center gap-2 text-left rounded-xl border border-line bg-base px-3 py-2">
                  <span className="min-w-0 flex-1">
                    <span className="block text-primary text-[12px] font-semibold break-words">{starter.name} <span className="text-muted text-[10px] font-normal">· {positionShortLabel(starter.group)} · %{starter.fitness} kond.</span></span>
                    <span className="block text-secondary text-[10.5px] leading-snug">{offer.reasons.join(' · ')}</span>
                  </span>
                  <span className={`num shrink-0 text-[12px] font-extrabold ${offer.gainPct >= 0 ? 'text-ok' : 'text-warn'}`} title="Yedeğin puanının ilk 11 oyuncusuna göre farkı">{offer.gainPct >= 0 ? '+' : '−'}%{Math.abs(offer.gainPct)}</span>
                </button>
              );
            })}
          </div>
        )}

        {/* Kadro özeti: tek bakışta 11'in durumu */}
        <div className="grid grid-cols-4 gap-1.5" data-testid="tactics-summary" aria-label="İlk 11 özeti">
          {[
            ['ORT. GEN', String(summary.gen), 'text-amber'],
            ['ORT. KOND.', `%${summary.fitness}`, summary.fitness >= 80 ? 'text-ok' : summary.fitness >= 60 ? 'text-warn' : 'text-danger'],
            ['MEVKİ DIŞI', String(summary.outOfPosition), summary.outOfPosition ? 'text-warn' : 'text-ok'],
            ['YORGUN', String(summary.tired), summary.tired ? 'text-danger' : 'text-ok'],
          ].map(([label, value, tone]) => (
            <div key={label} className="rounded-lg border border-line bg-surface px-1.5 py-2 text-center">
              <div className={`num text-[15px] font-extrabold ${tone}`}>{value}</div>
              <div className="text-muted text-[8px] font-bold tracking-[0.06em] mt-0.5">{label}</div>
            </div>
          ))}
        </div>

        {/* Kaynak seçimi: mevcut (düzenlenebilir) 11 ya da yardımcı antrenörün önerdiği 11 (salt görüntüleme) */}
        <Seg
          options={[{ v: 'mine', label: 'Mevcut 11' }, { v: 'assistant', label: 'Yardımcı öneri' }]}
          value={pitchSource}
          onChange={(v) => { clearSelection(); setPitchSource(v as PitchSource); }}
        />
        {pitchSource === 'assistant' && (
          <p className="text-info text-[10.5px] leading-snug px-1 -mt-1" data-testid="assistant-pitch-note">Yardımcı antrenörün önerdiği 11 gösteriliyor. Düzenlemek için kadroya uygula ya da yuva yuva ekle.</p>
        )}

        {/* Saha: mevcut 11 etkileşimli; öneri görünümü salt okunur */}
        <div className="mx-auto relative rounded-xl overflow-hidden" style={{ width: 'min(100%, calc((100dvh - 470px - env(safe-area-inset-top) - env(safe-area-inset-bottom)) * 0.647619))', minWidth: 250, aspectRatio: '68 / 105', border: '1px solid rgba(226,245,232,.25)', background: 'linear-gradient(180deg,#2d7a4f 0%,#2a7049 50%,#2d7a4f 100%)' }} data-pitch-source={pitchSource}>
          <svg className="absolute inset-0 w-full h-full" style={{ inset: 8, width: 'calc(100% - 16px)', height: 'calc(100% - 16px)' }} viewBox="0 0 68 105" preserveAspectRatio="none" aria-hidden="true">
            <g fill="none" stroke="rgba(226,245,232,.32)" strokeWidth=".55">
              <path d="M1 1H67V104H1Z M1 52.5H67 M14 1V17.5H54V1 M24 1V6.5H44V1 M14 104V87.5H54V104 M24 104V98H44V104" />
              <circle cx="34" cy="52.5" r="9.15" />
              <circle cx="34" cy="52.5" r=".6" fill="rgba(226,245,232,.35)" stroke="none" />
              <path d="M28 17.5a9 9 0 0 0 12 0 M28 87.5a9 9 0 0 1 12 0" />
            </g>
          </svg>
          <div className="absolute inset-0 pointer-events-none" style={{ background: 'linear-gradient(145deg,rgba(255,255,255,.015),transparent 45%,rgba(0,0,0,.1))' }} />
          {pitchSource === 'mine' && SHAPE[plan.formation].slots.map((slot, i) => {
            const player: Player | null = lineup[i] ?? null;
            const assignedGroup = boardSlotGroups[i] ?? 'GK';
            const name = player ? player.name.split(' ').slice(-1)[0] : '';
            const warn = player && player.fitness < 60;
            const fit = player ? fitnessRing(player.fitness) : null;
            const fitBorder = fit?.tone === 'red' ? '#ef4444' : fit?.tone === 'amber' ? '#f3c64e' : '#4ade80';
            // v0.9.2 G2: oyuncu yuvanın mevki grubu dışında kullanılıyorsa yuva kenarında küçük turuncu uyarı
            const oop = !!player && !canSlot(slot.group, player);
            const picked = slotPick === i;
            const benchPickedP = !pendingXI && benchPick ? benchAll.find((b) => b.id === benchPick) ?? null : null;
            const compatible = !!pendingXI ? canSlot(slot.group, pendingXI) : !!benchPickedP && canSlot(slot.group, benchPickedP);
            const isCaptain = player && plan.setPieces.captain === player.id;
            const isPenalty = player && plan.setPieces.penalty === player.id;
            return (
              <button key={i} data-lineup-id={player?.id} data-slot-index={i} data-slot-group={assignedGroup} data-compat={compatible ? '1' : undefined} onClick={() => onSlotTap(i)}
                className="absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center justify-center gap-[3px] min-w-[56px] min-h-[48px]"
                style={{ left: `${Math.min(86, Math.max(14, slot.x))}%`, top: `${slot.y}%` }}
                aria-label={player ? `${player.name} · Doğal mevki: ${positionLabel(player.group)} · Maç yuvası: ${positionLabel(assignedGroup)} · ${player.ratings.gen} genel, kondisyon %${player.fitness} değiştir${oop ? ' — mevki uyumsuzluğu' : ''}` : `Yuva ${i + 1} boş`}
                aria-pressed={picked}>
                <span data-fit={fit?.tone ?? 'green'} className={`relative w-[29px] h-[29px] rounded-full flex items-center justify-center text-[11px] font-extrabold num ${fit?.pulse && !reduceMotion ? 'animate-pulse' : ''}`}
                  style={picked
                    ? { background: 'var(--c-accent)', color: '#071822', border: '1.5px solid #f3cf83', boxShadow: '0 0 0 4px #cc9c4733' }
                    : compatible
                      ? { background: 'rgba(74,222,128,.30)', color: '#fff', border: '1.5px solid #4ade80', boxShadow: '0 0 0 4px #4ade8040, 0 3px 5px #07182255' }
                      : { background: '#194f3a', color: '#fff', border: `1.5px solid ${fitBorder}`, boxShadow: '0 3px 5px #07182255' }}>
                  {i + 1}
                  {warn && <span className="absolute -top-1 -right-1.5 w-3 h-3 rounded-full bg-warn text-[7px] text-[var(--c-base)] font-bold flex items-center justify-center">!</span>}
                  {oop && (
                    <span data-oop="true" title={`${name} · doğal mevki: ${positionLabel(player.group)} · saha yuvası: ${positionLabel(assignedGroup)} · kabul edilen mevki: ${tacticalSlotLabel(slot.group)}`}
                      className="absolute -top-1 -left-1.5 w-3.5 h-3.5 flex items-center justify-center"
                      style={{ filter: 'drop-shadow(0 1px 1px rgba(0,0,0,.45))' }}>
                      <svg viewBox="0 0 14 14" width="14" height="14" aria-hidden="true">
                        <path d="M7 1.1 13.4 12.4H0.6Z" fill="#D78140" stroke="#071822" strokeWidth="0.8" strokeLinejoin="round" />
                        <rect x="6.35" y="5.1" width="1.3" height="4" rx="0.65" fill="#071822" />
                        <circle cx="7" cy="10.6" r="0.75" fill="#071822" />
                      </svg>
                    </span>
                  )}
                  {isCaptain && <span className="absolute -bottom-1 -left-1.5 text-[7px] font-bold text-amber bg-black/70 rounded px-0.5">©</span>}
                  {isPenalty && <span className="absolute -bottom-1 -right-1.5 text-[7px] font-bold text-primary bg-black/70 rounded px-0.5">P</span>}
                </span>
                <span className={`flex flex-col items-center leading-[1.15] px-[3px] py-[3px] rounded border max-w-[46px] ${picked ? 'border-amber text-amber' : 'border-[#37634e] text-white'}`} style={{ background: 'rgba(7,24,34,.72)' }}>
                  <span className="text-[8.5px] font-semibold max-w-[42px] truncate">{name || '—'}</span>
                  {player && <span data-slot-gen={player.ratings.gen} title={`Doğal mevki: ${positionLabel(player.group)} · Maç yuvası: ${positionLabel(assignedGroup)}`} className="num text-[8.5px] font-extrabold text-[#ffe2a0] mt-px leading-tight">Doğal {positionShortLabel(player.group)} · Yuva {positionShortLabel(assignedGroup)} · {player.ratings.gen}★</span>}
                </span>
              </button>
            );
          })}
          {pitchSource === 'assistant' && SHAPE[plan.formation].slots.map((slot, i) => {
            const player = assistantPlayers[i];
            const assignedGroup = boardSlotGroups[i] ?? 'GK';
            const changed = diffBoardSlots.includes(i);
            const oop = !!player && !canSlot(slot.group, player);
            const fit = player ? fitnessRing(player.fitness) : null;
            return (
              <button key={`a${i}`} type="button" disabled={!player} data-assist-slot-index={i} data-assist-id={player?.id} data-changed={changed ? '1' : undefined}
                className="absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center justify-center gap-[3px] min-w-[56px] min-h-[48px] disabled:opacity-60"
                style={{ left: `${Math.min(86, Math.max(14, slot.x))}%`, top: `${slot.y}%` }}
                aria-label={player ? `Yardımcı öneri: ${player.name} · Doğal mevki: ${positionLabel(player.group)} · Maç yuvası: ${positionLabel(assignedGroup)} · ${player.ratings.gen} genel, kondisyon %${player.fitness}${changed ? ' · mevcut 11 ile farklı' : ''}${oop ? ' — mevki uyumsuzluğu' : ''}` : `Öneri yuvası ${i + 1} boş`}>
                <span data-fit={fit?.tone ?? 'green'} className="relative w-[29px] h-[29px] rounded-full flex items-center justify-center text-[11px] font-extrabold num"
                  style={{ background: changed ? 'rgba(243,198,78,.35)' : '#194f3a', color: '#fff', border: `1.5px solid ${changed ? '#f3c64e' : '#4ade80'}`, boxShadow: '0 3px 5px #07182255' }}>
                  {i + 1}
                  {changed && <span className="absolute -top-1 -right-1.5 w-3 h-3 rounded-full bg-amber" aria-hidden="true" />}
                </span>
                <span className="flex flex-col items-center leading-[1.15] px-[3px] py-[3px] rounded border border-[#37634e] text-white max-w-[46px]" style={{ background: 'rgba(7,24,34,.72)' }}>
                  <span className="text-[8.5px] font-semibold max-w-[42px] truncate">{player ? player.name.split(' ').slice(-1)[0] : '—'}</span>
                  {player && <span className="num text-[8.5px] font-extrabold text-[#ffe2a0] mt-px leading-tight">{player.ratings.gen}★</span>}
                </span>
              </button>
            );
          })}
        </div>
        <p className="flex items-start gap-1.5 text-muted text-[10px] leading-[1.5] px-1 !mt-2">
          <span className="w-3.5 h-3.5 inline-block shrink-0 mt-px"><GameIcon id={('info') as string} className="w-full h-full" /></span>
          {pitchSource === 'assistant'
            ? 'Öneri salt görüntüleme: turuncu işaretli yuvalar mevcut 11’den farklıdır.'
            : pendingXI ? `${pendingXI.name} için yeşil parlayan bir yuvaya dokun.` : benchPick ? `${benchAll.find((b) => b.id === benchPick)?.name ?? 'Seçili yedek'} için yeşil parlayan bir yuvaya dokun — sahaya girer.` : slotPick === null ? 'Bir yuvaya dokun: oyuncu bilgisi ve yardımcı antrenör önerisi açılır.' : 'Yer değiştirmek için ikinci bir yuvaya dokun, ya da bir yedek seç.'}
        </p>

        {/* Seçili yuva paneli: mevcut oyuncu, öneri ve gerekçeler */}
        {pitchSource === 'mine' && selectedPlayer && selectedBoardGroup && (() => {
          const i = slotPick as number;
          const suggestedId = assistantIds[i];
          const suggested = suggestedId ? g.mySquad.find((p) => p.id === suggestedId) ?? null : null;
          const sameSuggestion = !suggested || suggested.id === selectedPlayer.id;
          const fit = fitnessRing(selectedPlayer.fitness);
          return (
            <div data-testid="slot-detail"><Card className="m26-in">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[10px] text-muted font-bold tracking-[0.06em]">{i + 1}. YUVA · {tacticalSlotLabel(selectedBoardGroup)}</div>
                  <div className="text-primary font-bold text-[14px] truncate">{selectedPlayer.name}</div>
                  <div className="text-secondary text-[11px]">Doğal mevki: {positionLabel(selectedPlayer.group)} · {selectedPlayer.age} yaş</div>
                </div>
                <span className="num text-amber text-[18px] font-extrabold shrink-0">{selectedPlayer.ratings.gen}★</span>
              </div>
              <div className="grid grid-cols-3 gap-1.5 mt-2 text-center">
                <div className="rounded-lg bg-base px-1.5 py-1.5"><div className={`num text-[13px] font-extrabold ${fit.tone === 'green' ? 'text-ok' : fit.tone === 'amber' ? 'text-warn' : 'text-danger'}`}>%{selectedPlayer.fitness}</div><div className="text-muted text-[8.5px]">{fit.label}</div></div>
                <div className="rounded-lg bg-base px-1.5 py-1.5"><div className="num text-[13px] font-extrabold text-primary">{selectedPlayer.form}</div><div className="text-muted text-[8.5px]">Form</div></div>
                <div className="rounded-lg bg-base px-1.5 py-1.5"><div className={`num text-[13px] font-extrabold ${canSlot(selectedBoardGroup, selectedPlayer) ? 'text-ok' : 'text-warn'}`}>{canSlot(selectedBoardGroup, selectedPlayer) ? 'Uygun' : `−%${penaltyOf(i, selectedPlayer)}`}</div><div className="text-muted text-[8.5px]">Mevki</div></div>
              </div>
              {suggested && !sameSuggestion && (
                <div className="mt-2.5 border-t border-line/60 pt-2.5" data-testid="slot-suggestion">
                  <div className="text-[10px] text-amber font-bold tracking-[0.06em]">YARDIMCI ANTRENÖR ÖNERİSİ</div>
                  <div className="text-primary text-[12.5px] font-semibold mt-0.5">{suggested.name} <span className="text-muted font-normal">· {positionLabel(suggested.group)} · {suggested.ratings.gen}★ · %{suggested.fitness}</span></div>
                  <p className="text-secondary text-[11px] leading-snug mt-1">{(assistantReasons.get(suggested.id) ?? []).join(' · ') || 'Gerekçe yok.'}</p>
                  <Btn variant="amber" className="w-full mt-2 !min-h-[40px] !text-[12px]" onClick={() => applyAssistantSlot(i)}>Öneriyi bu yuvaya al</Btn>
                </div>
              )}
              {suggested && sameSuggestion && (
                <p className="text-ok text-[11px] mt-2.5 border-t border-line/60 pt-2">Yardımcı antrenör bu yuvada aynı oyuncuyu öneriyor.</p>
              )}
            </Card></div>
          );
        })()}
        {pitchSource === 'mine' && !selectedPlayer && (
          <div className="text-[11px] text-muted px-1" data-testid="lineup-summary-hint">Bir yuvaya dokunarak oyuncunun formunu, kondisyonunu ve yardımcı antrenör önerisini gör.</div>
        )}

        {/* Yardımcı antrenör önerisi: tüm 11 ve gerekçeler; farklar işaretli */}
        <div data-testid="assistant-card"><Card className="m26-in">
          <div className="flex items-center justify-between gap-2 mb-1.5">
            <div className="text-[11px] text-amber font-extrabold tracking-[0.06em]">YARDIMCI ANTRENÖR ÖNERİSİ</div>
            <Badge kind="info">{plan.formation}</Badge>
          </div>
          <p className="text-secondary text-[11.5px] leading-snug" data-testid="assistant-summary">
            {diffBoardSlots.length === 0
              ? 'Önerdiği 11, otomatik 11 ile aynı.'
              : `Önerdiği 11, mevcut kadrodan ${diffBoardSlots.length} yuvada farklı. Öneri kondisyonu, formu, son maç reytingini ve üst üste oynama yükünü de tartar.`}
          </p>
          <div className="mt-2.5 space-y-1" data-testid="assistant-list">
            {assistantPlayers.map((p, i) => {
              if (!p) return null;
              const changed = diffBoardSlots.includes(i);
              const current = lineup[i];
              return (
                <div key={`${p.id}-${i}`} data-assist-row={p.id} data-changed={changed ? '1' : undefined} className={`flex items-start gap-2 rounded-lg border px-2.5 py-2 ${changed ? 'border-amber/60 bg-amber/10' : 'border-line bg-base'}`}>
                  <span className="num text-[10px] font-bold text-muted w-5 shrink-0 pt-0.5">{i + 1}</span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-primary text-[12px] font-bold truncate">{p.name}</span>
                      <span className="text-muted text-[10px]">{positionShortLabel(p.group)} · {tacticalSlotLabel(boardSlotGroups[i] ?? 'GK')}</span>
                    </span>
                    <span className="block text-secondary text-[10.5px] leading-snug mt-0.5">{(assistantReasons.get(p.id) ?? []).join(' · ') || '—'}</span>
                    {changed && current && current.id !== p.id && <span className="block text-warn text-[10px] mt-0.5">Şu an: {current.name} ({current.ratings.gen}★, %{current.fitness})</span>}
                  </span>
                  <span className="num text-[12px] font-extrabold text-amber shrink-0 pt-0.5">{p.ratings.gen}★</span>
                </div>
              );
            })}
          </div>
          {assistantBenchIds.length > 0 && (
            <p className="text-muted text-[10.5px] mt-2 leading-snug" data-testid="assistant-bench-note">Önerilen yedekler: {assistantBenchIds.slice(0, 5).map((id) => g.mySquad.find((p) => p.id === id)?.name.split(' ').slice(-1)[0]).filter(Boolean).join(' · ')}{assistantBenchIds.length > 5 ? ` ve ${assistantBenchIds.length - 5} oyuncu` : ''}</p>
          )}
          <div className="grid grid-cols-2 gap-2 mt-3">
            <Btn variant="amber" className="!min-h-[44px] !text-[12px]" disabled={sameAsCurrent} onClick={applyAssistant}>{sameAsCurrent ? 'Öneri kadroda' : 'Öneriyi kadroya uygula'}</Btn>
            <Btn variant="secondary" className="!min-h-[44px] !text-[12px]" onClick={() => { clearSelection(); setPitchSource(pitchSource === 'assistant' ? 'mine' : 'assistant'); }}>{pitchSource === 'assistant' ? 'Mevcut 11’e dön' : 'Sahada göster'}</Btn>
          </div>
        </Card></div>

        {/* İlk 11 dışı: tek satır, tüm yedekler ve maç yedeği seçimi */}
        <div className="flex items-center justify-between gap-2 px-1 pt-1">
          <div className="text-muted text-[9px] tracking-[0.08em] font-extrabold">İLK 11 DIŞINDA · {bench.length} OYUNCU</div>
          <button type="button" onClick={() => setDrawer('roster')} className="min-h-[44px] text-amber text-[11px] font-bold underline underline-offset-2">
            Tümünü gör ({bench.length})
          </button>
        </div>
        <p className="text-muted text-[10px] leading-snug px-1 !mt-0">Tüm oyuncular burada; maç kadrosuna en fazla {ASSISTANT_BENCH_SIZE} yedek alınır.</p>
        <button type="button" onClick={openBenchSelection} className="w-full min-h-touch rounded-xl border border-amber/50 bg-amber/10 text-amber text-[11.5px] font-bold">
          Maç yedeklerini seç · {xi.bench.length}/{ASSISTANT_BENCH_SIZE}
        </button>
        <div className="flex gap-1.5 overflow-x-auto no-scrollbar" aria-label="İlk 11 dışındaki oyuncular">
          {(() => {
            const pickedGroup = slotPick !== null ? SHAPE[plan.formation].slots[slotPick]?.group ?? null : null;
            return bench.map((p) => {
              const benchFit = fitnessRing(p.fitness);
              const benchCompat = pickedGroup ? canSlot(pickedGroup, p) : false;
              const dimmed = pickedGroup !== null && !benchCompat;
              return (
                <button key={p.id}
                  data-roster-id={p.id}
                  data-benchpick={benchPick === p.id ? 'true' : undefined}
                  data-bench-compat={pickedGroup !== null && benchCompat ? '1' : undefined}
                  data-bench-fit={benchFit.tone}
                  data-assist-bench={assistantBench.has(p.id) ? '1' : undefined}
                  aria-pressed={benchPick === p.id}
                  aria-label={`${p.name}, doğal mevki ${positionLabel(p.group)} — ${slotPick === null && !pendingXI ? 'sahaya almak için seç, sonra yuvaya dokun' : `seçili yuvaya sahaya al${dimmed ? ' (mevki dışı, ceza uygulanır)' : ''}`}`}
                  onClick={() => onBenchTap(p)}
                  className={`relative shrink-0 min-w-[64px] min-h-[48px] bg-surface border rounded-lg px-2 py-2 text-center ${benchPick === p.id ? 'border-amber ring-2 ring-amber/50' : pickedGroup !== null ? (benchCompat ? 'border-[#4ade80] ring-2 ring-[#4ade80]/40' : 'border-line opacity-45') : 'border-line'}`}>
                  <span className="absolute top-1 right-1 w-2 h-2 rounded-full" data-bench-dot={benchFit.tone} style={{ background: benchFit.tone === 'red' ? '#ef4444' : benchFit.tone === 'amber' ? '#f3c64e' : '#4ade80' }} />
                  {arm === `bench:${p.id}` && <span className="block text-[9px] text-warn font-bold">⚠ tekrar dokun = onay</span>}
                  <span className="block text-[10px] text-primary font-semibold truncate max-w-[64px]">{p.name.split(' ').slice(-1)[0]}</span>
                  <span className="block text-muted text-[9px] mt-1" title={`Doğal mevki: ${positionLabel(p.group)}`}>{positionShortLabel(p.group)} · <span className="num">{p.ratings.gen}</span>★</span>
                  <span className={`block text-[8px] mt-0.5 ${matchBenchIds.has(p.id) ? 'text-ok' : 'text-muted'}`}>{matchBenchIds.has(p.id) ? 'Maç yedeği' : 'Maç dışında'}{assistantBench.has(p.id) ? ' · öneri' : ''}</span>
                  {p.suspendedMatches > 0 ? <span className="block text-[9px] text-danger">Cezalı</span> : p.injuredDays > 0 ? <span className="block text-[9px] text-warn">{g.riskPlayIds?.includes(p.id) ? 'İğne onaylı' : 'Sakat'}</span> : null}
                  {slotPick !== null
                    ? (benchCompat
                      ? <span className="block text-[8px] text-[#4ade80] font-bold mt-0.5">Sahaya al →</span>
                      : <span className="block text-[8px] text-muted font-bold mt-0.5">Mevki dışı</span>)
                    : !pendingXI && (benchPick === p.id
                      ? <span className="block text-[8px] text-amber font-bold mt-0.5">Yuvaya dokun ↑</span>
                      : <span className="block text-[8px] text-muted mt-0.5">Seçmek için dokun</span>)}
                </button>);
            });
          })()}
        </div>

        {/* Sekmeler: diziliş, plan, talimatlar */}
        <Seg options={[{ v: 'formation', label: 'Formasyon' }, { v: 'plan', label: 'Oyun Planı' }, { v: 'instr', label: 'Talimatlar' }]} value={tab} onChange={(v) => setTab(v as Tab)} />

        {tab === 'formation' && (
          <Card className="m26-in">
            <div className="flex items-center justify-between mb-2">
              <div className="text-[11px] text-muted uppercase">Formasyon</div>
              <Badge kind="info">{plan.formation}</Badge>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {FORMATIONS.map((f) => (
                <button key={f} onClick={() => { clearSelection(); g.updateTactic(planIdx, { ...plan, formation: f, customLineup: undefined }, { recordUndo: true }); }} className={`min-h-touch rounded-xl border text-[13px] font-bold num ${plan.formation === f ? 'bg-amber text-on-accent border-amber' : 'bg-base text-primary border-line'}`}>{f}</button>
              ))}
            </div>
            <div className="mt-4 space-y-3.5">
              <div>
                <div className="flex justify-between text-[12.5px] mb-1.5"><span className="text-primary font-semibold">Takım genişliği</span><span className="num text-secondary">{plan.width}</span></div>
                <input type="range" min={25} max={90} value={plan.width} onChange={(e) => setPlan({ width: +e.target.value })} className="w-full accent-amber h-6" />
              </div>
              <ToggleRow label="Bekler ileri konumlansın" value={plan.fbAdvanced} onChange={(v) => setPlan({ fbAdvanced: v })} note="İleri bekler kanat üretimini artırır; geride alan bırakır." />
              <div>
                <div className="text-[12.5px] text-primary font-semibold mb-1.5">Orta saha çizgisi</div>
                <Seg options={[{ v: 'low', label: MIDFIELD_LINE_LABELS.low }, { v: 'mid', label: MIDFIELD_LINE_LABELS.mid }, { v: 'high', label: MIDFIELD_LINE_LABELS.high }]} value={plan.midLine} onChange={(v) => setPlan({ midLine: v as any })} />
                <p className="text-muted text-[11px] mt-1">Yüksek çizgi orta saha ve presi güçlendirir, savunma bloğunu zayıflatır; alçak çizgi ters etki yapar.</p>
              </div>
              <div>
                <div className="text-[12.5px] text-primary font-semibold mb-1.5">Forvet destek mesafesi</div>
                <Seg options={[{ v: 'low', label: STRIKER_SUPPORT_LABELS.low }, { v: 'mid', label: STRIKER_SUPPORT_LABELS.mid }, { v: 'high', label: STRIKER_SUPPORT_LABELS.high }]} value={plan.strikerSupport} onChange={(v) => setPlan({ strikerSupport: v as any })} />
                <p className="text-muted text-[11px] mt-1">Yakın destek merkez bağlantısını artırır; uzun mesafe geçiş ve son bölgede güç kazandırır, orta saha bağlantısını azaltır.</p>
              </div>
            </div>
          </Card>
        )}

        {tab === 'plan' && (
          <div className="space-y-2 m26-in">
            {GAME_PLANS.map((p) => (
              <Card key={p.id} onClick={() => setPlan({ plan: p.id })} accent={plan.plan === p.id ? 'var(--c-accent)' : undefined} className={plan.plan === p.id ? '!border-amber' : ''}>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-primary font-bold text-[14px]">{gamePlanLabel(p.id)}</div>
                    <p className="text-secondary text-[12px] leading-snug mt-1">{p.fx}</p>
                  </div>
                  {plan.plan === p.id && <Badge kind="ok">Aktif</Badge>}
                </div>
              </Card>
            ))}
          </div>
        )}

        {tab === 'instr' && (
          <Card className="m26-in space-y-3.5">
            {(
              [
                ['Pres', 'low', TRI_STATE_LABELS.low, 'mid', TRI_STATE_LABELS.mid, 'high', TRI_STATE_LABELS.high, 'press'],
                ['Tempo', 'low', TEMPO_LABELS.low, 'mid', TEMPO_LABELS.mid, 'high', TEMPO_LABELS.high, 'tempo'],
                ['Hücum yönü', 'left', ATTACK_DIRECTION_LABELS.left, 'center', ATTACK_DIRECTION_LABELS.center, 'right', ATTACK_DIRECTION_LABELS.right, 'direction'],
                ['Savunma çizgisi', 'deep', DEFENSIVE_LINE_LABELS.deep, 'normal', DEFENSIVE_LINE_LABELS.normal, 'high', DEFENSIVE_LINE_LABELS.high, 'defLine'],
                ['Pas riski', 'safe', PASS_RISK_LABELS.safe, 'mid', PASS_RISK_LABELS.mid, 'direct', PASS_RISK_LABELS.direct, 'passRisk'],
              ] as const
            ).map((row) => (
              <div key={row[7]}>
                <div className="text-[12.5px] text-primary font-semibold mb-1.5">{row[0]}</div>
                {row[0] === 'Hücum yönü' ? (
                  <Seg
                    options={[{ v: 'left', label: ATTACK_DIRECTION_LABELS.left }, { v: 'center', label: ATTACK_DIRECTION_LABELS.center }, { v: 'right', label: ATTACK_DIRECTION_LABELS.right }, { v: 'balanced', label: ATTACK_DIRECTION_LABELS.balanced }]}
                    value={plan.direction}
                    onChange={(v) => setPlan({ direction: v as any })}
                  />
                ) : (
                  <Seg
                    options={[{ v: (row as any)[1], label: (row as any)[2] }, { v: (row as any)[3], label: (row as any)[4] }, { v: (row as any)[5], label: (row as any)[6] }]}
                    value={(plan as any)[row[7]]}
                    onChange={(v) => setPlan({ [row[7]]: v } as any)}
                  />
                )}
              </div>
            ))}
            <p className="text-muted text-[11px] leading-snug pt-1">Belge notu: aynı yönlü aşırı ayarlar bedel üretir (örn. Yüksek Pres + Önde Çizgi → savunma arkası risk).</p>
          </Card>
        )}

        <Btn variant="secondary" onClick={() => setDrawer('setpieces')} clubColor={g.myClub.color1}>Duran Toplar & Görevler</Btn>
      </div>

      <Sheet open={drawer === 'roster'} onClose={() => setDrawer(null)} title={`İlk 11 dışındaki oyuncular (${bench.length})`} tall>
        <p className="text-secondary text-[12px] leading-snug mb-3">
          {pendingXI ? 'Önce sahadaki seçimi tamamla veya iptal et.' : slotPick === null ? 'Bir oyuncu seç, ardından sahada değiştirmek istediğin yuvaya dokun.' : 'Seçili saha yuvasına almak için oyuncuya dokun; mevki dışıysa ikinci dokunuşla onaylarsın.'}
          {' '}Maçta en fazla {ASSISTANT_BENCH_SIZE} yedek bulunur; sakat veya cezalı oyuncuların uygunluğu maç hazırlığında kontrol edilir.
        </p>
        {availabilityWarning && <div role="alert" className="bg-warn/10 border border-warn/40 rounded-xl px-3 py-2 mb-3 text-[12px] text-warn">{availabilityWarning}</div>}
        {rosterWarning && slotPick !== null && !availabilityWarning && (
          <div role="alert" className="bg-warn/10 border border-warn/40 rounded-xl px-3 py-2 mb-3 text-[12px] text-warn leading-snug">
            <b>{rosterWarning.name}</b> bu yuvada mevki dışı oynar; gücü yaklaşık %{penaltyOf(slotPick, rosterWarning)} düşer. Onaylamak için aynı oyuncuya tekrar dokun.
          </div>
        )}
        <div className="space-y-1.5" aria-label="Tüm ilk 11 dışı oyuncular">
          {bench.map((player) => {
            const pickedGroup = slotPick !== null ? SHAPE[plan.formation].slots[slotPick]?.group : null;
            const compatible = pickedGroup ? canSlot(pickedGroup, player) : false;
            const status = player.suspendedMatches > 0 ? 'Cezalı' : player.injuredDays > 0 ? (g.riskPlayIds?.includes(player.id) ? 'İğne onaylı' : 'Sakat') : null;
            return (
              <button key={player.id} type="button" data-roster-list-id={player.id} data-roster-compat={pickedGroup && compatible ? '1' : undefined} onClick={() => onBenchTap(player, true)}
                aria-pressed={benchPick === player.id} aria-label={`${player.name}, doğal mevki ${positionLabel(player.group)}, ${player.ratings.gen} genel${status ? `, ${status}` : ''}${pickedGroup && !compatible ? ', seçili saha yuvasıyla uyumsuz' : ''}`}
                className={`w-full min-h-[52px] flex items-center gap-3 text-left rounded-xl border px-3 py-2 ${benchPick === player.id ? 'border-amber bg-amber/10' : pickedGroup && compatible ? 'border-ok/60 bg-ok/5' : 'border-line bg-surface'}`}>
                <span className="num w-8 shrink-0 text-amber text-[11px] font-bold" title={`Doğal mevki: ${positionLabel(player.group)}`}>{positionShortLabel(player.group)}</span>
                <span className="min-w-0 flex-1 text-primary text-[12px] font-semibold break-words">{player.name}{status && <span className="block text-warn text-[10px]">{status}</span>}{assistantBench.has(player.id) && <span className="block text-ok text-[10px]">Yardımcı önerisi: yedek</span>}</span>
                <span className="num shrink-0 text-secondary text-[11px]">{player.ratings.gen}★ · %{player.fitness}</span>
              </button>
            );
          })}
          {bench.length === 0 && <p className="text-muted text-[12px] py-3">İlk 11 dışında oyuncu yok.</p>}
        </div>
      </Sheet>

      <Sheet open={drawer === 'bench'} onClose={() => setDrawer(null)} title="Maç yedeklerini seç" tall>
        <div className="space-y-3" data-testid="match-bench-picker">
          <p className="text-secondary text-[12px] leading-snug">Maç kadrosuna alınacak yedekleri seç. Değiştirmek için önce bir oyuncuyu çıkar, sonra yenisini ekle. Sakat, cezalı veya kondisyonu yetersiz oyuncular alınamaz; iğne onayı olanlar seçilebilir. Motor boş yerleri otomatik doldurduğu için {benchLimit} müsait yedeğin tamamını seçmelisin.</p>
          <div className="flex items-center justify-between gap-2 rounded-xl border border-line bg-base px-3 py-2" aria-live="polite">
            <span className="text-primary text-[12px] font-bold">Seçilen maç yedekleri</span>
            <span className="num text-amber text-[13px] font-black" data-testid="match-bench-count">{benchDraft.length}/{benchLimit}</span>
          </div>
          <div className="space-y-1.5" aria-label="Yedek seçimi oyuncuları">
            {bench.map((player) => {
              const selected = benchDraft.includes(player.id);
              const eligible = benchEligible(player);
              const status = player.suspendedMatches > 0 ? 'Cezalı' : player.injuredDays > 0 && !g.riskPlayIds?.includes(player.id) ? 'Sakat' : player.fitness < 40 && !forcedIds.has(player.id) ? 'Kondisyon yetersiz' : player.injuredDays > 0 ? 'İğne onaylı' : null;
              return <button key={player.id} type="button" data-bench-choice={player.id} aria-pressed={selected} disabled={!eligible || (!selected && benchDraft.length >= benchLimit)}
                onClick={() => setBenchDraft((ids) => ids.includes(player.id) ? ids.filter((id) => id !== player.id) : [...ids, player.id])}
                className={`w-full min-h-[52px] flex items-center gap-3 rounded-xl border px-3 py-2 text-left disabled:opacity-45 ${selected ? 'border-amber bg-amber/10' : 'border-line bg-surface'}`}>
                <span className="w-8 shrink-0 text-amber text-[11px] font-bold" title={`Doğal mevki: ${positionLabel(player.group)}`}>{positionShortLabel(player.group)}</span>
                <span className="min-w-0 flex-1 text-primary text-[12px] font-semibold break-words">{player.name}{status && <span className="block text-warn text-[10px]">{status}</span>}{assistantBench.has(player.id) && <span className="block text-ok text-[10px]">Yardımcı önerisi</span>}</span>
                <span className="shrink-0 text-[11px] text-secondary">{selected ? '✓ Seçili' : 'Seç'} · {player.ratings.gen}★</span>
              </button>;
            })}
            {bench.length === 0 && <p className="text-muted text-[12px] py-2">İlk 11 dışında oyuncu yok.</p>}
          </div>
          <Btn variant="amber" className="w-full" disabled={benchDraft.length !== benchLimit} onClick={() => { setPlan({ customBench: benchDraft }); setDrawer(null); }}>Yedekleri Kaydet</Btn>
          <Btn variant="secondary" className="w-full" onClick={() => { setPlan({ customBench: undefined }); setDrawer(null); }}>Yedekleri Otomatik Seç</Btn>
        </div>
      </Sheet>

      <Sheet open={drawer === 'setpieces'} onClose={() => setDrawer(null)} title="Duran Toplar">
        <div className="space-y-3">
          {[
            ['Kaptan', 'captain'], ['Penaltı', 'penalty'], ['Sağ korner', 'cornerR'], ['Sol korner', 'cornerL'], ['Yakın serbest', 'fkShort'], ['Uzak serbest', 'fkLong'],
          ].map(([label, key]) => {
            const cur = plan.setPieces[key as keyof typeof plan.setPieces];
            const options = lineup.filter((p): p is Player => !!p && p.injuredDays === 0 && p.suspendedMatches <= 0);
            return (
              <div key={key}>
                <div className="text-[12px] text-secondary font-bold mb-1.5">{label} <span className="text-muted">(sistem önerisi: {options[0]?.name.split(' ').slice(-1)[0]})</span></div>
                <select
                  value={cur ?? ''}
                  onChange={(e) => setPlan({ setPieces: { ...plan.setPieces, [key]: e.target.value || null } })}
                  className="w-full bg-base border border-line rounded-xl px-3 min-h-touch text-primary text-[13px]"
                >
                  <option value="">— Otomatik öneri —</option>
                  {options.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.ratings.gen})</option>)}
                </select>
              </div>
            );
          })}
          <Btn variant="amber" className="w-full" onClick={() => setDrawer(null)}>Kaydet</Btn>
        </div>
      </Sheet>
    </div>
  );
};

const ToggleRow: React.FC<{ label: string; note: string; value: boolean; onChange: (v: boolean) => void }> = ({ label, note, value, onChange }) => (
  <div>
    <button type="button" role="switch" aria-checked={value} onClick={() => onChange(!value)} className="w-full min-h-touch flex items-center justify-between">
      <span className="text-[12.5px] text-primary font-semibold">{label}</span>
      <span className={`w-11 h-6 rounded-full relative ${value ? 'bg-amber' : 'bg-line'}`}>
        <span className={`absolute top-0.5 w-5 h-5 rounded-full transition-[left] ${value ? 'left-5 bg-[var(--c-on-accent)]' : 'left-0.5 bg-primary'}`} />
      </span>
    </button>
    <p className="text-muted text-[10.5px] leading-snug -mt-0.5">{note}</p>
  </div>
);
