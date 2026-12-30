// HM26 — Oyuncu Değişikliği Karar Masası (canlı maç).
// Seçim geçicidir: öneriye dokunmak ya da ön-seçim komut üretmez; motor komutunu yalnız `Onayla` gönderir.
// Görünüm modelleri subDecision.ts'te, sunum parçaları SubDecisionParts.tsx'te, stiller subDesk.css'tedir.
import React, { useEffect, useRef, useState } from 'react';
import type { Player } from '../../types';
import type { MatchStats } from '../../engine/engine';
import type { SubstitutionDecision } from '../../engine/substitutionAi';
import { hasMatchFlowV8 } from '../../engine/core/simulationInput';
import { Btn } from '../ui/kit';
import { positionLabel } from '../../data/positionLabels';
import { matchPositionDetails } from './matchPositionDetails';
import type { LineupSlot } from '../../engine/profiles';
import type { MatchRuleset } from '../../engine/core/simulationInput';
import {
  REPEAT_TAP_MS, SUB_REASON_LABEL, benchCardModel, benchFitCounts, benchSuggestionMark, fitnessPercent, formatProfileDelta, initialSubSelection,
  isRepeatTap, isSuggestedPair, pitchCardModel, pitchSuggestionMark, resolveSuggestion, subFit, subSummaryModel, subSummarySentence, subTimingNote,
  tapOrigin, type SubPair, type SuggestionMark,
} from './subDecision';
import { DeskIcon, SubBenchCard, SubPitchCard, SubSummary } from './SubDecisionParts';
import './subDesk.css';

/** Masa kapanırken aynı noktaya gelen hızlı ikinci dokunuş, alttaki denetime (sekme, kenar komutu) düşmesin.
 * Yalnız işaretçi tıklamalarını ve kısa bir süreyi kapsar; klavye ve yardımcı teknoloji etkilenmez. */
function swallowRepeatTap(event: React.MouseEvent) {
  const origin = tapOrigin(event.nativeEvent);
  if (!origin || typeof document === 'undefined') return;
  const stop = (next: MouseEvent) => { if (isRepeatTap(next, origin)) { next.preventDefault(); next.stopPropagation(); } };
  document.addEventListener('click', stop, true);
  window.setTimeout(() => document.removeEventListener('click', stop, true), REPEAT_TAP_MS);
}

const suggestionLabel = (mark: SuggestionMark, side: 'out' | 'in') =>
  mark.kind === 'suggested' ? `, akıllı öneri: ${side === 'out' ? 'çıkması önerilen oyuncu' : 'girmesi önerilen yedek'}`
    : mark.kind === 'stale' ? `, akıllı öneri ${mark.forName} içindi` : '';

