// HM26 — UI/UX §5.4 Ana Merkez (v0.7.0: UI Prototip düzeni — kulüp başlığı, maç kartı, metrik grid, kompakt kartlar)
import React, { useState } from 'react';
import { Screen } from '../types';
import { useGame, dayToDate } from '../store/game';
import { Card, Btn, Badge, Sheet } from '../components/ui/kit';
import { Crest } from '../components/assets/Crest';
import { GameIcon } from '../components/icons';
import { clubById, LEAGUES } from '../data/clubs';
import { InstallBanner, WhatsNewButton } from '../components/ui/InstallBanner';
import { opponentScout } from '../engine/scout';
import { normalizeMyMatches } from '../engine/teamInsights';
import { TrainingGround } from '../components/TrainingGround';
import { firstMatchPlan, firstPlanTacticUndo, seasonFocusCards, type FirstMatchStepId } from '../data/careerFocus';
import { backupReminder, readBackupMarker } from '../data/backupReminder';
import { GAME_PLAN_LABELS } from '../data/tacticLabels';

export const Hub: React.FC<{ go: (s: Screen) => void; onOpenWeekly?: () => void }> = ({ go, onOpenWeekly }) => {
  const g = useGame();
  const [trainingOpen, setTrainingOpen] = useState(false);
  const [jobsOpen, setJobsOpen] = useState(false);
  const [jobSelection, setJobSelection] = useState<string | null>(null);
  const [joblessSelection, setJoblessSelection] = useState<string | null>(null);
  const [jobNotice, setJobNotice] = useState('');
  const next = g.nextFixture;
  const opponent = next ? clubById(next.homeId === g.myClub.id ? next.awayId : next.homeId) : null;
  const daysLeft = next ? Math.max(0, next.day - g.career.day) : 0;
  const isMatchday = daysLeft === 0 && !!next;
  // Rakibin gerçek lig verisi: son 5 maç formu ve lig sırası (yalnız oynanmış fikstürler)
  const oppScout = opponent ? opponentScout(g.fixtures, opponent.id, g.table[g.leagueOf[opponent.id]] ?? []) : null;
  const squadFitRate = Math.round(g.mySquad.filter((p) => p.injuredDays === 0 && p.suspendedMatches === 0).length / Math.max(1, g.mySquad.length) * 100);
  const totalWageB = g.mySquad.reduce((sum, p) => sum + (p.wage ?? 0), 0);
  const wageCapB = Math.round((g.myClub.wageBudget + (g.budget?.wbExtra ?? 0)) * 1000);
  const wageOverCap = totalWageB > wageCapB;
  const wageRatioRaw = wageCapB > 0 ? totalWageB / wageCapB * 100 : totalWageB > 0 ? 100 : 0;
  const wageRatio = Math.round(wageRatioRaw);
  const wageRatioLabel = wageOverCap && wageRatio === 100 ? wageRatioRaw.toFixed(2).replace('.', ',') : String(wageRatio);
  const priority = g.inbox.find((m) => m.kind === 'kritik' && !m.read) ?? g.inbox.find((m) => !m.read);
  const tf = g.career.trainingFocus ?? { area: 'Teknik' as const, intensity: 'normal' as const, sinceDay: 1 };
  const tlvl = (g.career.clubFacilities ?? g.myClub.facilities).training;
  // İlk maç rehberi ve kariyer odak kartları: yalnız mevcut kayıt durumundan türetilir.
  const firstPlan = firstMatchPlan({
    career: g.career,
    leagueMatchesPlayed: (g.matchReports ?? []).filter((match) => match.comp === 'lig').length,
    squad: { total: g.mySquad.length, unavailable: g.mySquad.filter((p) => p.injuredDays > 0 || p.suspendedMatches > 0).length },
    planLabel: g.tactics[0] ? `${GAME_PLAN_LABELS[g.tactics[0].plan]} · ${g.tactics[0].formation}` : null,
  });
  const tacticUndo = firstPlanTacticUndo({ career: g.career, leagueMatchesPlayed: (g.matchReports ?? []).filter((match) => match.comp === 'lig').length });
  const academy = g.career.academyIntake;
  const academyOpen = !!academy && academy.candidates.some((c) => !academy.signed.includes(c.id) && !academy.passed.includes(c.id));
  const academyLeft = academy?.expiresDay !== undefined ? academy.expiresDay - g.career.day : null;
  const project = g.career.pending?.activeProject ?? null;
  // Yedek tazelik hatırlatıcısı: yalnız son dışa aktarma eskiyse görünür (src/data/backupReminder.ts).
  const backupDue = backupReminder({ slot: g.career.slot, day: g.career.day, seasonNo: g.seasonNo, marker: readBackupMarker(g.career.slot) });
  const focusCards = g.career.jobSearch ? [] : seasonFocusCards({
    unavailablePlayers: g.mySquad.filter((p) => p.injuredDays > 0 || p.suspendedMatches > 0).length,
    nextFixtureDaysLeft: next ? daysLeft : null,
    nextOpponent: opponent?.name ?? null,
    activeProject: project ? { fromTo: project.fromTo, daysLeft: project.daysLeft } : null,
    academyDeadlineDaysLeft: academyOpen && academyLeft !== null && academyLeft >= 0 ? academyLeft : null,
    boardGoal: g.myClub.boardGoal ?? null,
    rank: g.boardBudgetRequest.rank ?? null,
    wageRatioPct: wageCapB > 0 ? wageRatioRaw : null,
  });
  const openFirstStep = (id: FirstMatchStepId) => {
    if (id === 'squad') go('squad');
    else if (id === 'tactics') go('tactics');
    else setTrainingOpen(true);
  };
  const dismissFirstPlan = () => g.setCareer((c) => ({ ...c, onboarding: { ...c.onboarding, dismissed: true } }));
  const recentManaged = normalizeMyMatches(g.matchReports ?? [], g.career.clubId, g.seasonNo).filter((match) => match.comp === 'lig').slice(-5);

  const Icon = ({ id, className }: { id: string; className?: string }) => <GameIcon id={id} className={className ?? 'w-4 h-4'} />;

  return (
    <div className="h-full overflow-y-auto no-scrollbar">
      <div className="px-4 pt-4 pb-6 space-y-3">
        {/* Dalga 1 (v0.5): İşsizlik — kovulma sonrası iş teklifleri en üstte bloklar */}
        {g.career.jobSearch && (() => {
          const js = g.career.jobSearch!;
          return (
            <Card accent="var(--c-danger)" className="m26-in !border-danger/60">
              <div className="text-[11px] text-danger uppercase tracking-wide font-bold">İşsizsin — {js.reason}</div>
              <div className="text-primary text-[14px] font-bold mt-1.5">Kariyer devam ediyor: {js.offers.length} kulüp teklif verdi</div>
              <div className="space-y-2 mt-2.5">
                {js.offers.map((cid) => {
                  const c = clubById(cid);
                  const savedBudget = g.career.clubDevelopments?.[cid]?.budget;
                  const amount = savedBudget && Number.isFinite(savedBudget.tb) ? savedBudget.tb : c.transferBudget;
                  const league = g.leagueOf[c.id] ?? c.league;
                  const scout = opponentScout(g.fixtures, c.id, g.table[league] ?? []);
                  return (
                    <div key={cid} className="flex items-center gap-2.5 bg-surface rounded-xl px-3 py-2 border border-line">
                      <Crest club={c} size={30} />
                      <div className="flex-1 min-w-0">
                        <div className="text-primary text-[12.5px] font-bold truncate">{c.name}</div>
                        <div className="text-muted text-[10.5px]">{LEAGUES[league].short} · Güç {c.strength} · {savedBudget ? 'Son kayıtlı TB' : 'Başlangıç TB modeli'} ₺{amount.toFixed(2)}M</div>
                        <div className="text-muted text-[10.5px]">Hedef: {c.boardGoal} · {scout.played && scout.rank !== null ? `${scout.rank}. sıra · ${scout.points} puan` : 'Lig sırası yok'}</div>
                        <div className="text-muted text-[10.5px]">Son lig formu: {scout.form.length ? scout.form.map((result) => result === 'W' ? 'G' : result === 'D' ? 'B' : 'M').join(' – ') : 'Kayıt yok'}</div>
                      </div>
                      <Btn variant="amber" className="!min-h-[38px] !px-3 !text-[12px]" onClick={() => { setJoblessSelection(cid); setJobNotice(''); }}>İncele</Btn>
                    </div>
                  );
                })}
              </div>
              {joblessSelection && js.offers.includes(joblessSelection) && <div className="mt-2 rounded-xl border border-amber/40 bg-base p-3" data-testid="jobless-job-confirm">
                <div className="text-primary text-[12px] font-bold">{clubById(joblessSelection).name} ile sözleşme imzalansın mı?</div>
                <p className="text-secondary text-[11px] mt-1">Eski kulübün varlıkları ve projesi orada kalır; yeni kulübün değerleri devralınır. Kadro atamaları ve eski açık teklifler temizlenir.</p>
                {jobNotice && <p role="status" className="text-warn text-[11px] mt-1">{jobNotice}</p>}
                <div className="flex gap-2 mt-2"><Btn variant="secondary" className="flex-1 !min-h-[40px] !text-[11px]" onClick={() => setJoblessSelection(null)}>Vazgeç</Btn><Btn variant="amber" className="flex-1 !min-h-[40px] !text-[11px]" onClick={() => { const result = g.acceptJob(joblessSelection); if (result.ok) setJoblessSelection(null); else setJobNotice(result.reason ?? 'Teklif kabul edilemedi.'); }}>İmzala</Btn></div>
              </div>}
              <p className="text-muted text-[11px] mt-2">İmzayana dek eski kulübün maçları AI'ya devredilir, gün ilerletilebilir. Önceki kulübün tesisleri ve projesi orada kalır. Daha önce yönetilen kulüplerde son kayıtlı bütçe gösterilir; aradaki AI finansı hesaplanmaz.</p>
              <Btn variant="secondary" className="w-full mt-2 !text-[12px]" onClick={() => go('careerProfile')}>Kariyer geçmişi</Btn>
            </Card>
          );
        })()}

        {!g.career.jobSearch && <>
        {/* Prototip §club-heading: arma + kulüp adı + tarih */}
        <div className="flex items-center gap-3 m26-in">
          <Crest club={g.myClub} size={39} />
          <div className="min-w-0">
            <h1 className="text-primary font-display font-bold text-[22px] tracking-tight leading-tight truncate">{g.myClub.name}</h1>
            <p className="text-muted text-[10.5px] mt-0.5">{dayToDate(g.career.day)} · Sezon {g.seasonNo} {LEAGUES[g.myLeague].short}</p>
          </div>
        </div>

        {/* 1. Günün Önceliği */}
        <Card accent={priority?.kind === 'kritik' ? 'var(--c-danger)' : 'var(--c-accent)'} className="m26-in">
          <div className="m26-overline">Günün Önceliği</div>
          {priority ? (
            <>
              <div className="text-primary font-bold text-[15px] mt-1.5">{priority.title}</div>
              <p className="text-secondary text-[12.5px] leading-snug mt-1 line-clamp-2">{priority.body}</p>
              <div className="flex gap-2 mt-3">
                <Btn variant="amber" className="flex-1 !min-h-touch !text-[13px]" onClick={() => go(priority.kind === 'transfer' || priority.kind === 'yonetim' ? 'club' : 'inbox')}>Şimdi İncele</Btn>
                <Btn variant="secondary" className="!min-h-touch !text-[13px] !px-3" onClick={() => g.setInbox((ms) => ms.map((m) => (m.id === priority.id ? { ...m, read: true } : m)))}>Sonra</Btn>
              </div>
            </>
          ) : (
            <div className="text-primary text-[14px] mt-1.5 py-1">Zorunlu karar yok — kulüp bugün ritminde. ✓</div>
          )}
        </Card>

        {firstPlan.visible && (
          <div data-testid="first-match-plan" className="m26-in">
            <Card accent="var(--c-accent)">
              <div className="flex items-center justify-between gap-2">
                <div className="m26-overline">İlk Maç Planı</div>
                <Badge kind="muted">{firstPlan.doneCount}/{firstPlan.steps.length} tamam</Badge>
              </div>
              <p className="text-secondary text-[11.5px] mt-1.5 leading-snug">İlk lig maçından önce üç kısa adım. İstediğin zaman atlayabilirsin.</p>
              <ol className="mt-2.5 space-y-2">
                {firstPlan.steps.map((step) => (
                  <li key={step.id} className="flex items-center gap-2.5">
                    <span aria-hidden className={`w-5 h-5 shrink-0 rounded-full flex items-center justify-center text-[11px] font-bold ${step.done ? 'bg-ok text-on-accent' : 'border border-line text-muted'}`}>{step.done ? '✓' : ''}</span>
                    <div className="flex-1 min-w-0">
                      <div className={`text-[12.5px] font-bold ${step.done ? 'text-muted line-through' : 'text-primary'}`}>{step.label}</div>
                      <div className="text-muted text-[10.5px] leading-snug" data-testid={step.summary ? 'first-plan-summary' : undefined}>{step.summary ?? step.hint}</div>
                    </div>
                    {!step.done && <Btn variant="secondary" className="!min-h-[36px] !px-2.5 !text-[11px]" onClick={() => openFirstStep(step.id)}>Aç</Btn>}
                  </li>
                ))}
              </ol>
              {tacticUndo && (
                <div data-testid="first-plan-tactic-undo" className="mt-2.5 flex items-center justify-between gap-2 rounded-lg border border-line bg-base/60 px-2.5 py-2">
                  <span className="text-secondary text-[11px] leading-snug">Bugün yaptığın taktik değişikliği geri alınabilir.</span>
                  <Btn variant="secondary" className="!min-h-[36px] !px-2.5 !text-[11px] shrink-0" onClick={() => g.undoFirstPlanTactic()}>Geri al</Btn>
                </div>
              )}
              <div className="flex items-center justify-between gap-2 mt-3">
                <span className="text-muted text-[10.5px] leading-snug">Hazır olunca “Maça kadar” ile olaysız günleri geç.</span>
                <div className="flex items-center gap-3 shrink-0">
                  <WhatsNewButton />
                  <button type="button" onClick={dismissFirstPlan} className="min-h-[36px] shrink-0 text-[11px] text-muted underline">Rehberi kapat</button>
                </div>
              </div>
            </Card>
          </div>
        )}

        {backupDue.due && (
          <div data-testid="backup-reminder" role="status" className="bg-surface border border-warn/50 rounded-card px-3.5 py-2.5 text-[12px] text-secondary leading-snug flex items-start justify-between gap-3">
            <span>{backupDue.text}</span>
            <button type="button" className="shrink-0 text-amber font-bold underline min-h-touch" onClick={() => go('backup')}>Yedekle</button>
          </div>
        )}
        {focusCards.length > 0 && (
          <div data-testid="season-focus" className="grid gap-2 m26-in">
            {focusCards.map((card) => (
              <div key={card.id} className={`bg-surface border rounded-card px-3.5 py-2.5 ${card.tone === 'warn' ? 'border-warn/50' : 'border-line'}`}>
                <div className="text-[10.5px] uppercase tracking-wide font-bold text-muted">{card.title}</div>
                <p className={`text-[12.5px] leading-snug mt-1 ${card.tone === 'warn' ? 'text-warn' : 'text-primary/95'}`}>{card.body}</p>
              </div>
            ))}
          </div>
        )}

        {/* Dalga 7: PWA kurulum daveti */}
        <InstallBanner />

        {/* Prototip §match-card: altın çentik + VS düzeni */}
        <div className="relative overflow-hidden bg-surface border border-line rounded-card p-3.5 m26-in" aria-label="Yaklaşan maç">
          <span className="absolute left-0 top-[17px] bottom-[17px] w-[3px] bg-amber rounded-r" />
          <div className="flex items-center justify-between">
            <span className="text-amber text-[12px] font-extrabold tracking-[0.08em] uppercase">Yaklaşan Maç</span>
            {next && (
              <span className={`text-[10px] font-bold border rounded-md px-1.5 py-0.5 ${isMatchday ? 'bg-amber/10 border-amber/40 text-amber' : 'bg-ok/10 border-ok/30 text-ok'}`}>
                {isMatchday ? 'Maç günü' : `${daysLeft} gün kaldı`}
              </span>
            )}
          </div>
          {next && opponent ? (
            <>
              <p className="text-center text-muted text-[10.5px] mt-2">{dayToDate(next.day)} · {LEAGUES[g.myLeague].name}</p>
              <div className="grid grid-cols-[1fr_38px_1fr] items-center mt-1.5">
                <div className="text-center">
                  <Crest club={clubById(next.homeId)} size={36} className="mx-auto" />
                  <div className="text-[11px] text-primary font-bold leading-tight mt-1 min-h-[28px]">{clubById(next.homeId).short}</div>
                </div>
                <div className="text-muted text-center text-[16px]">—</div>
                <div className="text-center">
                  <Crest club={clubById(next.awayId)} size={36} className="mx-auto" />
                  <div className="text-[11px] text-primary font-bold leading-tight mt-1 min-h-[28px]">{clubById(next.awayId).short}</div>
                </div>
              </div>
              <p className="text-center text-muted text-[10.5px] mt-1">{clubById(next.homeId).stadium} · {next.homeId === g.myClub.id ? 'Ev sahibi' : 'Deplasman'}</p>
              <div className="mt-2 flex items-center gap-1.5 justify-center flex-wrap">
                <Badge kind={oppScout && oppScout.form.length ? 'info' : 'muted'}>
                  Rakip lig formu: {oppScout && oppScout.form.length ? oppScout.form.map((r) => (r === 'W' ? 'G' : r === 'D' ? 'B' : 'M')).join('─') : '—'}
                </Badge>
                {oppScout && oppScout.rank !== null && <Badge kind="muted">Lig sırası: {oppScout.rank}</Badge>}
                <Badge kind="muted">Rakip güç: {opponent.strength}</Badge>
              </div>
              <div className="flex gap-2 mt-3">
                <Btn variant="secondary" className="flex-1 !min-h-[42px] !text-[12px]" onClick={() => go('matchPrep')}>Rakip Analizi</Btn>
                <Btn variant="amber" className="flex-1 !min-h-[42px] !text-[12px]" onClick={() => go('matchPrep')}>Maç Merkezine Git</Btn>
              </div>
            </>
          ) : (
            <div className="text-secondary text-[13px] py-2 mt-1">Planlanmış resmî maç yok.</div>
          )}
        </div>

        {/* Prototip §metrics: 2x2 — TB / sezon hedefi / maaş barı / kadro barı */}
        <div className="grid grid-cols-2 gap-2 m26-in" aria-label="Kulüp özeti">
          <button onClick={() => go('club')} className="text-left bg-surface border border-line rounded-card px-3 py-2.5 min-h-[64px]">
            <div className="text-muted text-[10px] mb-1">Transfer bütçesi</div>
            <div className="num text-primary font-extrabold text-[19px] leading-none">₺{(g.budget?.tb ?? g.myClub.transferBudget).toFixed(3)}<span className="text-muted text-[11px] font-normal"> M</span></div>
          </button>
          <button onClick={() => go('comps')} className="text-left bg-surface border border-line rounded-card px-3 py-2.5 min-h-[64px]">
            <div className="text-muted text-[10px] mb-1">Sezon hedefi</div>
            <div className="text-primary font-extrabold text-[17px] leading-tight mt-0.5">{g.myClub.boardGoal}</div>
          </button>
          <button onClick={() => go('club')} data-testid="hub-wage-usage" className="text-left bg-surface border border-line rounded-card px-3 py-2.5 min-h-[64px]">
            <div className="text-muted text-[10px] mb-1 flex items-center justify-between"><span>Maaş kullanımı</span></div>
            <div className={`num font-extrabold text-[19px] leading-none ${wageOverCap ? 'text-danger' : 'text-primary'}`}>%{wageRatioLabel}</div>
            {wageOverCap && <div className="text-danger text-[10px] mt-1">Tavan aşıldı</div>}
            <div className="h-[3px] bg-line rounded-full mt-2 overflow-hidden"><span className={`block h-full rounded-full ${wageOverCap ? 'bg-danger' : wageRatio > 90 ? 'bg-warn' : 'bg-ok'}`} style={{ width: `${Math.max(0, Math.min(100, wageRatio))}%` }} /></div>
          </button>
          <button onClick={() => go('squad')} className="text-left bg-surface border border-line rounded-card px-3 py-2.5 min-h-[64px]">
            <div className="text-muted text-[10px] mb-1">Kadro uygunluğu</div>
            <div className="num text-primary font-extrabold text-[19px] leading-none">%{squadFitRate}</div>
            <div className="h-[3px] bg-line rounded-full mt-2 overflow-hidden"><span className="block h-full bg-ok rounded-full" style={{ width: `${squadFitRate}%` }} /></div>
          </button>
        </div>

        <Card className="m26-in">
          <div data-testid="career-pulse" className="flex items-center justify-between gap-2"><div className="m26-overline">Yönetim nabzı</div><Badge kind={(g.career.boardConfidence ?? 70) < 40 ? 'warn' : 'info'}>Güven %{g.career.boardConfidence ?? 70}</Badge></div>
          <p className="text-secondary text-[11.5px] mt-2 leading-snug">Hedef: {g.myClub.boardGoal} · {g.boardBudgetRequest.rank === null ? 'Henüz lig sırası yok' : `${g.boardBudgetRequest.rank}. sıra (${g.boardBudgetRequest.matches} kulüp maçı)`}.</p>
          <p className="text-muted text-[11px] mt-1">Senin kaydedilen son lig maçların: {recentManaged.length ? recentManaged.map((match) => match.result === 'W' ? 'G' : match.result === 'D' ? 'B' : 'M').join(' – ') : 'Henüz kayıt yok'}.</p>
          {g.career.pendingCultureIssue ? <p className="text-warn text-[11px] mt-1">Karar bekliyor: {g.career.pendingCultureIssue.headline}</p>
            : <p className="text-muted text-[11px] mt-1">Ek bütçe: {g.boardBudgetRequest.blockedReason ?? (g.boardBudgetRequest.approved ? 'Koşullar sağlanıyor; talep senin onayına bağlı.' : g.boardBudgetRequest.reasons[0] ?? 'Yönetim değerlendirecek.')}</p>}
          <Btn variant="secondary" className="w-full mt-2 !min-h-[40px] !text-[11px]" onClick={() => go('club')}>Yönetim ve kulüp kararları →</Btn>
        </Card>
        <Card className="m26-in">
          <div className="flex items-center justify-between gap-2"><div className="text-primary text-[12.5px] font-bold">Kariyer fırsatları</div><Badge kind="muted">{g.careerOpportunities.offers.length} aday</Badge></div>
          <p className="text-secondary text-[11px] mt-1 leading-snug">{g.careerOpportunities.reason ?? 'Kayıtlı lig performansına ve güncel lige göre kulüpleri değerlendir.'}</p>
          <Btn variant="secondary" className="w-full mt-2 !min-h-[40px] !text-[11px]" disabled={!g.careerOpportunities.offers.length} onClick={() => { setJobSelection(null); setJobNotice(''); setJobsOpen(true); }}>Fırsatları incele →</Btn>
        </Card>

        {/* Dalga 7: Kadro üst sınırı uyarısı */}
        {(() => {
          const n = g.mySquad.length;
          if (n < 28) return null;
          const hard = n >= 30;
          return (
            <button onClick={() => go('market')} className="w-full text-left m26-in">
              <div className={`rounded-card border px-3.5 py-2.5 text-[12.5px] font-semibold ${hard ? 'bg-danger/15 border-danger/60 text-danger' : 'bg-warn/10 border-warn/50 text-warn'}`}>
                {hard ? '⛔ Kadro üst sınırına ulaşıldı (30/30).' : `⚠ Kadro doluyor (${n}/30).`} Yeni transfer için önce oyuncu sat ya da kirala →
              </div>
            </button>
          );
        })()}

        {/* Revir + cezalı şeritleri */}
        {(() => {
          const sus = g.mySquad.filter((p) => p.suspendedMatches > 0);
          if (!sus.length) return null;
          return (
            <Card className="m26-in !border-danger/50">
              <div className="m26-overline !text-danger">🟨 Cezalılar ({sus.length})</div>
              <div className="space-y-1 mt-1.5">
                {sus.slice(0, 4).map((p) => (
                  <div key={p.id} className="flex items-center gap-2 text-[12px]">
                    <span className="w-4 h-4 text-danger">■</span>
                    <span className="text-primary font-semibold flex-1">{p.name.split(' ').slice(-1)[0]}</span>
                    <span className="text-danger num font-bold">{Math.max(1, Math.round(p.suspendedMatches))} maç</span>
                  </div>
                ))}
                {sus.length > 4 && <div className="text-muted text-[11px]">+{sus.length - 4} diğer</div>}
              </div>
            </Card>
          );
        })()}
        {(() => {
          const inj = g.mySquad.filter((p) => p.injuredDays > 0);
          if (!inj.length) return null;
          return (
            <Card className="m26-in !border-warn/50">
              <div className="text-[12px] text-warn uppercase tracking-[0.08em] font-bold">Revir ({inj.length})</div>
              <div className="space-y-1 mt-1.5">
                {inj.slice(0, 4).map((p) => (
                  <div key={p.id} className="flex items-center gap-2 text-[12px]">
                    <span className="w-4 h-4 text-warn">•</span>
                    <span className="text-primary font-semibold flex-1">{p.name.split(' ').slice(-1)[0]}</span>
                    <span className="text-secondary text-[11px]">{p.injury?.name ?? 'Sakatlık'}</span>
                    <span className="text-warn num font-bold">{p.injury?.daysRemaining ?? p.injuredDays} gün</span>
                  </div>
                ))}
                {inj.length > 4 && <div className="text-muted text-[11px]">+{inj.length - 4} diğer</div>}
              </div>
            </Card>
          );
        })()}

        {/* Prototip §compact tap-cards: antrenman + manşet kısayolu */}
        {!g.career.jobSearch && (
          <button type="button" data-testid="hub-training" onClick={() => setTrainingOpen(true)} className="w-full text-left bg-surface border border-line rounded-card p-3 flex items-center gap-2.5 m26-in">
            <span className="w-9 h-9 rounded-lg border border-line bg-amber/5 flex items-center justify-center text-amber shrink-0"><Icon id="tactics" className="w-[18px] h-[18px]" /></span>
            <span className="flex-1 min-w-0">
              <span className="block text-primary text-[12.5px] font-bold">Haftalık antrenman</span>
              <span className="block text-muted text-[10.5px] mt-0.5">{tf.area} · {tf.intensity === 'hafif' ? 'Hafif' : tf.intensity === 'yogun' ? 'Yoğun' : 'Normal'} · Tesis {tlvl}/5</span>
            </span>
            <Icon id="settings" className="w-4 h-4 text-muted" />
          </button>
        )}
        <button type="button" data-testid="hub-career-story" onClick={() => go('careerProfile')} className="w-full text-left bg-surface border border-line rounded-card p-3 flex items-center gap-2.5 m26-in">
          <span className="w-9 h-9 rounded-lg border border-line bg-amber/5 flex items-center justify-center text-amber shrink-0"><Icon id="profile" className="w-[18px] h-[18px]" /></span>
          <span className="flex-1 min-w-0"><span className="block text-primary text-[12.5px] font-bold">Kariyer hikâyesi</span><span className="block text-muted text-[10.5px] mt-0.5">Kayıtlı maçlar, transferler ve kupalar</span></span>
          <span className="text-muted" aria-hidden="true">›</span>
        </button>
        <button type="button" onClick={() => onOpenWeekly ? onOpenWeekly() : go('newsroom')} data-testid="hub-weekly-paper"
          className="w-full min-h-[72px] text-left rounded-card border border-[#bd9a5c] overflow-hidden relative flex items-center gap-3 px-3 py-2.5"
          style={{ background: "linear-gradient(90deg,rgba(20,36,25,.97),rgba(20,36,25,.72)),url('/assets/transfer/stadium.webp') center/cover" }}>
          <span className="gi-on-light w-10 h-10 rounded-lg border border-[#cfb57f]/70 bg-[#e9ddc1] flex items-center justify-center text-[#4a3d29] shrink-0" aria-hidden="true"><span className="w-5 h-5"><Icon id="news" className="w-5 h-5" /></span></span>
          <span className="flex-1 min-w-0"><span className="block text-[#e1c992] text-[9px] font-black tracking-wider">YENİ SAYI · GÜN {g.career.day}</span><span className="block text-[#fff6df] text-[13px] font-bold">Haftanın Futbol Gazetesi</span><span className="block text-[#e1dccd] text-[10px]">Sonuçlar · transferler · form</span></span>
          <span className="text-[#f5d690] font-black" aria-hidden="true">→</span>
        </button>
        <button onClick={() => go('newsroom')} className="w-full text-left bg-surface border border-line rounded-card p-3 flex items-center gap-2.5 m26-in">
          <span className="w-9 h-9 rounded-lg border border-line bg-amber/5 flex items-center justify-center text-amber shrink-0"><Icon id="news" className="w-[18px] h-[18px]" /></span>
          <span className="flex-1 min-w-0">
            <span className="block text-primary text-[12.5px] font-bold">Manşetler · Saha Defteri</span>
            <span className="block text-muted text-[10.5px] mt-0.5">{g.matchReports?.[0] ? `Son teyitli maç: ${clubById(g.matchReports[0].homeId).short} ${g.matchReports[0].hg}–${g.matchReports[0].ag} ${clubById(g.matchReports[0].awayId).short}` : 'Maç manşetleri, lig nabzı ve haftanın 11’i'}</span>
          </span>
          <span className="text-[10px] font-bold bg-amber/10 border border-amber/40 text-amber rounded-md px-1.5 py-0.5 shrink-0">Aç →</span>
        </button>

        {/* Diğer Gelişmeler */}
        <Card className="m26-in">
          <div className="m26-overline mb-2">Diğer Gelişmeler</div>
          {[
            ['chart', 'Rakip raporu maç haftasında otomatik düşecek.'],
            ['club', g.career.pending.activeProject ? 'Aktif tesis projesi yürüyor — Kulüp ekranından izleyebilirsin.' : 'Yönetim tesis/stadyum proje talebine açık.'],
            ['market', `Piyasa ritmi Dengeli seçildi — sıradaki güncelleme ${6 - (g.career.day % 7)} gün sonra.`],
          ].map(([i, t]) => (
            <div key={t} className="flex items-start gap-2.5 py-1.5 text-[12.5px] text-secondary leading-snug">
              <Icon id={i as string} className="w-4 h-4 mt-0.5 text-muted" /><span>{t}</span>
            </div>
          ))}
        </Card>
        </>}
      </div>

      <Sheet open={jobsOpen && !g.career.jobSearch} onClose={() => { setJobsOpen(false); setJobSelection(null); }} title="Kariyer fırsatları">
        <div className="space-y-2.5 pb-2" data-testid="career-opportunities">
          <p className="text-muted text-[11px] leading-snug">Bu yerel model, kaydedilen lig maçların ve güncel lig tablolarına göre adaylar sunar; AI teknik direktör boşlukları veya görüşme sonucu simüle edilmez. Üst lig için en az 5 kayıtlı lig maçı, ilk 4 ve %70 güven gerekir. Kulüp değişiminden sonra 30 gün beklenir.</p>
          {jobNotice && <p role="status" className="text-warn text-[11px]">{jobNotice}</p>}
          {jobSelection ? (() => {
            const option = g.careerOpportunities.offers.find((item) => item.club.id === jobSelection);
            if (!option) return <p className="text-warn text-[12px]">Bu fırsat artık geçerli değil. Paneli kapatıp tekrar incele.</p>;
            return <div className="rounded-xl border border-amber/40 bg-base p-3" data-testid="career-job-confirm">
              <div className="text-primary text-[14px] font-bold">{option.club.name} görevini kabul et?</div>
              <p className="text-secondary text-[11.5px] mt-2 leading-snug">Mevcut kulübünün bütçesi, tesisleri, stadyumu, devam eden projesi ve kararları orada kalır. Yeni kulübün kayıtlı varlıkları veya başlangıç değerleri açılır; kadro atamaları ve eski açık teklifler temizlenir. Bu işlem mevcut görevi bitirir.</p>
              <div className="flex gap-2 mt-3"><Btn variant="secondary" className="flex-1 !text-[11px]" onClick={() => setJobSelection(null)}>Vazgeç</Btn><Btn variant="amber" className="flex-1 !text-[11px]" onClick={() => { const result = g.acceptCareerOpportunity(option.club.id); if (result.ok) { setJobsOpen(false); setJobSelection(null); } else setJobNotice(result.reason ?? 'Görev değiştirilemedi.'); }}>Görevi kabul et</Btn></div>
            </div>;
          })() : g.careerOpportunities.offers.map((option) => {
            const club = option.club;
            const saved = g.career.clubDevelopments?.[club.id];
            const scout = opponentScout(g.fixtures, club.id, g.table[option.league] ?? []);
            return <div key={club.id} className="rounded-xl border border-line bg-base p-3" data-job-club={club.id}>
              <div className="flex items-center gap-2"><Crest club={club} size={28} /><div className="min-w-0"><div className="text-primary font-bold text-[12px]">{club.name}</div><div className="text-muted text-[10.5px]">{LEAGUES[option.league].short} · {option.rank === null ? 'Lig sırası yok' : `${option.rank}. sıra · ${option.points} puan · ${option.matches} maç`}</div></div></div>
              <p className="text-secondary text-[11px] mt-2">Hedef: {club.boardGoal} · Güç {club.strength} · {saved?.budget ? 'Son kayıtlı bütçe' : 'Başlangıç bütçesi modeli'} ₺{(saved?.budget?.tb ?? club.transferBudget).toFixed(3)}M</p>
              <p className="text-muted text-[10.5px] mt-1">Lig formu: {scout.form.length ? scout.form.map((result) => result === 'W' ? 'G' : result === 'D' ? 'B' : 'M').join(' – ') : 'Henüz kayıt yok'}{saved?.activeProject ? ` · Proje: ${saved.activeProject.daysLeft} gün` : ''}</p>
              <Btn variant="secondary" className="w-full mt-2 !min-h-[40px] !text-[11px]" onClick={() => setJobSelection(club.id)}>Bu görevi değerlendir</Btn>
            </div>;
          })}
        </div>
      </Sheet>

      {/* Prototip §training sheet: uzun ayar ana ekrandan panele taşındı */}
      <Sheet open={trainingOpen} onClose={() => setTrainingOpen(false)} title="Haftalık Antrenman">
        <div className="space-y-4 pb-2">
          <p className="text-muted text-[12px] leading-relaxed">Pazartesi sabahı işlenir: gençler (&lt;24) odak alanında hızlanır; yoğun tempo fitness bedeli getirir, tesis seviyesi verimi büyütür.</p>
          <div>
            <div className="text-[12px] font-bold text-primary mb-2">Antrenman odağı</div>
            <div className="flex gap-1.5 flex-wrap">
              {(['Teknik', 'Hücum', 'Defans', 'Fizik', 'Zekâ'] as const).map((a) => (
                <button key={a} type="button" aria-pressed={tf.area === a} onClick={() => g.setTrainingFocus({ ...tf, area: a, sinceDay: g.career.day })}
                  className={`px-3 min-h-[42px] rounded-lg text-[12px] font-bold border ${tf.area === a ? 'bg-amber text-on-accent border-amber' : 'bg-surface text-secondary border-line'}`}>{a}</button>
              ))}
            </div>
          </div>
          <div>
            <div className="text-[12px] font-bold text-primary mb-2">Yoğunluk</div>
            <div className="flex gap-1.5">
              {(['hafif', 'normal', 'yogun'] as const).map((iv) => (
                <button key={iv} type="button" aria-pressed={tf.intensity === iv} onClick={() => g.setTrainingFocus({ ...tf, intensity: iv, sinceDay: g.career.day })}
                  className={`flex-1 min-h-[42px] rounded-lg text-[12px] font-bold border ${tf.intensity === iv ? 'bg-amber text-on-accent border-amber' : 'bg-surface text-secondary border-line'}`}>
                  {iv === 'hafif' ? 'Hafif' : iv === 'normal' ? 'Normal' : 'Yoğun'}
                </button>
              ))}
            </div>
          </div>
          <TrainingGround club={g.myClub} squad={g.mySquad} focus={tf} level={tlvl} reducedMotion={g.career.settings.reduceMotion} />
          <p className="text-muted text-[10.5px] leading-snug border-l-2 border-amber bg-amber/5 rounded px-3 py-2.5">Tesis: {tlvl}/5 — tesis yatırımı antrenman verimini büyütür (Kulüp › Tesisler).</p>
          <Btn variant="amber" className="w-full" onClick={() => setTrainingOpen(false)}>Özeti güncelle ✓</Btn>
        </div>
      </Sheet>
    </div>
  );
};