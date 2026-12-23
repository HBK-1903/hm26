// HM26 — Canlı maç alt değişiklik seçici (LiveMatch.tsx'ten taşındı; davranış değişmedi).
import React, { useEffect, useState } from 'react';
import type { Player } from '../../types';
import type { MatchStats } from '../../engine/engine';
import type { SubstitutionDecision } from '../../engine/substitutionAi';
import { hasMatchFlowV8, substitutionEntryFitness } from '../../engine/core/simulationInput';
import { Btn } from '../ui/kit';
import { positionLabel } from '../../data/positionLabels';
import { matchPositionDetails } from './matchPositionDetails';
import type { LineupSlot } from '../../engine/profiles';
import type { MatchRuleset } from '../../engine/core/simulationInput';

export const SubPickerFlow: React.FC<{
  slots: LineupSlot[]; bench: Player[]; subsLeft: number; windowsLeft: number;
  pending: readonly { outId: string; inId: string }[]; riskIds: ReadonlySet<string>; ruleset?: MatchRuleset;
  canSubstitute: boolean; unavailableNotice?: string; suggestionsEnabled: boolean; suggestion: SubstitutionDecision | null; playerRows: MatchStats['playerRows'];
  onConfirm: (outId: string, inId: string) => string | null; onCancel: () => void;
  /** Hızlı değişiklik bandından açıldığında öneri çifti önceden seçili gelir; onay yine ayrı bir dokunuş ister. */
  preselectSuggestion?: boolean;
}> = ({ slots, bench, subsLeft, windowsLeft, pending, riskIds, ruleset, canSubstitute, unavailableNotice, suggestionsEnabled, suggestion, playerRows, onConfirm, onCancel, preselectSuggestion = false }) => {
  const [outId, setOutId] = useState<string | null>(null);
  const [inId, setInId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reservedOut = new Set(pending.map((request) => request.outId));
  const reservedIn = new Set(pending.map((request) => request.inId));
  const rating = (s: LineupSlot) => Math.max(5, Math.min(10, (playerRows[s.player.id]?.rating ?? 6.2) - (s.liveFitness < 40 ? .45 : s.liveFitness < 55 ? .2 : 0) - (s.yellows ? .15 : 0)));
  const recOut = suggestion && slots.find((slot) => slot.player.id === suggestion.outId && !reservedOut.has(slot.player.id));
  const recIn = suggestion && bench.find((player) => player.id === suggestion.inId && !reservedIn.has(player.id));
  const reasons: Record<SubstitutionDecision['reason'], string> = { injury: 'Sakatlık', fitness: 'Kondisyon', card: 'Sarı kart', attack: 'Skor için hücum profili', defence: 'Skoru korumak için savunma profili', quality: 'Takım profili' };
  const delta = (value: number) => `${value >= 0 ? '+' : ''}${value.toFixed(1)}`;
  const recommendationFit = recIn && recOut
    ? recIn.group === recOut.slotGroup ? 'Doğal mevki' : Array.isArray(recIn.secondary) && recIn.secondary.includes(recOut.slotGroup as Player['group']) ? 'Yakın mevki' : 'Mevki uyumsuz'
    : '';
  const selectedOutgoing = slots.find((slot) => slot.player.id === outId);
  const applySuggestion = () => { if (recOut && recIn) { setOutId(recOut.player.id); setInId(recIn.id); setError(null); } };
  const validSelection = !!outId && !!inId && !reservedOut.has(outId) && !reservedIn.has(inId);
  // Yalnız açılışta bir kez: bant tıklamasında öneri seçili gelir. Kullanıcı sonradan seçimi değiştirebilir.
  useEffect(() => {
    if (preselectSuggestion && suggestionsEnabled && canSubstitute && recOut && recIn) { setOutId(recOut.player.id); setInId(recIn.id); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Kondisyon çubuğu: renk yalnız tonla değil, yüzde metniyle de okunur.
  const fitnessBar = (value: number) => (
    <span className="block h-1 rounded-full bg-elevated overflow-hidden mt-1" aria-hidden="true">
      <span className={`block h-full rounded-full ${value < 55 ? 'bg-danger' : value < 70 ? 'bg-warn' : 'bg-ok'}`} style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
    </span>
  );
  // Uyum etiketi: önerideki mantıkla aynı (Doğal / Yakın / Uyumsuz); yalnız bir çıkan oyuncu seçiliyken anlamlıdır.
  const fitLabelFor = (player: Player): 'Doğal' | 'Yakın' | 'Uyumsuz' | null => {
    if (!selectedOutgoing) return null;
    if (player.group === selectedOutgoing.slotGroup) return 'Doğal';
    return Array.isArray(player.secondary) && player.secondary.includes(selectedOutgoing.slotGroup as Player['group']) ? 'Yakın' : 'Uyumsuz';
  };
  return (
    <div className="m26-in">
      <div className="text-[11px] text-muted" data-testid="sub-availability">Kullanılabilir değişiklik hakkı: <b className="text-primary">{subsLeft}</b> · Uygulanmayı bekleyen: <b className="text-primary">{pending.length}</b> · Kalan durak: <b className="text-primary">{windowsLeft}</b>{windowsLeft === 0 && canSubstitute ? ' · Bu anda değişiklik yapılabilir.' : ''}</div>
      {hasMatchFlowV8(ruleset) && (
        <div className="mt-2 grid grid-cols-2 gap-2" aria-hidden="true" data-testid="sub-ifab-meters">
          <div><div className="text-[9.5px] font-bold text-muted uppercase tracking-wider">Hak · {subsLeft}/5</div><div className="mt-1 flex gap-1">{[0, 1, 2, 3, 4].map((i) => <span key={i} className={`h-2 flex-1 rounded-full ${i < subsLeft ? 'bg-amber' : 'bg-elevated'}`} />)}</div></div>
          <div><div className="text-[9.5px] font-bold text-muted uppercase tracking-wider">Durak · {windowsLeft}/3</div><div className="mt-1 flex gap-1">{[0, 1, 2].map((i) => <span key={i} className={`h-2 flex-1 rounded-full ${i < windowsLeft ? 'bg-info' : 'bg-elevated'}`} />)}</div></div>
        </div>
      )}
      <p className="mt-1 text-[10px] text-muted">Aynı durakta birden fazla değişiklik tek durak sayılır.</p>
      {unavailableNotice && <p role="status" className="mt-2 rounded-lg border border-warn/40 bg-warn/10 p-2 text-[11px] text-primary">{unavailableNotice}</p>}
      {pending.length > 0 && <div role="status" className="live-sub__queued mt-2 rounded-lg border border-info/40 bg-info/10 p-2 text-[11px] text-primary">
        <b>Sıradaki değişiklikler</b> · Henüz sahaya uygulanmadı; aynı durakta işlenecek.
        <ul className="mt-1">{pending.map(({ outId: outgoing, inId: incoming }) => {
          const outgoingSlot = slots.find((slot) => slot.player.id === outgoing);
          const outgoingIndex = slots.findIndex((slot) => slot.player.id === outgoing);
          const incomingPlayer = bench.find((player) => player.id === incoming);
          return <li key={`${outgoing}-${incoming}`}><b>{outgoingSlot ? `#${outgoingSlot.player.kitNumber ?? outgoingIndex + 1} ${outgoingSlot.player.name}` : 'Oyuncu'}</b> → <b>{incomingPlayer ? `${incomingPlayer.kitNumber ? `#${incomingPlayer.kitNumber} ` : ''}${incomingPlayer.name}` : 'Yedek'}</b>{outgoingSlot && <small className="block text-muted">{matchPositionDetails(outgoingSlot.player, outgoingSlot.slotGroup)}{incomingPlayer ? ` · Doğal mevki: ${positionLabel(incomingPlayer.group)}` : ''}</small>}</li>;
        })}</ul>
      </div>}
      {suggestionsEnabled && (suggestion && recOut && recIn ? <button type="button" data-testid="sub-ai-suggestion" data-preselected={preselectSuggestion ? 'true' : 'false'} data-out-player-id={recOut.player.id} data-in-player-id={recIn.id} onClick={applySuggestion} className="w-full min-h-[48px] mt-2 rounded-xl border border-[#6b7748] bg-[#27331e] text-left px-3 py-2 text-[11px] text-[#f4efcf]">
        <b>Akıllı öneriyi seç:</b> {recOut.player.name} → {recIn.name}
        <span className="block mt-1 font-normal">{reasons[suggestion.reason]} · %{Math.round(recOut.liveFitness)} → %{Math.round(substitutionEntryFitness(recIn, riskIds, ruleset))} · {recommendationFit}: doğal mevki {positionLabel(recIn.group)}, maç görevi {positionLabel(recOut.slotGroup)}. Tahmini takım profili: hücum {delta(suggestion.attackChange)}, savunma {delta(suggestion.defenceChange)}.</span>
        <span className="block mt-1 font-normal">Bu bir karar desteğidir; değişiklik yalnızca onayla uygulanır.</span>
      </button> : canSubstitute && <p className="mt-2 text-[11px] text-muted">Şu an belirgin bir uygun öneri yok; oyuncuları kendin seçebilirsin.</p>)}
      <div className="mt-3">
        <div className="text-[10px] font-bold text-muted uppercase tracking-wider mb-1.5">Sahada</div>
        <div className="grid grid-cols-2 gap-1">
          {slots.map((slot, index) => ({ slot, index })).filter(({ slot }) => !slot.sentOff).map(({ slot: s, index }) => {
            const reserved = reservedOut.has(s.player.id);
            const positionDetails = matchPositionDetails(s.player, s.slotGroup);
            const shirtNumber = s.player.kitNumber ?? index + 1;
            return <button type="button" key={s.player.id} data-sub-out-id={s.player.id} aria-pressed={outId === s.player.id} disabled={reserved}
              aria-label={`Forma numarası ${shirtNumber}, ${s.player.name}, ${positionDetails}, maç notu ${rating(s).toFixed(1)} / 10, kondisyon yüzde ${Math.round(s.liveFitness)}${s.injured ? ', sakat' : ''}${s.yellows ? ', sarı kartlı' : ''}${reserved ? ', değişikliği sırada' : ''}`} onClick={() => { setOutId(s.player.id); setError(null); }}
              className={`text-left rounded-lg px-2.5 py-2 min-h-[56px] text-[11px] border disabled:opacity-50 ${outId === s.player.id ? 'bg-amber/15 border-amber text-primary font-bold' : 'bg-surface border-line text-primary'}`}>
              <span className="block font-bold">#{shirtNumber} · {s.player.name}</span>
              <span className="block text-muted text-[9.5px]">{positionDetails} · Maç notu {rating(s).toFixed(1)} / 10 · Kondisyon %{Math.round(s.liveFitness)} {s.injured ? '· Sakat' : ''} {s.yellows ? '· Sarı kart' : ''} {reserved ? '· Sırada' : ''}</span>
              {fitnessBar(s.liveFitness)}
            </button>;
          })}
        </div>
      </div>
      <div className="mt-3">
        <div className="text-[10px] font-bold text-muted uppercase tracking-wider mb-1.5">Yedek</div>
        <div className="grid grid-cols-2 gap-1">
          {bench.map((p) => {
            const reserved = reservedIn.has(p.id);
            const entryFitness = substitutionEntryFitness(p, riskIds, ruleset);
            const approvedInjury = p.injuredDays > 0 && riskIds.has(p.id);
            const riskLimit = approvedInjury && hasMatchFlowV8(ruleset);
            const positionDetails = selectedOutgoing
              ? matchPositionDetails(p, selectedOutgoing.slotGroup)
              : `Doğal mevki: ${positionLabel(p.group)}`;
            const fit = fitLabelFor(p);
            return <button type="button" key={p.id} data-sub-in-id={p.id} aria-pressed={inId === p.id} disabled={reserved}
              aria-label={`${p.kitNumber ? `Forma numarası ${p.kitNumber}, ` : ''}${p.name}, ${positionDetails}, genel puan ${p.ratings.gen}, oyuna giriş kondisyonu yüzde ${Math.round(entryFitness)}${approvedInjury ? ', sakatlık riski, iğne onaylı' : ''}${riskLimit ? ', giriş kondisyonu en fazla yüzde 50' : ''}${fit ? `, mevki uyumu ${fit}` : ''}${reserved ? ', değişikliği sırada' : ''}`} onClick={() => { setInId(p.id); setError(null); }}
              className={`text-left rounded-lg px-2.5 py-2 min-h-[56px] text-[11px] border disabled:opacity-50 ${inId === p.id ? 'bg-info/15 border-info text-primary font-bold' : 'bg-surface border-line text-primary'}`}>
              <span className="block font-bold">{p.kitNumber ? `#${p.kitNumber} · ` : ''}{p.name}</span>
              <span className="block text-muted text-[9.5px]">{positionDetails} · GEN {p.ratings.gen} · Kondisyon %{Math.round(entryFitness)} {approvedInjury ? '· İğne onaylı' : ''} {reserved ? '· Sırada' : ''}{fit ? ` · Uyum: ${fit}` : ''}</span>
              {fitnessBar(entryFitness)}
            </button>;
          })}
        </div>
        {hasMatchFlowV8(ruleset) && bench.some((player) => player.injuredDays > 0 && riskIds.has(player.id)) && <p className="mt-1 text-[10px] text-warn">İğne onaylı sakat yedek, oyuna en fazla %50 kondisyonla girer.</p>}
      </div>
      {error && <p role="alert" className="mt-3 rounded-lg border border-danger/40 bg-danger/10 p-2 text-[11px] text-danger">{error}</p>}
      <div className="sub-picker__actions">
        <Btn variant="secondary" onClick={onCancel}>İptal</Btn>
        <Btn variant="amber" disabled={!validSelection || !canSubstitute} onClick={() => { if (outId && inId) setError(onConfirm(outId, inId)); }}>Onayla</Btn>
      </div>
    </div>
  );
};

// Dalga 1: kümülatif xG zaman çizelgesi — saf motor şut günlüğünden, SVG/CSS (ek kütüphane yok)
