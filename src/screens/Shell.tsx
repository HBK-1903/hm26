// HM26 — UI/UX §4 Global Kabuk (v0.7.0: UI Prototip entegrasyonu — HM26 header + alt nav + daybar + Daha paneli)
import React, { Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Screen } from '../types';
import { GameIcon } from '../components/icons';
import { useGame, dayToDate } from '../store/game';
import { Hub } from './Hub';
import { SeasonFinale } from './SeasonFinale';
import { VersionNote } from '../components/ui/InstallBanner';
import { firstMatchPlan } from '../data/careerFocus';
import { ScreenBoundary } from '../components/ui/ScreenBoundary';
import { ScreenChunkFallback, ScreenLoading } from '../components/ui/ScreenLoading';
import { lazyWithRecovery } from '../utils/lazyWithRecovery';
import { Sheet, Btn, useFocusTrap } from '../components/ui/kit';
import { audio } from '../audio/engine';
import { isRepeatedTransitionClick, type ActionOrigin } from '../components/cinematic/Cinematic';
import { AUTO_STOP_TEXT, AutoAdvanceRun, decideAutoAdvance, notableDayNotes } from '../utils/dayAdvance';

// Route-seviye tembel yükleme: açılışta yalnız Merkez ve kabuk indirilir; diğer ekranlar ilk
// dokunuşta (ya da boşta kalındığında ön yüklemeyle) gelir. Chunk kurtarma davranışı lazyWithRecovery'dedir.
const SquadScreen = lazyWithRecovery(() => import('./Squad').then((m) => ({ default: m.SquadScreen })), 'squad', ScreenChunkFallback);
const TacticsScreen = lazyWithRecovery(() => import('./Tactics').then((m) => ({ default: m.TacticsScreen })), 'tactics', ScreenChunkFallback);
const MarketScreen = lazyWithRecovery(() => import('./Market').then((m) => ({ default: m.MarketScreen })), 'market', ScreenChunkFallback);
const ClubScreen = lazyWithRecovery(() => import('./Club').then((m) => ({ default: m.ClubScreen })), 'club', ScreenChunkFallback);
const CompsScreen = lazyWithRecovery(() => import('./Comps').then((m) => ({ default: m.CompsScreen })), 'comps', ScreenChunkFallback);
const StatsHub = lazyWithRecovery(() => import('./StatsHub').then((m) => ({ default: m.StatsHub })), 'stats', ScreenChunkFallback);
const NewsroomScreen = lazyWithRecovery(() => import('./Newsroom').then((m) => ({ default: m.NewsroomScreen })), 'newsroom', ScreenChunkFallback);
const InboxScreen = lazyWithRecovery(() => import('./Inbox').then((m) => ({ default: m.InboxScreen })), 'inbox', ScreenChunkFallback);
const PlaceholderScreen = lazyWithRecovery(() => import('./Placeholder').then((m) => ({ default: m.PlaceholderScreen })), 'placeholder', ScreenChunkFallback);
const GlossaryScreen = lazyWithRecovery(() => import('./Glossary').then((m) => ({ default: m.GlossaryScreen })), 'glossary', ScreenChunkFallback);
const MatchPrep = lazyWithRecovery(() => import('./MatchPrep').then((m) => ({ default: m.MatchPrep })), 'matchPrep', ScreenChunkFallback);

const NAV: { id: Screen | 'more'; label: string; icon: string }[] = [
  { id: 'hub', label: 'Merkez', icon: 'home' },
  { id: 'squad', label: 'Kadro', icon: 'squad' },
  { id: 'tactics', label: 'Taktik', icon: 'tactics' },
  { id: 'market', label: 'Piyasa', icon: 'market' },
  { id: 'more', label: 'Daha', icon: 'more' },
];
const MORE_MENU: { id: Screen; label: string; icon: string }[] = [
  { id: 'club', label: 'Kulüp', icon: 'club' },
  { id: 'comps', label: 'Müsabakalar', icon: 'comps' },
  { id: 'newsroom', label: 'Basın Odası', icon: 'news' },
  { id: 'stats', label: 'İstatistik', icon: 'chart' },
  { id: 'glossary', label: 'Sözlük', icon: 'info' },

  { id: 'careerProfile', label: 'Kariyer Profili', icon: 'profile' },
  { id: 'settings', label: 'Ayarlar', icon: 'settings' },
  { id: 'backup', label: 'Yedekleme', icon: 'backup' },
];
const MORE_IDS: string[] = MORE_MENU.map((m) => m.id);

