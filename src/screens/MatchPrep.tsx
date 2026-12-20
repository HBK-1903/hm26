// HM26 — UI/UX §5.12 Maç Hazırlığı kontrol listesi
import React, { useEffect, useRef, useState } from 'react';
import { type DemoFixture, type MatchSuggestionDecision, type TacticPlan, Screen } from '../types';
import { MatchSession } from '../engine/session';
import { restoreLiveCheckpoint, validLiveCheckpoint, type LiveMatchCheckpoint } from '../engine/liveCheckpoint';
import { useGame, dayToDate } from '../store/game';
import { Card, Btn, Badge, Sheet, useFocusTrap } from '../components/ui/kit';
import { MatchDayHeader, MatchDrawer } from '../components/match/MatchDayUI';
import { actionOrigin, CinematicOverlay, type ActionOrigin } from '../components/cinematic/Cinematic';
import { TacticsScreen } from './Tactics';
import { Crest } from '../components/assets/Crest';
import { GameIcon } from '../components/icons';
import { clubById, clubByIdSafe } from '../data/clubs';
import { GAME_PLANS } from '../data/meta';
import { GAME_PLAN_LABELS } from '../data/tacticLabels';
import { DemoMatchResult } from '../store/game';
import { LiveMatch } from './LiveMatch';
import { MatchHighlights } from '../components/match/MatchHighlights';
import { ArrivalScene } from '../components/match/ArrivalScene';
import { MatchBroadcastIntro } from '../components/match/MatchBroadcastIntro';
import { MatchAwardCeremony } from '../components/match/MatchAwardCeremony';
import { selectMatchAward } from '../data/matchAward';
import { buildMatchBrief, type NoteTone } from '../engine/matchDay';
import { buildMatchdayAtmosphere } from '../engine/atmosphere';
import { normalizeClubCulture } from '../data/culture';
import { headToHead } from '../engine/teamInsights';
import { goalMinuteProfile } from '../engine/matchEvents';
import { COMP_LABEL } from '../data/newsroom';
import { opponentScout } from '../engine/scout';
import { buildMatchSuggestion, wingIndex, suggestionDecision, sameFixtureKey, applyMatchSuggestion } from '../engine/matchSuggestion';
import { MatchReport } from './MatchReport';
import { rotationAdvice } from '../engine/squadInsights';
import { autoLineup } from '../engine/profiles';
import { boardToEngine } from '../engine/lineupOrder';
import { activeRiskPlayIds } from '../engine/medical';
import { audio } from '../audio/engine';


