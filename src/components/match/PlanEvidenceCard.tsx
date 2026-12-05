// HM26 — Maç raporu "Karar → Kanıt → Sonuç" kartı. Veri src/data/matchEvidence.ts'den gelir.
import React from 'react';
import { Card } from '../ui/kit';
import type { EvidenceTone, PlanEvidence } from '../../data/matchEvidence';

const TONE_CLASS: Record<EvidenceTone, string> = { ok: 'text-ok', danger: 'text-danger', neutral: 'text-primary' };

export const PlanEvidenceCard: React.FC<{ evidence: PlanEvidence }> = ({ evidence }) => (
  <div data-testid="plan-evidence-card">
    <Card>
      <div className="text-[11px] text-muted uppercase tracking-[0.08em]">Karar → Kanıt → Sonuç</div>

      <section aria-labelledby="plan-evidence-decision" className="mt-2.5">
        <h3 id="plan-evidence-decision" className="text-[11px] text-secondary font-bold">1 · Karar: seçili plan</h3>
        {evidence.decision ? (
          <>
            <p className="text-primary font-bold text-[13px] mt-1">{evidence.decision.title}</p>
            <p className="text-secondary text-[11.5px] mt-0.5 leading-snug">{evidence.decision.details.join(' · ')}</p>
          </>
        ) : (
          <p className="text-secondary text-[12px] mt-1">Kayıtlı plan yok.</p>
        )}
      </section>

      <section aria-labelledby="plan-evidence-proof" className="mt-3">
        <h3 id="plan-evidence-proof" className="text-[11px] text-secondary font-bold">2 · Kanıt: maç verisi</h3>
        <dl className="mt-1 space-y-1">
          {evidence.evidence.map((row) => (
            <div key={row.label} className="flex items-baseline justify-between gap-3 text-[12px] border-b border-line/40 last:border-0 py-1">
              <dt className="text-secondary">{row.label}</dt>
              <dd className={`num font-bold text-right ${TONE_CLASS[row.tone]}`}>{row.value}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section aria-labelledby="plan-evidence-result" className="mt-3">
        <h3 id="plan-evidence-result" className="text-[11px] text-secondary font-bold">3 · Sonuç</h3>
        <p className="text-primary text-[13px] font-bold mt-1">{evidence.outcome.scoreLine} · {evidence.outcome.headline}</p>
        <p className="text-muted text-[11px] mt-0.5">{evidence.outcome.detail}</p>
      </section>

      <p className="text-muted text-[10.5px] leading-snug mt-3 pt-2 border-t border-line/50">{evidence.caveat}</p>
    </Card>
  </div>
);