// v0.8.3 RISK-01: tarayıcı geri/ileri için yalnızca kalıcı ekranlar geçmişe yazılır (liveMatch/matchReport geçici)
const NAV_SCREENS = new Set<Screen>(['hub', 'squad', 'tactics', 'market', 'club', 'comps', 'stats', 'inbox', 'careerProfile', 'settings', 'backup', 'matchPrep', 'newsroom', 'glossary']);
const UNSAVED_MATCH_WARNING = 'Maçın son kaydedilen noktasına daha sonra dönebilirsin. Kayıt sürüyorsa veya hatalıysa son değişiklikler kaybolabilir. Bu ekrandan ayrılmak istiyor musun?';

// PWA kısayolları (#squad, #market …) ve yenileme sonrası derin link: bilinmeyen hash güvenle Merkez'e düşer
function screenFromHash(): Screen {
  try {
    const h = location.hash.replace(/^#/, '').split('?')[0] as Screen;
    return NAV_SCREENS.has(h) ? h : 'hub';
  } catch {
    return 'hub';
  }
}

export const AppShell: React.FC<{ pendingScreen: Screen | null; setPendingScreen: (s: Screen | null) => void; onMatchDayModeChange?: (active: boolean) => void }> = ({ pendingScreen, setPendingScreen, onMatchDayModeChange }) => {
  const g = useGame();
  // İlk lig maçından önce açık olan ilk maç rehberi (kart görünürlüğüyle aynı kural).
  const firstPlanOpen = firstMatchPlan({ career: g.career, leagueMatchesPlayed: (g.matchReports ?? []).filter((m) => m.comp === 'lig').length }).visible;
  const finaleTrapRef = useFocusTrap<HTMLDivElement>(!!g.seasonFinale, { lockBody: true });
  const [screen, setScreen] = useState<Screen>(screenFromHash);
  const [moreOpen, setMoreOpen] = useState(false);
  const [blockedReason, setBlockedReason] = useState<string | null>(null);
  const [lastSummary, setLastSummary] = useState<string[] | null>(null);
  const [newsInitialTab, setNewsInitialTab] = useState<'headlines' | 'weekly'>('headlines');
  const [matchNavigationNotice, setMatchNavigationNotice] = useState('');
  const [postMatchRepeatBlocked, setPostMatchRepeatBlocked] = useState(false);
  // The saved result may reveal a hub control at the same screen position.
  // Keep only the initiating gesture in memory; it is never part of a save.
  const postMatchTransition = useRef<{ origin: ActionOrigin | null } | null>(null);
  const hasPendingMatch = useRef(!!g.liveMatchCheckpoint);
  hasPendingMatch.current = !!g.liveMatchCheckpoint;
  // A live match and its report are not committed until the manager saves the result.
  const matchInProgress = useRef(false);
  const setMatchInProgress = useCallback((active: boolean) => { matchInProgress.current = active; }, []);

  useEffect(() => {
    if (!postMatchRepeatBlocked) return;
    const timer = window.setTimeout(() => setPostMatchRepeatBlocked(false), 1800);
    return () => window.clearTimeout(timer);
  }, [postMatchRepeatBlocked]);

  useEffect(() => {
    const warnBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!matchInProgress.current) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warnBeforeUnload);
    return () => window.removeEventListener('beforeunload', warnBeforeUnload);
  }, []);

  // Açılıştan sonra boşta kalınca sık kullanılan sekmeleri önceden indir; ilk sekme geçişi gecikmesin.
  // Başarısızlık sessiz kalır: ekran açılırken lazyWithRecovery kurtarmayı zaten yapar.
  useEffect(() => {
    const warm = () => { void Promise.all([import('./Squad'), import('./Tactics'), import('./Market')]).catch(() => {}); };
    const win = window as Window & { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number; cancelIdleCallback?: (id: number) => void };
    if (win.requestIdleCallback) {
      const handle = win.requestIdleCallback(warm, { timeout: 4000 });
      return () => win.cancelIdleCallback?.(handle);
    }
    const handle = window.setTimeout(warm, 2000);
    return () => window.clearTimeout(handle);
  }, []);
  // §15.1: ilk kullanıcı temasında sesi aç + tercihleri yükle
  useEffect(() => {
    try {
      const prefs = JSON.parse(localStorage.getItem('m26_audio') ?? 'null');
      if (prefs) audio.init(prefs);
    } catch { /* noop */ }
    // A later gesture may need to resume audio after iOS interrupts the page.
    const unlock = () => { audio.unlock(); };
    document.addEventListener('pointerdown', unlock);
    return () => document.removeEventListener('pointerdown', unlock);
  }, []);

  // v0.8.3 RISK-01: popstate → SPA içinde geri/ileri; bilinmeyen hash güvenli şekilde Merkez'e düşer
  useEffect(() => {
    try {
      // İlk derin linki (PWA kısayolu/yenilenen sekme) koru; yalnız durum nesnesi eksikse ekranı hash'ten bağla
      if (!(history.state as { hm26s?: Screen } | null)?.hm26s) {
        const initial = screenFromHash();
        history.replaceState({ hm26s: initial }, '', '#' + initial);
      }
    } catch { /* file:// fallback */ }
    const onPop = (e: PopStateEvent) => {
      const fromState = (e.state as { hm26s?: Screen } | null)?.hm26s;
      const fromHash = location.hash.replace(/^#/, '') as Screen;
      const target: Screen = NAV_SCREENS.has(fromState as Screen) ? (fromState as Screen)
        : NAV_SCREENS.has(fromHash) ? fromHash : 'hub';
      if (hasPendingMatch.current && target !== 'matchPrep' && target !== 'backup') {
        setMatchNavigationNotice('Önce devam eden maçını tamamla veya maç kaydını sil. Yedekleme bölümüne yine ulaşabilirsin.');
        try { history.pushState({ hm26s: 'matchPrep' }, '', '#matchPrep'); } catch { /* file:// fallback */ }
        return;
      }
      if (matchInProgress.current && target !== 'matchPrep') {
        if (!window.confirm(UNSAVED_MATCH_WARNING)) {
          // popstate has already changed the URL; restore the live-match route.
          try { history.pushState({ hm26s: 'matchPrep' }, '', '#matchPrep'); } catch { /* file:// fallback */ }
          return;
        }
        matchInProgress.current = false;
      }
      // An explicit browser navigation is a new action, not a continuation of
      // the match-result pointer gesture.
      postMatchTransition.current = null;
      setPostMatchRepeatBlocked(false);
      setPendingScreen(null);
      setMoreOpen(false);
      setScreen(target);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [setPendingScreen]);

  const requestedScreen: Screen = pendingScreen ?? screen;
  const current: Screen = hasPendingMatch.current && requestedScreen !== 'backup' ? 'matchPrep' : requestedScreen;
  const matchDayMode = current === 'matchPrep';
  // Prep owns the live match, interview and report, so they all share the
  // full application area. Use a layout effect to avoid a narrow first paint.
  useLayoutEffect(() => {
    onMatchDayModeChange?.(matchDayMode);
    return () => onMatchDayModeChange?.(false);
  }, [matchDayMode, onMatchDayModeChange]);
  const joblessClubScreen = !!g.career.jobSearch && ['squad', 'tactics', 'market', 'club'].includes(current);
  const go = (s: Screen, newsTab: 'headlines' | 'weekly' = 'headlines') => {
    if (hasPendingMatch.current && s !== 'matchPrep' && s !== 'backup') {
      setMatchNavigationNotice('Önce devam eden maçını tamamla veya maç kaydını sil. Yedekleme bölümüne yine ulaşabilirsin.');
      return;
    }
    if (matchInProgress.current && s !== 'matchPrep') {
      if (!window.confirm(UNSAVED_MATCH_WARNING)) return;
      matchInProgress.current = false;
    }
    setPendingScreen(null);
    setMatchNavigationNotice('');
    if (s === 'newsroom') setNewsInitialTab(newsTab);
    setScreen(s);
    setMoreOpen(false);
    // RISK-01: gerçek ekran geçişi tarayıcı geçmişine yazılır — geri tuşu siteden çıkarmaz
    try {
      if (NAV_SCREENS.has(s)) {
        const h = '#' + s;
        if (location.hash !== h) history.pushState({ hm26s: s }, '', h);
      }
    } catch { /* file:// fallback */ }
  };
  // Jr-09 QA: "İlk 11'e Al" akışı — kadro → taktik köprüsü
  const [pendingXI, setPendingXI] = useState<string | null>(null);
  const goXI = (p: { id: string }) => { setPendingXI(p.id); go('tactics'); };

  // Daybar (prototip): sadece Merkez'de; maç günü "Maç Merkezine Git" olur
  const next = g.nextFixture;
  const daysLeft = next ? Math.max(0, next.day - g.career.day) : 0;
  const isMatchday = !g.career.jobSearch && !!next && daysLeft === 0;
  // "Maça kadar" yalnızca Merkez'de ve en az iki gün kala görünür; tek gün kaldıysa "Sonraki Gün" yeterli.
  const canRunToMatch = current === 'hub' && !isMatchday && !g.career.jobSearch && !!next && daysLeft >= 2 && !g.liveMatchCheckpoint;
  const [dayToast, setDayToast] = useState<string | null>(null);
  const [autoAdvance, setAutoAdvance] = useState<AutoAdvanceRun | null>(null);
  useEffect(() => {
    if (!dayToast) return;
    const timer = window.setTimeout(() => setDayToast(null), 2600);
    return () => window.clearTimeout(timer);
  }, [dayToast]);
  // Yeni gelen iletiler okunmamış kalır; geri kalan okunmamışlar gün sonunda okunmuş sayılır (mevcut davranış).
  // İstisna: 'kritik' iletiler (görevden alınma, ültimatom, sakatlık nüksü) oyuncu açana kadar okunmamış kalır;
  // yoksa Merkez'deki öncelik kartı ve okunmamış sayacı, oyuncu görmeden kaybolurdu.
  const markDayRead = (addedIds: string[]) => {
    const added = new Set(addedIds);
    g.setInbox((ms) => ms.map((m) => (added.has(m.id) || m.kind === 'kritik' ? m : { ...m, read: true })));
  };
  // Gün ilerletmenin ortak çekirdeği: engel varsa sebep gösterilir. Boş günler sheet açmaz; yalnızca
  // dikkat isteyen özet satırları Gün Sonu Özeti olarak çıkar, geri kalanı kısa bildirimle geçer.
  const runAdvanceDay = () => {
    // §5.4 — kritik zorunlu karar varken ilerleme engellenir, sebep bildirilir
    const res = g.advanceDay();
    if (res.blocked) {
      setBlockedReason(res.reason ?? 'Bugün kritik bir karar bekleniyor.');
      return res;
    }
    markDayRead(res.inboxAddedIds ?? []);
    setBlockedReason(null);
    const notable = notableDayNotes(res.summary);
    if (notable.length) {
      setDayToast(null);
      setLastSummary(notable);
    } else {
      setLastSummary(null);
      // Rutin gün modal açmaz; ayın maaş+tesis nakit satırı kısa bildirimde kalır ki oyuncu netini kaçırmasın.
      const cash = res.summary.find((line) => /^Nakit akışı:/.test(line.trim()))?.trim();
      const tail = res.inboxAddedIds?.length ? 'yeni ileti geldi.' : cash ? '' : 'önemli bir gelişme yok.';
      setDayToast(['Gün ilerledi', cash, tail].filter(Boolean).join(' · '));
    }
    return res;
  };
  const advance = () => {
    if (isMatchday) { go('matchPrep'); return; }
    runAdvanceDay();
  };
  // "Maça kadar": günleri tek tek işler (her gün ayrı render'da); kritik karar, yeni ileti, olağandışı
  // özet veya maç günü gelince durur. Döngü tek bir olay içinde değil, effect zincirinde çalışır ki
  // her adım güncel kayıt durumunu görsün.
  const finishAutoAdvance = (run: AutoAdvanceRun, reasonText: string) => {
    setAutoAdvance(null);
    const days = run.steps === 1 ? '1 gün' : `${run.steps} gün`;
    const lines = [...run.notes];
    if (run.newMessages > 0) lines.push(`${run.newMessages} yeni ileti gelen kutusunda.`);
    if (lines.length) {
      setLastSummary([`${days} işlendi.`, ...lines, reasonText]);
    } else {
      setLastSummary(null);
      setDayToast(`${days} ilerledi · ${reasonText}`);
    }
  };
  const startAdvanceToMatch = () => {
    setBlockedReason(null);
    setDayToast(null);
    setAutoAdvance({ steps: 0, notes: [], newMessages: 0 });
  };
  // Effect yalnız otomatik ilerletme durumuna bağlıdır; son oyun durumu ref'ten okunur. Böylece
  // her render (g her render'da yeni bir nesne) bekleyen 220 ms zamanlayıcıyı sıfırlamaz.
  const gRef = useRef(g);
  gRef.current = g;
  useEffect(() => {
    if (!autoAdvance) return;
    const timer = window.setTimeout(() => {
      const g = gRef.current;
      const run = autoAdvance;
      if (current !== 'hub' || g.seasonFinale || g.career.jobSearch || matchInProgress.current || hasPendingMatch.current || !g.nextFixture) {
        finishAutoAdvance(run, AUTO_STOP_TEXT.situation);
        return;
      }
      const before = g.nextFixture.day - g.career.day;
      if (before <= 0) { finishAutoAdvance(run, AUTO_STOP_TEXT['match-day']); return; }
      const res = g.advanceDay();
      if (res.blocked) {
        setAutoAdvance(null);
        setBlockedReason(res.reason ?? AUTO_STOP_TEXT.blocked);
        return;
      }
      markDayRead(res.inboxAddedIds ?? []);
      const notable = notableDayNotes(res.summary);
      const addedCount = res.inboxAddedIds?.length ?? 0;
      const nextRun: AutoAdvanceRun = { steps: run.steps + 1, notes: [...run.notes, ...notable], newMessages: run.newMessages + addedCount };
      const decision = decideAutoAdvance({ blocked: false, newMessages: addedCount, notableCount: notable.length, daysLeftAfterStep: before - 1, steps: nextRun.steps });
      if (decision.kind === 'continue') { setAutoAdvance(nextRun); return; }
      finishAutoAdvance(nextRun, AUTO_STOP_TEXT[decision.reason]);
    }, 220);
    return () => window.clearTimeout(timer);
    // finishAutoAdvance/markDayRead yalnız stabil setState/setInbox çağırır; güncel oyun durumu gRef'tedir.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoAdvance, current]);
  // Maç sonu röportaj/rapor ekranından gelen "Kaydet ve Günü Bitir" çağrısı:
  // maç çoktan işlenmiş olacağından engel beklenmez; yine de engel olursa (ör. aynı
  // gün ikinci maç) Hub'daki engel bildirimi ve "Maç Merkezine Git" CTA'sı görünür.
  const endDayFromMatch = () => {
    runAdvanceDay();
    go('hub');
  };

  const Icon = ({ id, className }: { id: string; className?: string }) => <GameIcon id={id} className={className ?? 'w-5 h-5'} />;

  return (
    <div className={`h-full min-h-0 flex flex-col ${matchDayMode ? '' : 'm26-safe-sides'}`}
      onClickCapture={(event) => {
        const transition = postMatchTransition.current;
        if (!transition) return;
        if (isRepeatedTransitionClick(event, transition.origin)) {
          event.preventDefault(); event.stopPropagation(); setPostMatchRepeatBlocked(true);
        } else {
          // A new action elsewhere, a keyboard/assistive click, or a later tap
          // is deliberate and immediately releases the transient guard.
          postMatchTransition.current = null; setPostMatchRepeatBlocked(false);
        }
      }}
      onKeyDownCapture={(event) => {
        if (!postMatchTransition.current || (event.key !== 'Enter' && event.key !== ' ')) return;
        if (event.repeat) { event.preventDefault(); event.stopPropagation(); }
        else { postMatchTransition.current = null; setPostMatchRepeatBlocked(false); }
      }}>
      {/* Prototip §header: HM26 marka + tarih rozeti + inbox badge */}
      {!matchDayMode && <header className="shrink-0 z-30 flex items-center justify-between gap-2.5 px-4 pt-[calc(8px+var(--m26-safe-top))] pb-2 border-b border-line/60 bg-base/95">
        <button onClick={() => go('hub')} aria-label="HM26 ana merkez" className="min-h-touch flex items-center -ml-1">
          <img src="/assets/brand/HM26_Seffaf.webp" alt="HM26" className="h-[30px] w-auto select-none pointer-events-none" draggable={false} onError={(e) => { const im = e.currentTarget; if (!im.src.endsWith("/icon-transparent.svg")) im.src = "/icon-transparent.svg"; }} />
        </button>
        <div className="flex items-center gap-2">
          <span className="text-muted text-[10px] font-bold tracking-wide border border-line rounded-md px-2 py-1.5 num">{dayToDate(g.career.day)}</span>
          <button onClick={() => go('inbox')} className="relative min-w-touch min-h-touch flex items-center justify-center border border-line rounded-xl text-primary" aria-label={`Gelen kutusu${g.unread > 0 ? `, ${g.unread} okunmamış ileti` : ''}`}>
            <Icon id="inbox" />
            {g.unread > 0 && (
              <span className="absolute -top-1.5 -right-1.5 bg-amber text-on-accent border-2 border-base text-[10px] font-extrabold min-w-[20px] h-[20px] px-1 rounded-full flex items-center justify-center num">{g.unread}</span>
            )}
          </button>
        </div>
      </header>}
      {matchNavigationNotice && <div role="status" className="shrink-0 flex items-center gap-2 border-b border-line bg-surface px-3 py-2 text-[11px] text-secondary"><span className="flex-1">{matchNavigationNotice}</span><button type="button" className="min-h-touch underline" onClick={() => setMatchNavigationNotice('')}>Kapat</button></div>}
      {hasPendingMatch.current && current === 'backup' && <button type="button" onClick={() => go('matchPrep')} className="shrink-0 min-h-touch bg-amber/10 text-amber text-[12px] font-bold">← Kayıtlı maça dön</button>}
      {g.saveError && (
        <div role="alert" className="shrink-0 flex items-center gap-2 border-b border-danger/40 bg-danger/10 px-3 py-2 text-[12px] font-semibold text-danger">
          <span className="flex-1">{g.saveError} Güncel durumu Yedekleme bölümünden dosyaya indirebilirsin.</span>
          <button type="button" className="min-h-touch underline" onClick={() => { void g.saveNow(); }}>Tekrar Dene</button>
          {matchDayMode && <button type="button" className="min-h-touch underline" onClick={() => go('backup')}>Yedekleme</button>}
        </div>
      )}

      {/* İçerik */}
      <div className="flex-1 min-h-0 relative">
        {/* FIX P0/3: ekran-seviye hata sınırı — bölüm çökerse hub canlı kalır */}
        <ScreenBoundary key={current} screenName={current} onBackToHub={() => { setPendingScreen('hub'); setScreen('hub'); }}>
          <Suspense fallback={<ScreenLoading />}>
          <div key={current} className="m26-screen-enter h-full min-h-0">
          {current === 'hub' && <Hub go={go} onOpenWeekly={() => go('newsroom', 'weekly')} />}
          {joblessClubScreen && <div className="p-4"><div className="rounded-xl border border-line bg-surface p-4"><h2 className="text-primary font-bold">Henüz kulübün yok</h2><p className="text-secondary text-[13px] mt-2">Kadro, taktik, piyasa ve kulüp kararları yeni bir teklif kabul edene kadar kapalıdır. Son kulübünün projeleri kendi takviminde sürer.</p><Btn variant="amber" className="w-full mt-3" onClick={() => go('hub')}>İş tekliflerine dön</Btn></div></div>}
          {!joblessClubScreen && current === 'squad' && <SquadScreen goXI={goXI} goMarket={() => go('market')} />}
          {!joblessClubScreen && current === 'tactics' && <TacticsScreen pendingXI={pendingXI ? (g.playerOf(pendingXI) ?? null) : null} onClearXI={() => setPendingXI(null)} />}
          {!joblessClubScreen && current === 'market' && <MarketScreen go={go} />}
          {!joblessClubScreen && current === 'club' && <ClubScreen />}
          {current === 'comps' && <CompsScreen />}
          {current === 'inbox' && <InboxScreen go={go} />}
          {current === 'stats' && <StatsHub />}
          {current === 'glossary' && <GlossaryScreen />}
          {current === 'newsroom' && <NewsroomScreen initialTab={newsInitialTab} />}
          {current === 'matchPrep' && <MatchPrep go={go} onEndDay={endDayFromMatch} onMatchSessionChange={setMatchInProgress} onResultSaved={(origin) => { postMatchTransition.current = { origin }; }} />}
          {(current === 'careerProfile' || current === 'settings' || current === 'backup') && <PlaceholderScreen id={current} />}
          </div>
          </Suspense>
        </ScreenBoundary>
      </div>

      {/* Prototip §daybar: Merkez'de büyük altın CTA */}
      {current === 'hub' && (
        <div className="shrink-0 px-4 pt-2 pb-2 bg-base/95">
          {blockedReason && (
            <div className="mb-2 text-center text-[12px] text-danger font-semibold bg-danger/10 border border-danger/40 rounded-lg px-3 py-2 m26-in">
              <span className="inline-flex items-center justify-center gap-1.5"><Icon id="shield" className="w-4 h-4" />{blockedReason}</span>
            </div>
          )}
          {autoAdvance && <div role="status" className="mb-2 text-center text-[12px] text-secondary">Maça kadar ilerleniyor… {autoAdvance.steps} gün işlendi</div>}
          <div className="flex gap-2">
            <Btn variant="amber" className="flex-1 !min-h-[50px] text-[14px]" onClick={advance} disabled={!!autoAdvance}>
              {isMatchday ? 'Maç Merkezine Git' : 'Sonraki Gün'} →
            </Btn>
            {canRunToMatch && !autoAdvance && <Btn variant="secondary" className="!min-h-[50px] text-[12.5px] whitespace-nowrap" onClick={startAdvanceToMatch}>Maça kadar ({daysLeft} gün)</Btn>}
            {autoAdvance && <Btn variant="secondary" className="!min-h-[50px] text-[12.5px]" onClick={() => finishAutoAdvance(autoAdvance, AUTO_STOP_TEXT.user)}>Dur</Btn>}
          </div>
        </div>
      )}

      {/* Prototip §bottom-nav: 5 sekme */}
      {!matchDayMode && <nav className="shrink-0 z-30 grid grid-cols-5 border-t border-line bg-elevated safe-b" aria-label="Ana gezinme">
        {NAV.map((n) => {
          const active = n.id === 'more' ? MORE_IDS.includes(current) : current === n.id;
          return (
            <button
              key={n.id}
              onClick={() => (n.id === 'more' ? setMoreOpen(true) : go(n.id as Screen))}
              aria-current={active ? 'page' : undefined}
              className={`relative flex flex-col items-center justify-center gap-1 min-h-[58px] text-[11px] font-bold ${active ? 'text-amber bg-amber/5' : 'text-muted'}`}
            >
              {active && <span className="absolute top-0 left-[27%] right-[27%] h-[2px] bg-amber rounded-b" />}
              <Icon id={n.icon} />
              <span>{n.label}</span>
            </button>
          );
        })}
      </nav>}

      {dayToast && <div role="status" className="pointer-events-none fixed bottom-[calc(130px+var(--m26-safe-bottom))] left-1/2 z-[60] w-max max-w-[calc(100vw-32px)] -translate-x-1/2 rounded-xl border border-line bg-elevated px-3 py-2 text-center text-xs font-bold text-primary shadow-lg">{dayToast}</div>}
      {postMatchRepeatBlocked && <div role="status" className="pointer-events-none fixed bottom-[calc(130px+var(--m26-safe-bottom))] left-1/2 z-[60] w-max max-w-[calc(100vw-32px)] -translate-x-1/2 rounded-xl border border-line bg-elevated px-3 py-2 text-center text-xs font-bold text-primary shadow-lg">Yeni işlem için tekrar bas.</div>}

      {/* Keep the summary pending until the full-screen finale is dismissed;
          otherwise its focus trap blocks keyboard access to the finale. */}
      <Sheet open={!!lastSummary && !g.seasonFinale} onClose={() => setLastSummary(null)} title="Gün Sonu Özeti">
        <div className="space-y-2.5 pb-2">
          {lastSummary?.map((s, i) => (
            <div key={i} className="flex items-start gap-2.5 text-[13px] text-primary/95 leading-snug">
              <span className="text-ok">✓</span><span>{s}</span>
            </div>
          ))}
          <Btn variant="primary" className="w-full mt-2" onClick={() => setLastSummary(null)}>Tamam</Btn>
        </div>
      </Sheet>

      {/* Prototip §"Daha" paneli: kulüp ve kariyer bölümleri */}
      <Sheet open={moreOpen} onClose={() => setMoreOpen(false)} title="Kulüp ve kariyer">
        <div className="pb-2">
          {MORE_MENU.map((m) => (
            <button key={m.id} onClick={() => go(m.id)} className="w-full min-h-[48px] flex items-center gap-3 text-left text-[13.5px] text-primary border-b border-line/40">
              <Icon id={m.icon} className="w-5 h-5 text-secondary" />
              <span className="flex-1">{m.label}</span>
              <Icon id="chevron" className="w-4 h-4 text-muted" />
            </button>
          ))}
          <button onClick={() => { setMoreOpen(false); window.location.reload(); }} className="w-full min-h-[48px] flex items-center gap-3 text-left text-[13.5px] text-secondary">
            <Icon id="home" className="w-5 h-5" />
            <span className="flex-1">Ana Menü</span>
            <Icon id="chevron" className="w-4 h-4 text-muted" />
          </button>
          <p className="text-muted text-[10.5px] leading-snug mt-3">Ana işlemler alt menüde tek dokunuşta; diğer tüm bölümler bu panelde korunur.</p>
        </div>
      </Sheet>

      {/* Aşama 4: sezon sonu sinematiği */}
      {/* İlk maç planı açıkken sürüm notu otomatik açılmaz; Merkez'deki "Neler yeni?" bağlantısıyla okunur. */}
      <VersionNote enabled={current === 'hub' && !matchDayMode && !g.seasonFinale && !autoAdvance && !firstPlanOpen} />
      {g.seasonFinale && (
        <div ref={finaleTrapRef} tabIndex={-1} role="dialog" aria-modal="true" aria-label="Sezon Sonu" className="fixed inset-0 z-[70]">
          <SeasonFinale
            record={{ season: g.seasonFinale.season, clubId: g.seasonFinale.clubId, leagueId: g.seasonFinale.leagueId, rank: g.seasonFinale.rank, pts: g.seasonFinale.pts, cup: g.seasonFinale.cup }}
            myClub={g.myClub}
            championId={g.seasonFinale.championId}
            cupWinnerId={g.seasonFinale.cupWinnerId}
            promoted={g.seasonFinale.promoted}
            relegated={g.seasonFinale.relegated}
            champion={g.seasonFinale.champion}
            cupWon={g.seasonFinale.cupWon}
            awards={g.seasonFinale.awards ?? null}
            onDone={g.clearSeasonFinale}
          />
        </div>
      )}
    </div>
  );
};