export const MatchPrep: React.FC<{ go: (s: Screen) => void; onEndDay?: () => void; onMatchSessionChange?: (active: boolean) => void; onResultSaved?: (origin: ActionOrigin | null) => void }> = ({ go, onEndDay, onMatchSessionChange, onResultSaved }) => {
  const g = useGame();
  const next = g.nextFixture;
  const [prepared, setPrepared] = useState<Set<string>>(new Set(['tactic', 'xi']));
  const [started, setStarted] = useState(false);
  const [activeFixture, setActiveFixture] = useState<DemoFixture | null>(null);
  const [restoredSession, setRestoredSession] = useState<MatchSession | undefined>();
  const [resumeCheckpoint, setResumeCheckpoint] = useState<LiveMatchCheckpoint | undefined>();
  const [resumeError, setResumeError] = useState('');
  const [resumeBusy, setResumeBusy] = useState(false);
  const [activeTacticIdx, setActiveTacticIdx] = useState(0);   // P2 (SPEC Böl.I/7): 5 plan slotu seçilebilir
  const [quick, setQuick] = useState<DemoMatchResult | null>(null);
  // Hızlı sonucun kendi karar bağlamı: sonuç işlendikten sonra Merkez'deki plan/öneri değişebilir, bu yüzden oynamadan önce alınır.
  const [quickSnapshot, setQuickSnapshot] = useState<{ fixture: DemoFixture; plan: TacticPlan | null; suggestion: MatchSuggestionDecision | null } | null>(null);
  const [quickReport, setQuickReport] = useState(false);
  const [quickHighlights, setQuickHighlights] = useState(false);
  const [quickAwardOpen, setQuickAwardOpen] = useState(false);
  const [arrivalOpen, setArrivalOpen] = useState(false);
  const [broadcastOpen, setBroadcastOpen] = useState(false);
  const [broadcastAction, setBroadcastAction] = useState<ActionOrigin | null>(null);
  const [tacticsDesk, setTacticsDesk] = useState<'lineup' | 'setpieces' | null>(null);
  const closeQuick = () => { setQuick(null); setQuickSnapshot(null); setQuickReport(false); setQuickHighlights(false); setQuickAwardOpen(false); go('hub'); };
  const quickRef = useFocusTrap<HTMLDivElement>(!!quick, { lockBody: true, onEscape: closeQuick });
  // "Kaydet ve Günü Bitir": maç commit edilip LiveMatch kapandıktan SONRA gün ilerletilir.
  // Aynı event içinde çağırsak advanceDay fikstürü oynanmamış görüp engel dönerdi;
  // efekt, store yeniden render olduktan sonra taze closure ile çalışmayı garanti eder.
  const [endDayPending, setEndDayPending] = useState(false);
  const endDayConsumed = useRef(false);
  useEffect(() => () => onMatchSessionChange?.(false), [onMatchSessionChange]);
  useEffect(() => {
    if (started && !endDayPending) endDayConsumed.current = false;
  }, [started, endDayPending]);
  useEffect(() => {
    if (!endDayPending || started || endDayConsumed.current) return;
    // The parent can rerender with a new callback before the state update is
    // committed, and StrictMode can replay effects. Consume synchronously so
    // a single saved result cannot advance the career by two days.
    endDayConsumed.current = true;
    setEndDayPending(false);
    if (onEndDay) onEndDay();
    else go('hub');
  }, [endDayPending, started, onEndDay, go]);
  // Do not briefly reveal the next preparation screen between committing the
  // report and advancing the day. It contains unrelated actions under the
  // same touch position as the report footer.
  if (endDayPending && !started) return <div className="matchday-page flex items-center justify-center p-4 text-secondary text-sm" role="status" data-testid="matchday-finalizing">Sonuç kaydedildi, gün ilerletiliyor…</div>;
  // A quick result stays accessible even if it was the final fixture and nextFixture is now null.
  if (quick) {
    // Salt okunur rapor: sonuç zaten sezona işlendi; burada yeniden kaydedilmez, yalnızca karar-kanıt-sonuç gösterilir.
    if (quickReport && quickSnapshot) return <MatchReport result={quick} fixture={quickSnapshot.fixture} plan={quickSnapshot.plan} suggestion={quickSnapshot.suggestion} committed onDone={() => setQuickReport(false)} onBackToMatch={() => setQuickReport(false)} />;
    const quickHome = clubById(quick.homeId);
    const quickAway = clubById(quick.awayId);
    const award = selectMatchAward(quick, g.clubOfPlayer, g.playerOf);
    return <div ref={quickRef} tabIndex={-1} role="dialog" aria-modal="true" aria-label="Hızlı Simülasyon Sonucu" className="matchday-page matchday-quick">
      <MatchDayHeader title="Hızlı Simülasyon Sonucu" onBack={closeQuick} />
      <main className="matchday-quick__scroll">
        <div className="matchday-quick__inner">
          <div className="matchday-result-hero">
            <span className="matchday-eyebrow">SON DÜDÜK <i /> HIZLI SİMÜLASYON</span>
            <div className="matchday-result-score">
              <div><Crest club={quickHome} size={54} variant="full" /><strong>{quickHome.short}</strong></div>
              <div><span className="matchday-result-score__score num">{quick.hg}<em>:</em>{quick.ag}</span><small>MAÇ SONU</small></div>
              <div><Crest club={quickAway} size={54} variant="full" /><strong>{quickAway.short}</strong></div>
            </div>
            <p>{quickHome.name} <span>—</span> {quickAway.name}</p>
          </div>
          <div className="matchday-quick__body">
            <p className="matchday-quick__committed">✓ Sonuç sezona ve tabloya işlendi <span>·</span> xG {quick.xgHome.toFixed(2)} – {quick.xgAway.toFixed(2)}</p>
            <p className="text-secondary text-sm leading-relaxed">{quick.insights[0]}</p>
            {quickSnapshot?.plan && <p className="text-secondary text-[12.5px] leading-relaxed" data-testid="quick-lesson">Ne öğrendim: {GAME_PLAN_LABELS[quickSnapshot.plan.plan]} · {quickSnapshot.plan.formation} planıyla {quick.hg}–{quick.ag} (xG {quick.xgHome.toFixed(2)}–{quick.xgAway.toFixed(2)}). Bu tek maçta birlikte görülen bir veri; planın sonucu nedenlediğini göstermez.</p>}
            {award && !quickAwardOpen && <Btn variant="secondary" testId="quick-open-award" className="w-full" onClick={() => setQuickAwardOpen(true)}>Maçın Adamı Törenini İzle</Btn>}
            {award && quickAwardOpen && <div className="text-left"><MatchAwardCeremony award={award} reducedMotion={g.career.settings.reduceMotion} onClose={() => setQuickAwardOpen(false)} /></div>}
            {quickSnapshot && <Btn variant="secondary" testId="quick-open-report" className="w-full" onClick={() => setQuickReport(true)}>Maç raporu ve karar değerlendirmesi</Btn>}
            {!quickHighlights && <Btn variant="secondary" testId="quick-open-highlights" className="w-full" onClick={() => setQuickHighlights(true)}>Öne Çıkan Anları İzle</Btn>}
            {quickHighlights && <div className="text-left"><MatchHighlights home={quickHome} away={quickAway} homeGoals={quick.hg} awayGoals={quick.ag} events={quick.events ?? []} reduceMotion={g.career.settings.reduceMotion} /></div>}
            <Btn variant="amber" className="w-full" onClick={closeQuick}>Ana Merkez'e Dön</Btn>
          </div>
        </div>
      </main>
    </div>;
  }
  if (started && activeFixture) return <LiveMatch
    fixture={activeFixture}
    tacticIdx={activeTacticIdx}
    checkpoint={resumeCheckpoint}
    restoredSession={restoredSession}
    onExit={() => { onMatchSessionChange?.(false); setStarted(false); }}
    onBackup={() => go('backup')}
    onSaved={(origin) => { onResultSaved?.(origin); onMatchSessionChange?.(false); setStarted(false); go('hub'); }}
    onEndDay={(origin) => { onResultSaved?.(origin); onMatchSessionChange?.(false); setStarted(false); setEndDayPending(true); }}
  />;

  const savedMatch = g.liveMatchCheckpoint;
  if (savedMatch) {
    const valid = validLiveCheckpoint(savedMatch);
    const sameFixture = valid && !!next && next.day === savedMatch.fixture.day && next.homeId === savedMatch.fixture.homeId && next.awayId === savedMatch.fixture.awayId && next.comp === savedMatch.fixture.comp && !next.played;
    const resume = () => {
      try {
        if (!sameFixture) throw new Error('Maç artık güncel fikstürle eşleşmiyor.');
        const session = restoreLiveCheckpoint(savedMatch, g.seasonNo, g.career.clubId, g.career.day);
        setRestoredSession(session); setResumeCheckpoint(savedMatch); setActiveFixture(savedMatch.fixture);
        setActiveTacticIdx(savedMatch.tacticIdx); setResumeError(''); onMatchSessionChange?.(true); setStarted(true);
      } catch (error) {
        console.error('[hm26] kayıtlı maç doğrulanamadı:', error);
        setResumeError('Kayıtlı maç doğrulanamadı; kariyer değiştirilmedi. Yedeğini indirebilir veya istersen maç kaydını silip hazırlığa dönebilirsin.');
      }
    };
    const discard = async () => {
      if (resumeBusy || !window.confirm('Kayıtlı canlı maçın tüm ilerlemesi ve maç içi kararların silinecek. Maç baştan oynanacak. Devam edilsin mi?')) return;
      setResumeBusy(true);
      const ok = await g.discardLiveCheckpoint();
      setResumeBusy(false);
      if (!ok) setResumeError('Maç kaydı silinemedi; mevcut kayıt korundu. Depolamayı kontrol edip tekrar dene.');
      else setResumeError('');
    };
    return <div className="matchday-page">
      <MatchDayHeader title="Kayıtlı maç" status="GÜVENLİ NOKTA" />
      <main className="matchday-recovery">
        <div className="matchday-recovery__inner">
          <span className="matchday-section-label">MAÇ GÜNÜ / DEVAM ET</span>
          <h1>Devam eden maçın var</h1>
          <p>{valid ? `${clubByIdSafe(savedMatch.fixture.homeId)?.name ?? savedMatch.fixture.homeId} – ${clubByIdSafe(savedMatch.fixture.awayId)?.name ?? savedMatch.fixture.awayId}. Kayıtlı maç, kararlarınla birlikte doğrulanarak açılır.` : 'Maç kaydı okunamadı; kariyerin değiştirilmedi.'}</p>
          {(!sameFixture || resumeError) && <p role="alert" className="text-danger text-[12px] mt-3">{resumeError || 'Kayıtlı maç bu fikstürle eşleşmiyor. Önce yedeğini alabilir, ardından kaydı silmeyi seçebilirsin.'}</p>}
          <div className="matchday-recovery__actions">
            <Btn variant="amber" className="w-full" disabled={!sameFixture || resumeBusy} onClick={resume}>Maça Devam Et</Btn>
            <Btn variant="secondary" className="w-full" onClick={() => go('backup')}>Yedekleme</Btn>
            <Btn variant="secondary" className="w-full" disabled={resumeBusy} onClick={() => { void discard(); }}>{resumeBusy ? 'Kaydediliyor…' : 'Maç kaydını sil ve hazırlığa dön'}</Btn>
          </div>
          <p className="matchday-recovery__note">Sonuç kaydedilene kadar başka kariyer bölümleri korunmak için kilitlidir. İstersen önce yedeğini alabilirsin.</p>
        </div>
      </main>
    </div>;
  }
  if (!next) {
    return (
      <div className="matchday-page">
        <MatchDayHeader title="Maç hazırlığı" onBack={() => go('hub')} />
        <div className="flex-1 flex flex-col items-center justify-center px-8 text-center">
          <div className="w-12 h-12 mx-auto mb-3 text-accent"><GameIcon id={('comps') as string} className="w-full h-full" /></div>
          <div className="text-primary font-bold">Planlanmış maç yok</div>
          <p className="text-secondary text-[13px] mt-2">Fikstür sonu yaklaştıkça ya da kupa kuralarında yeni resmî maçlar oluşur. Lig ekranından dünyayı izleyebilirsin.</p>
          <Btn variant="secondary" className="mt-5 w-full max-w-sm" onClick={() => go('hub')}>Ana Merkez'e Dön</Btn>
        </div>
      </div>
    );
  }
  // BUG B FIX: Oyuncu ancak maç günü sahaya çıkar (kgun === fixture.day); erken günlerde hazırlık listesi görünür ama Maça Başla engellenir
  const isMatchday = next.day === g.career.day;
  const daysLeft = next.day - g.career.day;
  const startFresh = () => {
    if (!isMatchday) return;
    setActiveFixture({ ...next }); setRestoredSession(undefined); setResumeCheckpoint(undefined);
    onMatchSessionChange?.(true); setStarted(true);
  };
  const openBroadcast = (event: React.MouseEvent<HTMLButtonElement>) => {
    if (!isMatchday) return;
    setBroadcastAction(actionOrigin(event));
    audio.unlock(); // the explicit open gesture allows the optional crowd on mobile
    setBroadcastOpen(true);
  };

  // Dalga 1 (v0.5): işsiz menajer maç merkezine giremez
  if (g.career.jobSearch) {
    return (
      <div className="matchday-page">
        <MatchDayHeader title="Maç hazırlığı" onBack={() => go('hub')} />
        <div className="flex-1 overflow-y-auto p-4 flex flex-col items-center justify-center text-center">
          <Card className="!border-danger/60 max-w-lg">
            <div className="text-danger text-[12px] uppercase tracking-wide font-bold">İşsizsin</div>
            <div className="text-primary font-bold text-[15px] mt-2">Sözleşmen feshedildi — bu kulübün maçlarını artık AI yönetiyor.</div>
            <p className="text-secondary text-[12.5px] mt-2 leading-snug">Kariyerin burada bitmiyor: Ana Merkez'deki {g.career.jobSearch.offers.length} tekliften birini imzala; günler serbestçe ilerler.</p>
            <Btn variant="amber" className="w-full mt-4 !min-h-touch" onClick={() => go('hub')}>İş Tekliflerine Dön</Btn>
          </Card>
        </div>
      </div>
    );
  }

  const home = clubById(next.homeId);
  const away = clubById(next.awayId);
  const mine = g.myClub.id === home.id ? home : away;
  const isHome = mine.id === home.id;
  const selectedPlan = g.tactics[activeTacticIdx] ?? g.tactics[0];
  // Use the very same lineup selection as the match engine, including manual XI and approved injury risks.
  const selectedIds = selectedPlan.customLineup && boardToEngine(selectedPlan.formation, selectedPlan.customLineup);
  const xi = autoLineup(g.mySquad, selectedPlan.formation, selectedIds, new Set(activeRiskPlayIds(g.riskPlayIds, g.mySquad)), selectedPlan.customBench);
  const xiList = xi.slots.map((slot) => slot.player);
  const avgFitness = Math.round(xiList.reduce((x, p) => x + p.fitness, 0) / Math.max(1, xiList.length));
  const riskCount = xiList.filter((p) => p.fitness < 60 || p.injuredDays > 0).length;
  const checklist: { id: string; ok: boolean; title: string; sub: string }[] = [
    { id: 'squadOk', ok: xiList.length === 11 && riskCount === 0, title: 'İlk 11 tamamlandı ve sağlıklı', sub: riskCount ? `${riskCount} oyuncu yüksek risk taşıyor` : `${xiList.length}/11 hazır · ort. kondisyon ${avgFitness}` },
    { id: 'bench', ok: xi.bench.length >= 5, title: 'Yedekler seçildi', sub: `${xi.bench.length} yedek (5 değişiklik hakkı)` },
    { id: 'fitness', ok: avgFitness >= 75, title: 'Kondisyon incelendi', sub: `Ortalama ${avgFitness}% ${avgFitness >= 75 ? '— hazır' : '— rotasyon önerilebilir'}` },
    { id: 'report', ok: prepared.has('report'), title: 'Rakip raporu okundu', sub: `${away.name === mine.name ? home.name : away.name} analizi hazır` },
    { id: 'tactic', ok: true, title: 'Taktik planı seçildi', sub: `${g.tactics[activeTacticIdx]?.name ?? g.tactics[0].name} · ${g.tactics[activeTacticIdx]?.formation ?? g.tactics[0].formation} · ${GAME_PLANS.find((p) => p.id === (g.tactics[activeTacticIdx] ?? g.tactics[0]).plan)!.name}` },
    { id: 'setpieces', ok: prepared.has('setpieces'), title: 'Duran top görevleri incelendi', sub: 'Kaptan, penaltı ve korner tercihleri' },
  ];
  const ready = checklist.filter((c) => c.ok).length;

  // QA-GAP (design): forma çakışması kontrolü — iki ana renk RGB uzayında yakınsa ve ev renkleri rakibin
  // ikinci rengine de yakınsa ayrıştırma riski var → deplasman forması önerisi
  const hexRgb = (h: string): [number, number, number] => { const n = parseInt(h.replace('#', ''), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
  const cDist = (a: string, b: string) => { const [r1, g1, b1] = hexRgb(a); const [r2, g2, b2] = hexRgb(b); return Math.sqrt((r1 - r2) ** 2 + (g1 - g2) ** 2 + (b1 - b2) ** 2); };
  const kitClash = cDist(home.color1, away.color1) < 85 && cDist(home.color2, away.color1) < 85;

  return (
    <div className="matchday-page" data-testid="matchday-prep">
      <MatchDayHeader title="Maç hazırlığı" onBack={() => go('hub')} status={dayToDate(next.day)} />
      <main className="matchday-prep__scroll">
        <div className="matchday-prep__inner">
          <div className="matchday-prep__intro"><div><span className="matchday-section-label">{isMatchday ? 'BUGÜN SAHADAYIZ' : 'SIRADAKİ KARŞILAŞMA'} <i /> {COMP_LABEL[next.comp]}</span><h1>Maç Hazırlığı<span>.</span></h1><p>Planını belirle, takımını hazırla. Son söz saha kenarında.</p></div><span className="matchday-prep__date">{dayToDate(next.day)}</span></div>
          <div className="matchday-prep__top">
            <section className="matchday-fixture" aria-label="Sıradaki karşılaşma">
              <div className="matchday-fixture__top"><span>HM26 <b>/</b> MAÇ GÜNÜ</span><span>{COMP_LABEL[next.comp]}</span></div>
              <div className="matchday-fixture__teams">
                <div className="matchday-fixture__club"><Crest club={home} size={70} variant="full" /><strong>{home.name}</strong><small>EV SAHİBİ</small></div>
                <div className="matchday-fixture__versus"><span>KARŞILAŞMA</span><b>VS</b><i /></div>
                <div className="matchday-fixture__club"><Crest club={away} size={70} variant="full" /><strong>{away.name}</strong><small>DEPLASMAN</small></div>
              </div>
              <div className="matchday-fixture__bottom"><div><span>STADYUM</span><strong data-testid="match-stadium">{home.stadium}</strong></div><div><span>MAÇ TARİHİ</span><strong>{dayToDate(next.day)}</strong></div></div>
              <div className="matchday-fixture__broadcast">
                <div><strong>Maç önü yayını</strong><span>Takımlar, stat ve seçili ilk 11</span></div>
                <button type="button" data-testid="open-match-broadcast" disabled={!isMatchday} onClick={openBroadcast}>▶ Yayını Aç</button>
              </div>
            </section>
            <section className="matchday-plan" aria-label="Maç planı">
              <div className="matchday-plan__heading"><div><span className="matchday-section-label">TEKNİK ALAN / 01</span><h2>Maç planın</h2></div><span className="matchday-plan__number num">0{activeTacticIdx + 1}</span></div>
              <div className="matchday-plan__current"><div><span>SEÇİLİ PLAN</span><strong>{selectedPlan.name}</strong><small>{GAME_PLANS.find((p) => p.id === selectedPlan.plan)?.name ?? selectedPlan.plan}</small></div><b className="num">{selectedPlan.formation}</b></div>
              <div className="matchday-plan__slots" role="group" aria-label="Maç planı seçimi">
                {g.tactics.map((tac, idx) => <button key={tac.id} type="button" aria-pressed={activeTacticIdx === idx} onClick={() => setActiveTacticIdx(idx)} title={tac.name}><span>0{idx + 1}</span><b>{tac.name}</b></button>)}
              </div>
              <div className="matchday-plan__summary"><span><b>{xiList.length}/11</b> ilk 11</span><span><b>{xi.bench.length}</b> yedek</span><span><b>%{avgFitness}</b> kondisyon</span></div>
              <button type="button" className="matchday-plan__edit" onClick={() => setTacticsDesk('lineup')}>İlk 11 &amp; Taktiği Düzenle <span aria-hidden="true">↗</span></button>
            </section>
          </div>

          {kitClash && <div className="matchday-kit-warning bg-warn/10 border border-warn/40 rounded-xl px-3 py-2 text-[12px] text-warn">Forma çakışması riski: ana renkler çok yakın ({home.color1.toUpperCase()} ≈ {away.color1.toUpperCase()}). Deplasman takımı alternatif formayla çıkar.</div>}

          <div className="matchday-prep__details">
        <section className="matchday-checklist" aria-label="Hazırlık kontrol listesi">
        <Card className="!p-3" accent="var(--c-accent)">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0"><div className="text-primary text-[13px] font-bold">Takımın stadyuma gelişi</div><p className="text-secondary text-[11px] leading-snug mt-1">{isMatchday ? `${mine.name} otobüsü · ${home.stadium}` : 'Geliş sahnesi maç günü açılır.'}</p></div>
            <Btn variant="secondary" testId="open-arrival" className="!min-h-[44px] !px-3 !text-[11.5px] shrink-0" disabled={!isMatchday} onClick={() => setArrivalOpen(true)}>Gelişi İzle</Btn>
          </div>
        </Card>
        <div className="flex items-center justify-between">
          <div className="text-[11px] text-muted uppercase tracking-wide">Maç Hazırlığı Kontrol Listesi</div>
          <Badge kind={ready === checklist.length ? 'ok' : 'warn'}>{ready}/{checklist.length} tamam</Badge>
        </div>
        {checklist.map((c) => (
          <Card key={c.id} className="!p-3" accent={c.ok ? 'var(--c-ok)' : 'var(--c-warn)'}>
            <div className="flex items-center justify-between gap-2.5">
              <div className="min-w-0">
                <div className="text-primary text-[13.5px] font-bold flex items-center gap-1.5">
                  <span className={c.ok ? 'text-ok' : 'text-warn'}>{c.ok ? '✓' : '!'}</span>{c.title}
                </div>
                <div className={`text-[11.5px] mt-0.5 ${c.ok ? 'text-secondary' : 'text-warn'}`}>{c.sub}</div>
              </div>
              {!c.ok && (c.id === 'report' || c.id === 'setpieces') && (
                <Btn variant="secondary" className="!min-h-touch !px-3 !text-[11.5px] shrink-0" onClick={() => {
                  setPrepared((s) => new Set([...s, c.id]));
                  if (c.id === 'setpieces') setTacticsDesk('setpieces');
                  else document.getElementById('matchday-scout')?.scrollIntoView({ behavior: g.career.settings.reduceMotion ? 'auto' : 'smooth', block: 'start' });
                }}>{c.id === 'report' ? 'Raporu Aç' : 'İncele'}</Btn>
              )}
            </div>
          </Card>
        ))}
        </section>
        <div className="matchday-brief-grid">

        {/* Dalga 5: Teknik Direktör Notu — gerçek veriden brifing (yeni şema yok, arşiv yoksa form yorumu yok) */}
        {(() => {
          const tac = selectedPlan;
          const opp = isHome ? away : home;
          const brief = buildMatchBrief({
            myClub: { short: mine.short, strength: mine.strength },
            oppClub: { short: opp.short, strength: opp.strength },
            plan: tac, xi: xiList, squad: g.mySquad,
            reports: g.matchReports ?? [], isHome,
          });
          const toneCls: Record<NoteTone, string> = {
            ok: 'border-ok/45 bg-ok/10 text-ok',
            warn: 'border-warn/45 bg-warn/10 text-warn',
            danger: 'border-danger/45 bg-danger/10 text-danger',
            info: 'border-info/45 bg-info/10 text-info',
          };
          return (
            <Card className="!p-3" >
              <div className="flex items-center gap-2 mb-1.5">
                <span className="text-[13px]">📋</span>
                <div className="text-[12px] text-muted uppercase tracking-[0.08em]">Teknik Direktör Notu</div>
              </div>
              <p className="text-primary text-[12.5px] font-bold leading-snug mb-2">{brief.headline}</p>
              <div className="space-y-1.5" data-testid="td-brief">
                {brief.notes.map((n, i) => (
                  <div key={`${n.tag}-${i}`} className={`rounded-lg border px-2.5 py-1.5 flex gap-2 items-start ${toneCls[n.tone]}`} data-brief-tone={n.tone}>
                    <span className="text-[9px] font-black tracking-wider shrink-0 mt-0.5 opacity-80">{n.tag}</span>
                    <span className="text-[11.5px] leading-snug text-secondary flex-1">{n.text}</span>
                  </div>
                ))}
              </div>
            </Card>
          );
        })()}

        {/* Dalga 7: maç günü atmosferi — gerçek kültür/fikstür verisinden tribün hissi */}
        {(() => {
          const opp = isHome ? away : home;
          const clubCulture = normalizeClubCulture(g.career.culture, g.career.seed, g.career.clubId, mine.rivalIds ?? []);
          const isDerby = (home.rivalIds ?? []).includes(away.id) || home.derby === away.id;
          const isNemesis = clubCulture.nemesisClubId === opp.id;
          const atm = buildMatchdayAtmosphere({
            isHome, isDerby, isNemesis, oppShort: opp.short, stadium: home.stadium, culture: clubCulture,
          });
          const toneCls: Record<string, string> = {
            ok: 'border-ok/45 bg-ok/10 text-ok',
            info: 'border-info/45 bg-info/10 text-info',
            warn: 'border-warn/45 bg-warn/10 text-warn',
            danger: 'border-danger/45 bg-danger/10 text-danger',
          };
          return (
            <Card className="!p-3">
              <div className="flex items-center gap-2 mb-1.5">
                <span className="text-[13px]">🏟️</span>
                <div className="text-[12px] text-muted uppercase tracking-[0.08em]">Maç Günü Atmosferi</div>
              </div>
              <p className="text-primary text-[12.5px] font-bold leading-snug mb-2">{atm.headline}</p>
              <div className="space-y-1.5" data-testid="atmosphere-card">
                {atm.lines.map((l, i) => (
                  <div key={`${l.tag}-${i}`} className={`rounded-lg border px-2.5 py-1.5 flex gap-2 items-start ${toneCls[l.tone]}`} data-atm-tone={l.tone}>
                    <span className="text-[9px] font-black tracking-wider shrink-0 mt-0.5 opacity-80">{l.tag}</span>
                    <span className="text-[11.5px] leading-snug text-secondary flex-1">{l.text}</span>
                  </div>
                ))}
              </div>
            </Card>
          );
        })()}

        {/* Birebir eşleşme geçmişi (H2H) — yalnız gerçek arşiv, veri yoksa dürüst boş durum */}
        {(() => {
          const oppId = isHome ? away.id : home.id;
          const h2h = headToHead(g.matchReports ?? [], mine.id, oppId, 5);
          const h2hMinutes = goalMinuteProfile(g.matchReports ?? [], mine.id, oppId);
          return (
            <Card className="!p-3">
              <div className="flex items-center gap-2 mb-2">
                <span className="text-[13px]">🤝</span>
                <div className="text-[12px] text-muted uppercase tracking-[0.08em]">Birebir Geçmiş · {away.short} ile</div>
              </div>
              <div data-testid="h2h-card">
                {h2h.played === 0 ? (
                  <p className="text-muted text-[12px]">Bu rakiple kayıtlı karşılaşma yok — ilk maçın ardından geçmiş burada belirir.</p>
                ) : (
                  <div>
                    <div className="grid grid-cols-4 gap-1.5 text-center mb-2.5">
                      {[
                        [`${h2h.played}`, 'Maç'],
                        [`${h2h.wins}-${h2h.draws}-${h2h.losses}`, 'G-B-M'],
                        [`${h2h.gf}:${h2h.ga}`, 'Gol'],
                        [`${h2h.xgf.toFixed(1)}-${h2h.xga.toFixed(1)}`, 'xG'],
                      ].map(([v, l]) => (
                        <div key={l} className="bg-base/70 rounded-lg py-1.5">
                          <div className="num text-primary font-extrabold text-[14px]">{v}</div>
                          <div className="text-muted text-[9px] uppercase">{l}</div>
                        </div>
                      ))}
                    </div>
                    <div className="space-y-1" data-testid="h2h-meetings">
                      {h2h.meetings.map((m, i) => (
                        <div key={`${m.day}-${i}`} data-testid="h2h-meeting"
                          className={`flex items-center gap-2 rounded-lg bg-base/60 px-2.5 py-1.5 text-[11px] ${m.result === 'W' ? 'text-ok' : m.result === 'L' ? 'text-danger' : 'text-muted'}`}>
                          <span className="w-9 shrink-0 text-muted">{COMP_LABEL[m.comp]}</span>
                          <span className="w-4 shrink-0 text-muted">{m.isHome ? 'E' : 'D'}</span>
                          <span className="flex-1 num font-extrabold text-right">{m.gf}–{m.ga}</span>
                          <span className="num text-muted w-16 text-right">xG {m.xgf.toFixed(1)}-{m.xga.toFixed(1)}</span>
                        </div>
                      ))}
                    </div>
                    {h2hMinutes.matchesWithEvents > 0 && (
                      <div className="mt-2.5 pt-2 border-t border-line/50" data-testid="h2h-minutes">
                        <div className="text-[9.5px] text-muted uppercase mb-1">Bu rakibe gol dakika dağılımın (atılan / yenilen)</div>
                        <div className="grid grid-cols-6 gap-1 text-center">
                          {h2hMinutes.buckets.map((b) => (
                            <div key={b.label} className="bg-base/60 rounded-md py-1">
                              <div className="text-[8.5px] text-muted">{b.label}</div>
                              <div className="num text-[11px] font-extrabold leading-tight"><span className="text-ok">{b.scored}</span>/<span className="text-danger">{b.conceded}</span></div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </Card>
          );
        })()}

        {/* Rakip scout raporu — yalnız fikstürde kayıtlı gerçek skorlar ve puan tablosu; xG yoksa "—" */}
        {(() => {
          const opp = isHome ? away : home;
          const scout = opponentScout(g.fixtures, opp.id, g.table[g.leagueOf[opp.id]] ?? []);
          const star = g.squads[opp.id]?.slice().sort((a, b) => b.ratings.gen - a.ratings.gen)[0];
          const formLetter = (r: string) => (r === 'W' ? 'G' : r === 'D' ? 'B' : 'M');
          const formCls = (r: string) => (r === 'W' ? 'bg-ok/20 border-ok/60 text-ok' : r === 'D' ? 'bg-muted/15 border-line text-muted' : 'bg-danger/15 border-danger/60 text-danger');
          return (
            <Card>
              <div className="flex items-center justify-between">
                <div className="text-[12px] text-muted uppercase tracking-[0.08em]">Rakip Scout Raporu</div>
                {scout.rank !== null && <Badge kind="info">Lig sırası {scout.rank} · {scout.points} p</Badge>}
              </div>
              <div id="matchday-scout" data-testid="opp-scout">
                {scout.played === 0 ? (
                  <p className="text-muted text-[12px] mt-2.5">Bu sezon kayıtlı lig maçı yok — form verisi ilk maçlardan sonra birikecek; uydurma biçim üretilmez.</p>
                ) : (
                  <div className="mt-2.5 space-y-2.5">
                    <div>
                      <div className="text-muted text-[9.5px] uppercase mb-1">Son {scout.form.length} lig maçı</div>
                      <div className="flex gap-1.5 flex-wrap" data-testid="opp-scout-form">
                        {scout.form.map((r, i) => (
                          <span key={i} className={`w-8 h-8 rounded-lg border flex items-center justify-center num text-[13px] font-black ${formCls(r)}`}>{formLetter(r)}</span>
                        ))}
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div className="bg-base/70 rounded-lg p-2.5">
                        <div className="text-muted text-[9.5px] uppercase">Ev karnesi</div>
                        <div className="num text-primary text-[13px] font-bold mt-0.5">{scout.home.played ? `${scout.home.wins}G ${scout.home.draws}B ${scout.home.losses}M · ${scout.home.gf}:${scout.home.ga}` : '—'}</div>
                      </div>
                      <div className="bg-base/70 rounded-lg p-2.5">
                        <div className="text-muted text-[9.5px] uppercase">Deplasman karnesi</div>
                        <div className="num text-primary text-[13px] font-bold mt-0.5">{scout.away.played ? `${scout.away.wins}G ${scout.away.draws}B ${scout.away.losses}M · ${scout.away.gf}:${scout.away.ga}` : '—'}</div>
                      </div>
                    </div>
                    <div className="grid grid-cols-3 gap-2 text-center">
                      <div className="bg-base/70 rounded-lg py-1.5"><div className="num text-primary font-extrabold text-[14px]">{scout.gf}</div><div className="text-muted text-[9px] uppercase">Attığı</div></div>
                      <div className="bg-base/70 rounded-lg py-1.5"><div className="num text-primary font-extrabold text-[14px]">{scout.ga}</div><div className="text-muted text-[9px] uppercase">Yediği</div></div>
                      <div className="bg-base/70 rounded-lg py-1.5" data-testid="opp-scout-xg">
                        <div className="num text-primary font-extrabold text-[14px]">{scout.xgAvailable && scout.xgForPerMatch !== null ? scout.xgForPerMatch.toFixed(2) : '—'}</div>
                        <div className="text-muted text-[9px] uppercase">Rakip xG/maç*</div>
                      </div>
                    </div>
                    {scout.xgAvailable && scout.xgAgainstPerMatch !== null && (
                      <p className="text-muted text-[10.5px] leading-snug">
                        xG verisi olan maçlarda maç başına <b className="text-primary num">{scout.xgForPerMatch?.toFixed(2)}</b> üretilip <b className="text-primary num">{scout.xgAgainstPerMatch.toFixed(2)}</b> verilmiş (tüm kayıtlı lig maçlarının gerçek skoru {scout.gf}:{scout.ga}). *AI maçlarının xG değeri takım güçlerinden tahmin edilir; kullanıcı maçlarının değeri maç olaylarından hesaplanır. Eski kayıtlarda xG eksik olabilir.
                      </p>
                    )}
                  </div>
                )}
                <div className="bg-base/70 rounded-lg p-2.5 mt-2.5">
                  <div className="text-muted text-[9.5px] uppercase">Öne çıkan oyuncu</div>
                  <div className="text-primary text-[13px] font-bold mt-0.5 truncate">{star ? `${star.name} · GEN ${star.ratings.gen}` : '—'}</div>
                </div>
                {(() => {
                  // P2.2: maç başına en fazla tek rakibe özgü öneri; kabul/ret her iki seçenekle eşit. Kanıt yoksa öneri yok.
                  const suggestion = buildMatchSuggestion({
                    plan: selectedPlan, ownStrength: g.myClub.strength, oppStrength: opp.strength, oppScout: scout,
                    ownWing: wingIndex(g.mySquad), oppWing: wingIndex(g.squads[opp.id] ?? []),
                  });
                  const stored = g.career.matchSuggestion;
                  const decision = stored && sameFixtureKey(stored, next) && stored.planId === selectedPlan.id ? stored : null;
                  const locked = started || !!g.liveMatchCheckpoint;
                  return (
                    <div data-testid="opp-suggestion" className="bg-base/70 rounded-lg p-2.5 mt-2.5">
                      <div className="text-muted text-[9.5px] uppercase">Rakibe özgü öneri · isteğe bağlı</div>
                      {!suggestion ? (
                        <p className="text-secondary text-[12px] mt-1">Bu rakip için veriye dayanan net bir öneri yok; mevcut planınla devam edebilirsin.</p>
                      ) : (
                        <div className="mt-1 space-y-1.5">
                          <p className="text-primary text-[13px] font-bold" data-testid="opp-suggestion-title">{suggestion.title}</p>
                          <p className="text-secondary text-[11.5px] leading-snug">{suggestion.reason}</p>
                          <p className="text-secondary text-[11.5px] leading-snug">Değişiklik: <b className="text-primary">{suggestion.changeLabels.join(' · ')}</b></p>
                          <p className="text-warn text-[11.5px] leading-snug" data-testid="opp-suggestion-cost"><b>Bedel:</b> {suggestion.cost}</p>
                          <div className="grid grid-cols-2 gap-2 pt-1">
                            <Btn variant={decision?.accepted ? 'amber' : 'secondary'} className="!text-[12px]" disabled={locked} testId="opp-suggestion-accept"
                              onClick={() => g.setMatchSuggestion(suggestionDecision(suggestion, selectedPlan, next, true))}>Öneriyi uygula</Btn>
                            <Btn variant={decision && !decision.accepted ? 'amber' : 'secondary'} className="!text-[12px]" disabled={locked} testId="opp-suggestion-reject"
                              onClick={() => g.setMatchSuggestion(suggestionDecision(suggestion, selectedPlan, next, false))}>Planımla devam et</Btn>
                          </div>
                          <p className="text-muted text-[10.5px] leading-snug" data-testid="opp-suggestion-status">
                            {locked ? 'Maç başladığı için karar değiştirilemez.'
                              : decision ? (decision.accepted ? 'Karar: öneri bu maçta uygulanacak. Sonuç motorun gerçek çıktısıdır.' : 'Karar: plan aynen kullanılacak.')
                              : 'Karar henüz verilmedi; maça başlamadan seçebilirsin.'}
                          </p>
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>
            </Card>
          );
        })()}

        {/* Risk & rotasyon — gerçek kondisyon, sakatlık ve arşiv reyting sinyalleri */}
        {(() => {
          const xiSlots = xi.slots.map((slot) => ({ playerId: slot.player.id, slotGroup: slot.slotGroup }));
          const advice = rotationAdvice({ squad: g.mySquad, xi: xiSlots, reports: g.matchReports ?? [] });
          return (
            <Card className="!p-3">
              <div className="flex items-center gap-2 mb-1.5">
                <span className="text-[13px]">🚑</span>
                <div className="text-[12px] text-muted uppercase tracking-[0.08em]">Risk & Rotasyon</div>
              </div>
              <div data-testid="risk-desk">
                {advice.length === 0 ? (
                  <p className="text-muted text-[12px]">İlk 11 sağlıklı ve hazır — sakatlık, ceza veya kondisyon uyarısı yok.</p>
                ) : (
                  <div className="space-y-1.5">
                    {advice.slice(0, 4).map((a, i) => (
                      <div key={`${a.kind}-${a.playerId}-${i}`} data-advice-kind={a.kind} className="flex items-start gap-2 rounded-lg bg-base/60 px-2.5 py-1.5 text-[11.5px]">
                        <span className="shrink-0">{a.kind === 'injury' ? '🚑' : a.kind === 'rest' ? '🔄' : '🔥'}</span>
                        <span className="text-secondary leading-snug">{a.reason}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </Card>
          );
        })()}

        </div>
          </div>
        </div>
      </main>
      <footer className="matchday-prep__footer">
        <div className="matchday-prep__footer-inner">
          <div className="matchday-prep__footer-copy"><strong>{isMatchday ? 'Saha seni bekliyor.' : `Maça ${daysLeft} gün kaldı.`}</strong><span>Hızlı sonuçta iki takımı motor yönetir; sonuç hemen işlenir.</span></div>
          <div className="matchday-prep__footer-actions">
            <Btn variant="secondary" className="matchday-prep__quick" disabled={!isMatchday} onClick={() => {
              if (!isMatchday) return;
              const base = g.tactics[activeTacticIdx] ?? g.tactics[0] ?? null;
              const snapshot = { fixture: { ...next }, plan: base ? applyMatchSuggestion(base, g.career.matchSuggestion, next) : null, suggestion: g.career.matchSuggestion && sameFixtureKey(g.career.matchSuggestion, next) ? g.career.matchSuggestion : null };
              const result = g.playLeagueMatch({ ...next }, undefined, activeTacticIdx);
              g.applyRiskOutcome(Object.entries(result.playerRows ?? {}).filter(([, row]) => row.min > 0).map(([id]) => id));
              setQuickSnapshot(snapshot);
              setQuickReport(false);
              setQuick(result);
            }}>Simüle Et (hızlı sonuç)</Btn>
            <Btn variant="amber" className="matchday-prep__start" disabled={!isMatchday} onClick={startFresh}>
              {isMatchday ? 'Maça Başla' : `Maç için ${daysLeft} gün kaldı`} <span aria-hidden="true">→</span>
            </Btn>
          </div>
        </div>
      </footer>
      <MatchDrawer open={!!tacticsDesk} onClose={() => setTacticsDesk(null)} title="İlk 11 & Taktik" fill>
        {tacticsDesk && <TacticsScreen initialPlanIdx={activeTacticIdx} onPlanChange={setActiveTacticIdx} initialDrawer={tacticsDesk === 'setpieces' ? 'setpieces' : undefined} />}
      </MatchDrawer>
      <Sheet open={arrivalOpen} onClose={() => setArrivalOpen(false)} title="Stadyuma Geliş" tall>
        <ArrivalScene home={home} away={away} team={mine} day={next.day} players={xiList} reducedMotion={g.career.settings.reduceMotion} />
        <Btn variant="amber" className="w-full mt-3" disabled={!isMatchday} onClick={() => { if (isMatchday) { setArrivalOpen(false); startFresh(); } }}>Maça Başla</Btn>
        <Btn variant="secondary" testId="arrival-open-broadcast" className="w-full mt-2" disabled={!isMatchday} onClick={(event) => { setArrivalOpen(false); openBroadcast(event); }}>Yayın Açılışını İzle</Btn>
        <Btn variant="secondary" className="w-full mt-2" onClick={() => setArrivalOpen(false)}>Hazırlığa Dön</Btn>
      </Sheet>
      <CinematicOverlay open={broadcastOpen} title="Maç Önü Yayını" reducedMotion={g.career.settings.reduceMotion} onClose={() => setBroadcastOpen(false)}>
        <MatchBroadcastIntro home={home} away={away} team={mine} fixture={next} date={dayToDate(next.day)} competition={COMP_LABEL[next.comp]}
          formation={selectedPlan.formation} planName={selectedPlan.name} lineup={xi.slots} initialAction={broadcastAction}
          onStart={() => { setBroadcastOpen(false); startFresh(); }} />
      </CinematicOverlay>
    </div>
  );
};