export const SubPickerFlow: React.FC<{
  slots: LineupSlot[]; bench: Player[]; subsLeft: number; windowsLeft: number;
  pending: readonly { outId: string; inId: string }[]; riskIds: ReadonlySet<string>; ruleset?: MatchRuleset;
  canSubstitute: boolean; unavailableNotice?: string; suggestionsEnabled: boolean; suggestion: SubstitutionDecision | null; playerRows: MatchStats['playerRows'];
  onConfirm: (outId: string, inId: string) => string | null; onCancel: () => void;
  /** Hızlı değişiklik bandından açıldığında öneri çifti önceden seçili gelir; onay yine ayrı bir dokunuş ister. */
  preselectSuggestion?: boolean;
  /** Sakatlık kararından açıldığında yalnız bu sakat oyuncu seçili gelir (sahada, sakat ve sırada değilse). Komut üretmez. */
  preselectOutId?: string | null;
}> = ({ slots, bench, subsLeft, windowsLeft, pending, riskIds, ruleset, canSubstitute, unavailableNotice, suggestionsEnabled, suggestion, playerRows, onConfirm, onCancel, preselectSuggestion = false, preselectOutId = null }) => {
  const resolved = suggestionsEnabled ? resolveSuggestion(suggestion, slots, bench, pending) : null;
  // Yalnız açılışta bir kez hesaplanır; kullanıcı sonradan seçimi serbestçe değiştirir.
  const [pair, setPair] = useState<SubPair>(() => initialSubSelection({ preselectSuggestion, canSubstitute, suggestion: resolved, preselectOutId, slots, pending }));
  const [error, setError] = useState<string | null>(null);
  // Kabul edilen çift ikinci kez gönderilmez (çift tıklama / tekrar dokunma).
  const acceptedPair = useRef<string | null>(null);
  const { outId, inId } = pair;
  const reservedOut = new Set(pending.map((request) => request.outId));
  const reservedIn = new Set(pending.map((request) => request.inId));
  const selectedOutgoing = slots.find((slot) => slot.player.id === outId) ?? null;
  const validSelection = !!outId && !!inId && !reservedOut.has(outId) && !reservedIn.has(inId);
  const linked = isSuggestedPair(resolved, pair);
  const staleFor = resolved && outId && outId !== resolved.out.player.id ? resolved.out.player.name : null;
  const pitchCards = slots.map((slot, index) => ({ slot, card: pitchCardModel(slot, index, playerRows, pending) })).filter(({ slot }) => !slot.sentOff);
  const benchCards = bench.map((player) => ({ player, card: benchCardModel(player, selectedOutgoing, riskIds, ruleset, pending) }));
  const fitCounts = benchFitCounts(benchCards.map(({ card }) => card));
  const summary = subSummaryModel({ slots, bench, pair, playerRows, riskIds, ruleset, pending, suggestion: resolved });
  const timing = subTimingNote({ canSubstitute, subsLeft, windowsLeft, pendingCount: pending.length, unavailableNotice });
  const selectOut = (id: string) => { setPair((current) => ({ ...current, outId: id })); setError(null); };
  const selectIn = (id: string) => { setPair((current) => ({ ...current, inId: id })); setError(null); };
  const applySuggestion = () => { if (resolved) { setPair({ outId: resolved.out.player.id, inId: resolved.incoming.id }); setError(null); } };
  const confirm = (event: React.MouseEvent<HTMLButtonElement>) => {
    if (!outId || !inId) return;
    const key = `${outId}>${inId}`;
    if (acceptedPair.current === key) return;
    const rejection = onConfirm(outId, inId);
    setError(rejection);
    if (rejection) return;
    acceptedPair.current = key;
    swallowRepeatTap(event);
  };
  const cancel = (event: React.MouseEvent<HTMLButtonElement>) => { swallowRepeatTap(event); onCancel(); };
  const recFit = resolved ? subFit(resolved.incoming, resolved.out.slotGroup) : null;
  const recEntry = resolved ? benchCardModel(resolved.incoming, resolved.out, riskIds, ruleset, pending).entryFitness : 0;
  // The dock is sticky at the bottom of the drawer and covers the scroller's lower edge. The browser only scrolls a focused card
  // when it is outside the visible scrollport, so the scroller needs a scroll-padding as tall as the dock (plus its fade).
  const deskRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const desk = deskRef.current;
    const dock = desk?.querySelector<HTMLElement>('.sub-desk__dock');
    if (!desk || !dock) return;
    let scroller = desk.parentElement;
    while (scroller && !/(auto|scroll)/.test(getComputedStyle(scroller).overflowY)) scroller = scroller.parentElement;
    if (!scroller) return;
    const target = scroller;
    // Measured, not assumed: the sticky dock sits above the scroller's bottom edge by the safe-area gap, so the padding is dock height + gap + a 4 px focus margin.
    const apply = () => {
      const box = target.getBoundingClientRect(), d = dock.getBoundingClientRect();
      const gap = Math.max(0, box.bottom - d.bottom);
      target.style.scrollPaddingBottom = `${Math.ceil(d.height + gap) + 4}px`;
    };
    apply();
    if (typeof ResizeObserver === 'undefined') return () => { target.style.scrollPaddingBottom = ''; };
    const observer = new ResizeObserver(apply);
    observer.observe(dock);
    return () => { observer.disconnect(); target.style.scrollPaddingBottom = ''; };
  }, []);
  return (
    <div ref={deskRef} className="sub-desk m26-in">
      <div className="sub-desk__status">
        <div className="sub-desk__counts" data-testid="sub-availability"><b>{subsLeft}</b> Hak · <b>{windowsLeft}</b> Durak{pending.length > 0 ? <> · <b>{pending.length}</b> Sırada</> : ''}{windowsLeft === 0 && canSubstitute ? ' · Bu anda değişiklik yapılabilir.' : ''}</div>
        {hasMatchFlowV8(ruleset) && (
          <div className="sub-desk__meters" aria-hidden="true" data-testid="sub-ifab-meters">
            <div><div className="sub-desk__meter-label">Hak · {subsLeft}/5</div><div className="sub-desk__meter-track">{[0, 1, 2, 3, 4].map((i) => <i key={i} className={i < subsLeft ? 'is-on' : ''} />)}</div></div>
            <div><div className="sub-desk__meter-label">Durak · {windowsLeft}/3</div><div className="sub-desk__meter-track sub-desk__meter-track--windows">{[0, 1, 2].map((i) => <i key={i} className={i < windowsLeft ? 'is-on' : ''} />)}</div></div>
          </div>
        )}
        <p className="sub-desk__timing" data-testid="sub-timing" data-tone={timing.tone}><DeskIcon id="timer" /><span>{timing.text} Aynı duraktaki değişiklikler tek durak sayılır.</span></p>
      </div>
      {unavailableNotice && <p role="status" className="sub-desk__notice">{unavailableNotice}</p>}
      {pending.length > 0 && <div role="status" className="live-sub__queued sub-desk__queued">
        <b>Sıradaki değişiklikler</b> · Henüz sahaya uygulanmadı; aynı durakta işlenecek.
        <ul>{pending.map(({ outId: outgoing, inId: incoming }) => {
          const outgoingSlot = slots.find((slot) => slot.player.id === outgoing);
          const outgoingIndex = slots.findIndex((slot) => slot.player.id === outgoing);
          const incomingPlayer = bench.find((player) => player.id === incoming);
          return <li key={`${outgoing}-${incoming}`}><b>{outgoingSlot ? `#${outgoingSlot.player.kitNumber ?? outgoingIndex + 1} ${outgoingSlot.player.name}` : 'Oyuncu'}</b> <DeskIcon id="arrow" /><span className="sr-only"> yerine </span> <b>{incomingPlayer ? `${incomingPlayer.kitNumber ? `#${incomingPlayer.kitNumber} ` : ''}${incomingPlayer.name}` : 'Yedek'}</b>{outgoingSlot && <small>Çıkan · {matchPositionDetails(outgoingSlot.player, outgoingSlot.slotGroup)}</small>}{incomingPlayer && <small>Giren · Doğal mevki: {positionLabel(incomingPlayer.group)}</small>}</li>;
        })}</ul>
      </div>}
      {suggestionsEnabled && (resolved ? <button type="button" className="sub-suggest" data-testid="sub-ai-suggestion" data-preselected={preselectSuggestion ? 'true' : 'false'} data-linked={linked ? 'true' : 'false'}
        data-out-player-id={resolved.out.player.id} data-in-player-id={resolved.incoming.id} onClick={applySuggestion}>
        <span className="sub-suggest__head"><span><DeskIcon id="starF" />{linked ? 'Akıllı öneri seçili:' : 'Akıllı öneriyi seç:'}</span>{linked && <span className="sub-chip sub-chip--accent"><DeskIcon id="check" />Seçili</span>}</span>
        <span className="sub-suggest__pair"><span>{resolved.out.player.name}</span><DeskIcon id="arrow" /><span className="sr-only"> yerine </span><span>{resolved.incoming.name}</span></span>
        <span className="sub-suggest__reason">Neden: <b>{SUB_REASON_LABEL[resolved.decision.reason]}</b></span>
        <span className="sub-suggest__line">Kondisyon: çıkan %{fitnessPercent(resolved.out.liveFitness)}, giren %{recEntry} · {recFit} mevki: doğal mevki {positionLabel(resolved.incoming.group)}, maç görevi {positionLabel(resolved.out.slotGroup)}.</span>
        <span className="sub-suggest__line">Hücum {formatProfileDelta(resolved.decision.attackChange)} · Savunma {formatProfileDelta(resolved.decision.defenceChange)}</span>
        {staleFor && <span className="sub-suggest__stale" data-testid="sub-suggestion-stale">Bu öneri {staleFor} içindi; seçtiğin oyuncu için motor ayrı bir öneri hesaplamadı.</span>}
      </button> : canSubstitute && <p className="sub-desk__empty">Şu an belirgin bir uygun öneri yok; oyuncuları kendin seçebilirsin.</p>)}
      <section className="sub-desk__section">
        <h3 className="sub-desk__heading"><span><i aria-hidden="true">1</i>Sahadan çıkacak oyuncu</span></h3>
        <div className="sub-desk__grid grid grid-cols-2 gap-1" role="group" aria-label="Sahadaki oyuncular: çıkacak oyuncuyu seç">
          {pitchCards.map(({ slot, card }) => {
            const mark = pitchSuggestionMark(card.id, resolved, pair);
            return <SubPitchCard key={card.id} card={card} selected={outId === card.id} mark={mark} onSelect={() => selectOut(card.id)}
              label={`Forma numarası ${card.shirt}, ${card.name}, ${matchPositionDetails(slot.player, slot.slotGroup)}, maç notu ${card.rating} / 10, kondisyon yüzde ${card.fitness}${card.injured ? ', sakat' : ''}${card.yellow ? ', sarı kartlı' : ''}${card.queued ? ', değişikliği sırada' : ''}${suggestionLabel(mark, 'out')}`} />;
          })}
        </div>
      </section>
      <section className="sub-desk__section">
        <h3 className="sub-desk__heading"><span><i aria-hidden="true">2</i>Yedekten girecek oyuncu</span></h3>
        {selectedOutgoing && <p className="sub-desk__context" data-testid="sub-bench-context">
          {selectedOutgoing.player.name} yerine · görev: {positionLabel(selectedOutgoing.slotGroup)} <span>— {fitCounts['Doğal']} doğal · {fitCounts['Yakın']} yakın · {fitCounts['Uyumsuz']} uyumsuz</span>
        </p>}
        <div className="sub-desk__grid grid grid-cols-2 gap-1" role="group" aria-label="Yedek oyuncular: girecek oyuncuyu seç">
          {benchCards.map(({ player, card }) => {
            const mark = benchSuggestionMark(card.id, resolved, pair);
            const positionDetails = selectedOutgoing ? matchPositionDetails(player, selectedOutgoing.slotGroup) : `Doğal mevki: ${card.naturalLabel}`;
            return <SubBenchCard key={card.id} card={card} selected={inId === card.id} mark={mark} onSelect={() => selectIn(card.id)}
              label={`${card.shirt !== null ? `Forma numarası ${card.shirt}, ` : ''}${card.name}, ${positionDetails}, genel puan ${card.gen}, oyuna giriş kondisyonu yüzde ${card.entryFitness}${card.needleApproved ? ', sakatlık riski, iğne onaylı' : ''}${card.riskLimit ? ', giriş kondisyonu en fazla yüzde 50' : ''}${card.fit ? `, mevki uyumu ${card.fit}: ${card.fitExplanation}` : ''}${card.queued ? ', değişikliği sırada' : ''}${suggestionLabel(mark, 'in')}`} />;
          })}
        </div>
        {benchCards.some(({ card }) => card.riskLimit) && <p className="sub-desk__footnote"><DeskIcon id="alert" /><span>İğne onaylı sakat yedek, oyuna en fazla %50 kondisyonla girer.</span></p>}
      </section>
      <div className="sub-desk__dock">
        <SubSummary summary={summary} />
        <p className="sr-only" aria-live="polite" aria-atomic="true">{subSummarySentence(summary)}</p>
        <div className="sub-desk__confirm">
          {error && <p role="alert" className="sub-desk__error">{error}</p>}
          <div className="sub-picker__actions">
            <Btn variant="secondary" onClick={cancel}>İptal</Btn>
            <Btn variant="amber" disabled={!validSelection || !canSubstitute} onClick={confirm}>Onayla</Btn>
          </div>
        </div>
      </div>
    </div>
  );
};
