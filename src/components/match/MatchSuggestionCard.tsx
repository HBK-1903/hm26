// HM26 — P2.2 maç raporu kartı: rakip önerisinin kararı, bedeli ve maçın gerçek sayıları.
// Nedensellik iddiası yok: sayılar maçın motor çıktısıdır; öneri olmasaydı ne olacağı ölçülmez.
import React from 'react';
import { Card } from '../ui/kit';
import type { MatchSuggestionDecision } from '../../types';

export interface SuggestionEvidenceInput {
  mySide: 'home' | 'away';
  wideH: number; wideA: number;
  pressWinsH: number; pressWinsA: number;
  shotsH: number; shotsA: number;
}

export const MatchSuggestionCard: React.FC<{ decision: MatchSuggestionDecision; evidence: SuggestionEvidenceInput }> = ({ decision, evidence }) => {
  const mine = evidence.mySide === 'home';
  const pick = (h: number, a: number) => ({ for: mine ? h : a, against: mine ? a : h });
  const wide = pick(evidence.wideH, evidence.wideA);
  const press = pick(evidence.pressWinsH, evidence.pressWinsA);
  const shots = pick(evidence.shotsH, evidence.shotsA);
  const rows = [
    { label: 'Kanat hücumu (sizin – rakip)', value: `${wide.for} – ${wide.against}` },
    { label: 'Pres kazanımı (sizin – rakip)', value: `${press.for} – ${press.against}` },
    { label: 'Şut (sizin – rakip)', value: `${shots.for} – ${shots.against}` },
  ];
  return (
    <div data-testid="match-suggestion-card">
      <Card>
        <div className="text-[11px] text-muted uppercase tracking-[0.08em]">Rakip önerisi · {decision.accepted ? 'uygulandı' : 'reddedildi'}</div>
        <p className="text-primary font-bold text-[13px] mt-1.5">{decision.title}</p>
        <p className="text-secondary text-[11.5px] mt-0.5 leading-snug">
          {decision.accepted ? `Bu maçta uygulanan değişiklik: ${decision.changeLabels.join(' · ')}.` : 'Öneri reddedildi; maç planın aynen kullanıldı.'}
        </p>
        <p className="text-warn text-[11.5px] mt-1.5 leading-snug" data-testid="match-suggestion-cost"><b>Bedel:</b> {decision.cost}</p>
        <dl className="mt-2.5 space-y-1">
          {rows.map((row) => (
            <div key={row.label} className="flex items-baseline justify-between gap-3 text-[12px] border-b border-line/40 last:border-0 py-1">
              <dt className="text-secondary">{row.label}</dt>
              <dd className="num font-bold text-right text-primary">{row.value}</dd>
            </div>
          ))}
        </dl>
        <p className="text-muted text-[10.5px] leading-snug mt-2.5 pt-2 border-t border-line/50">
          Bu sayılar maçın motor çıktısıdır. Öneri olmasaydı sonucun ne olacağı ölçülmez; sonuç için nedensellik iddiası yoktur.
        </p>
      </Card>
    </div>
  );
};
