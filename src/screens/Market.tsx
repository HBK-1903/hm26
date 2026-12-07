// HM26 — UI/UX §5.9 Piyasa (Aşama 2: gerçek dünya kadrolarından piyasa + gelen teklifler + sözleşmeler + transfer geçmişi)
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useGame } from '../store/game';
import { Card, Btn, Sheet, useToast } from '../components/ui/kit';
import { GameIcon, ICONS } from '../components/icons';
import { clubByIdSafe } from '../data/clubs';
import { playerValue } from '../data/gen';
import { marketSearchPlayers, resolveMarketShortlist, selectClubOpportunities } from '../data/marketOpportunities';
import { currentMarketFreeAgents, marketRefreshDays } from '../data/playerComparison';
import { marketFreeSnapshotForOffer } from '../data/wageBalance';
import { assessSquadNeeds, explainRecommendation } from '../engine/squadPlanning';
import { ComparisonDesk } from '../components/players/ComparisonDesk';
import { availableIncomingWage, FOREIGN_QUOTA, isFreeClub, LOAN_RETURN_TERMS, loanWage } from '../data/market';
import { inWindow } from '../data/calendar';
import { CinematicOverlay } from '../components/cinematic/Cinematic';
import { Player, Screen } from '../types';
import { positionLabel, positionShortLabel } from '../data/positionLabels';
import { MarketPlayerRow, searchKey } from './market/MarketPlayerRow';
import { IncomingOffers, Contracts, TransferHistory } from './market/MarketSideTabs';
import { OfferFlow } from './market/OfferFlow';

export { OfferFlow };

export const MarketScreen: React.FC<{ go?: (s: Screen) => void }> = ({ go }) => {
  const g = useGame();
  const [tab, setTab] = useState('firsat');
  const short = g.career.pending.marketShortlist ?? [];
  const [offer, setOffer] = useState<Player | null>(null);
  const [loanTarget, setLoanTarget] = useState<Player | null>(null);
  const [loanError, setLoanError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [searchLimit, setSearchLimit] = useState(24);
  const [posF, setPosF] = useState('all');
  const [ageF, setAgeF] = useState('all'); // all | u20 | 21_24 | 25_29 | 30p
  const [genMinF, setGenMinF] = useState('all'); // all | 60 | 70 | 80
  const [nationalityF, setNationalityF] = useState('all'); // all | local | foreign
  const [minPriceF, setMinPriceF] = useState('');
  const [maxPriceF, setMaxPriceF] = useState('');
  const [budgetOnly, setBudgetOnly] = useState(false);
  // Arama sonuçlarında serbest oyuncu ve kullanıcı tanımlı fiyat aralığı.
  const [freeOnly, setFreeOnly] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [compare, setCompare] = useState<Player | 'empty' | null>(null);
  const openOffers = g.incomingOffers.filter((o) => o.state === 'open').length;
  const { show, ToastView } = useToast();

  const wageUseB = g.mySquad.reduce((x, p) => x + p.wage, 0); // ₺B/ay
  const wageCapB = Math.round(((g.myClub.wageBudget + (g.budget?.wbExtra ?? 0)) * 1000)); // ₺B/ay tavan
  const wageHeadroomB = wageCapB - wageUseB;
  const inWin = inWindow(g.career.day);
  const cycle = marketRefreshDays(g.career.settings.marketRefresh);
  const needs = useMemo(() => assessSquadNeeds(g.mySquad, g.tactics[0].formation), [g.mySquad, g.tactics]);
  const loanIds = useMemo(() => new Set((g.loans ?? []).map((loan) => loan.playerId)), [g.loans]);

  // §11.1: refresh bazında seed'li tarama; kulüp başına en fazla bir hedef ve çevrimler arasında rotasyon.
  const market = useMemo(() => {
    const cycleNo = Math.floor(g.career.day / cycle);
    const pool: { p: Player; reason: string; rankScore: number }[] = [];
    const add = (p: Player, valueM: number, tieBreaker: number) => {
      if (pool.some((item) => item.p.id === p.id)) return;
      const explanation = explainRecommendation({ player: p, needs, squad: g.mySquad, league: g.myLeague, valueM, budgetM: g.budget.tb, wageHeadroomB, onLoan: loanIds.has(p.id), windowOpen: inWin });
      pool.push({ p, reason: explanation.reason, rankScore: explanation.score + tieBreaker * 0.001 });
    };
    selectClubOpportunities({ seed: g.career.seed, cycleNo, ownClubId: g.career.clubId, squads: g.squads }).forEach(({ player: p, clubId, rankScore }) => {
      const league = g.leagueOf[clubId] ?? clubByIdSafe(clubId)?.league ?? g.myLeague;
      const value = playerValue(p, league);
      if (value <= Math.max(0, g.budget.tb) * 4.5) add(p, value, rankScore);
    });
    // Never regenerate a signed (or retired) player as a free agent merely
    // because their stable ID still starts with the original free-agent prefix.
    const registered = new Set(Object.values(g.squads).flatMap((squad) => squad.map((player) => player.id)));
    [...(g.squads['FA'] ?? []), ...(g.squads['free'] ?? [])].slice(0, 5).forEach((p, index) => add(p, 0, -index));
    currentMarketFreeAgents(g.career.seed, cycleNo, g.myLeague).forEach((p, index) => {
      if (!registered.has(p.id) && !g.removedPlayers.includes(p.id)) add(p, 0, -index);
    });
    return pool.sort((a, b) => b.rankScore - a.rankScore || a.p.id.localeCompare(b.p.id)).slice(0, 64);
  }, [g.squads, g.mySquad, g.leagueOf, g.career.seed, g.career.day, g.career.clubId, g.budget.tb, g.myLeague, g.removedPlayers, cycle, needs, loanIds, inWin, wageHeadroomB]);

  const priceOf = (p: Player) => (isFreeClub(p.clubId) ? 0 : playerValue(p, g.leagueOf[p.clubId] ?? clubByIdSafe(p.clubId)?.league ?? g.myLeague));
  const nextRefresh = cycle - (g.career.day % cycle);

  const toggleShort = useCallback((player: Player) => {
    const id = player.id;
    const adding = !short.includes(id);
    const nextIds = adding ? [...short, id] : short.filter((candidate) => candidate !== id);
    const snapshots = g.career.pending.marketShortlistPlayers ?? [];
    const nextSnapshots = adding
      ? [...snapshots.filter((candidate) => candidate.id !== id), g.playerOf(id) ?? player]
      : snapshots.filter((candidate) => candidate.id !== id);
    g.updateMarketShortlist(nextIds, nextSnapshots);
  }, [short, g.career.pending.marketShortlistPlayers, g.playerOf, g.updateMarketShortlist]);

  const isFreeP = (p: Player) => isFreeClub(p.clubId);
  const minimumPrice = minPriceF.trim() === '' ? null : Number(minPriceF);
  const maximumPrice = maxPriceF.trim() === '' ? null : Number(maxPriceF);
  const validMinimumPrice = minimumPrice !== null && Number.isFinite(minimumPrice) ? Math.max(0, minimumPrice) : null;
  const validMaximumPrice = maximumPrice !== null && Number.isFinite(maximumPrice) ? Math.max(0, maximumPrice) : null;
  const invalidPriceRange = validMinimumPrice !== null && validMaximumPrice !== null && validMinimumPrice > validMaximumPrice;
  const priceOk = (p: Player) => {
    const v = priceOf(p);
    if (freeOnly && !isFreeP(p)) return false;
    if (validMinimumPrice !== null && v < validMinimumPrice) return false;
    if (validMaximumPrice !== null && v > validMaximumPrice) return false;
    return true;
  };

  const minimumGen = genMinF === 'all' ? null : Number(genMinF);
  const playerDetailsOk = (p: Player) => {
    if (ageF !== 'all' && !Number.isFinite(p.age)) return false;
    if (ageF === 'u20' && p.age > 20) return false;
    if (ageF === '21_24' && (p.age < 21 || p.age > 24)) return false;
    if (ageF === '25_29' && (p.age < 25 || p.age > 29)) return false;
    if (ageF === '30p' && p.age < 30) return false;
    if (minimumGen !== null && (!Number.isFinite(p.ratings.gen) || p.ratings.gen < minimumGen)) return false;
    if (nationalityF === 'local' && p.foreign !== false) return false;
    if (nationalityF === 'foreign' && p.foreign !== true) return false;
    return true;
  };

  const searchTerm = searchKey(search);
  const matchSearch = (p: Player) =>
    (posF === 'all' || p.group === posF) && playerDetailsOk(p) &&
    (searchKey(p.name).includes(searchTerm) || searchKey(clubByIdSafe(p.clubId)?.name ?? (isFreeP(p) ? 'serbest bosman' : '')).includes(searchTerm));

  // Discovery opportunities remain curated; search covers the entire current
  // world and cycle's free agents, including players outside that small pool.
  const searchPool = useMemo(() => {
    const candidates = marketSearchPlayers(g.squads, g.career.clubId, currentMarketFreeAgents(g.career.seed, Math.floor(g.career.day / cycle), g.myLeague).filter((player) => !g.removedPlayers.includes(player.id)));
    const opportunities = new Map(market.map((item) => [item.p.id, item]));
    return candidates.map((p) => opportunities.get(p.id) ?? { p, reason: isFreeP(p) ? 'Serbest oyuncu' : 'Kulüp kadrosundaki oyuncu' });
  }, [g.squads, g.removedPlayers, g.career.clubId, g.career.seed, g.career.day, g.myLeague, cycle, market]);
  const filtered = searchPool.filter((m) => matchSearch(m.p) && priceOk(m.p));
  const visibleSearch = filtered.filter((m) => !budgetOnly || priceOf(m.p) <= g.budget.tb);
  const visibleOpportunities = market.filter((m) => !budgetOnly || priceOf(m.p) <= g.budget.tb).slice(0, 8);
  const filtersActive = !!searchTerm || posF !== 'all' || ageF !== 'all' || genMinF !== 'all' || nationalityF !== 'all' || minPriceF.trim() !== '' || maxPriceF.trim() !== '' || freeOnly || budgetOnly;
  useEffect(() => { setSearchLimit(24); }, [search, posF, ageF, genMinF, nationalityF, minPriceF, maxPriceF, freeOnly, budgetOnly]);
  const resetFilters = () => { setSearch(''); setPosF('all'); setAgeF('all'); setGenMinF('all'); setNationalityF('all'); setMinPriceF(''); setMaxPriceF(''); setFreeOnly(false); setBudgetOnly(false); };
  // Only fallback snapshots are repriced; registered players always win lookup.
  const savedShortlistPlayers = (g.career.pending.marketShortlistPlayers ?? []).map((player) => marketFreeSnapshotForOffer(player, g.myLeague));
  const shortlistRows = resolveMarketShortlist(short, savedShortlistPlayers, (id) => g.playerOf(id) ?? market.find((item) => item.p.id === id)?.p ?? null)
    .filter((player) => !g.removedPlayers.includes(player.id))
    .map((player) => ({ p: player, reason: market.find((item) => item.p.id === player.id)?.reason ?? 'Kalıcı kısa liste hedefi' }));

  const requestLoan = useCallback((player: Player) => { setLoanError(null); setLoanTarget(player); }, []);
  const confirmLoan = () => {
    if (!loanTarget) return;
    const result = g.loanIn(loanTarget);
    if (!result.ok) { setLoanError(result.reason ?? 'Kiralanamadı.'); return; }
    show(`🔁 ${loanTarget.name} sezon sonuna dek kiralandı`, 'ok');
    setLoanTarget(null); setLoanError(null);
  };
  const ownIds = useMemo(() => new Set(g.mySquad.map((player) => player.id)), [g.mySquad]);
  const renderRow = (m: { p: Player; reason: string }) => <MarketPlayerRow key={m.p.id}
    player={m.p} reason={m.reason} price={priceOf(m.p)} inShort={short.includes(m.p.id)}
    alreadyOwn={ownIds.has(m.p.id)} onLoanNow={loanIds.has(m.p.id)} inWindow={inWin}
    onShort={toggleShort} onOffer={setOffer} onLoan={requestLoan} onCompare={setCompare} />;

  return (
    <div className="m26-market h-full flex flex-col">
      <div className="px-4 pt-4 pb-2">
        <div className="flex items-center justify-between">
          <h1 className="text-primary font-bold text-[22px] tracking-tight">Piyasa</h1>
          <span className={`text-[10px] font-bold border rounded-md px-2 py-1 ${inWin ? 'bg-ok/10 border-ok/30 text-ok' : 'bg-warn/10 border-warn/40 text-warn'}`}>{inWin ? 'Pencere açık' : 'Pencere kapalı · yalnız serbest'}</span>
        </div>
        <p className="text-muted text-[11px] mt-0.5">Transfer fırsatları · yenilenme: <b className="text-amber num">{nextRefresh}g</b></p>
        <button type="button" onClick={() => setCompare('empty')} className="w-full mt-2 min-h-[44px] flex items-center justify-center gap-1.5 rounded-xl border border-amber/35 bg-amber/5 text-amber text-[11.5px] font-bold"><GameIcon id="market" className="w-4 h-4" />Oyuncu Karşılaştırma Masası</button>
      </div>

      <div className="mx-4 mb-2.5 flex items-center justify-between bg-surface border border-line rounded-lg px-3 py-2.5">
        <div>
          <div className="text-muted text-[8.5px] uppercase tracking-[0.1em] font-extrabold mb-0.5">Transfer bütçesi</div>
          <div className="num text-primary font-extrabold text-[18px] leading-none">₺{g.budget.tb.toFixed(3)}M</div>
        </div>
        <span className="text-[10px] font-bold border border-line rounded-md px-2 py-1 text-muted" title="TFF 2026-27 kuralı: kadrodaki toplam yabancı sınırı">Yabancı: <b className="text-info num">{g.mySquad.filter((x) => x.foreign).length}/{FOREIGN_QUOTA[g.myLeague] ?? 8}</b></span>
      </div>

      <div className="px-4 pb-2 flex gap-1.5 overflow-x-auto no-scrollbar" aria-label="Piyasa sekmeleri">
        {([['firsat', 'Fırsatlar'], ['ara', 'Oyuncu Ara'], ['kisa', `Kısa Liste${short.length ? ` · ${short.length}` : ''}`]] as const).map(([v, l]) => (
          <button key={v} onClick={() => setTab(v)} className={`shrink-0 min-h-[44px] px-3 rounded-lg text-[11px] font-bold border ${tab === v ? 'text-amber border-amber/60 bg-amber/10' : 'text-muted border-line bg-surface'}`}>{l}</button>
        ))}
        <button onClick={() => setMoreOpen(true)} className={`shrink-0 min-h-[44px] px-3 rounded-lg text-[11px] font-bold border ${['gelen', 'sozlesme', 'gecmis'].includes(tab) ? 'text-amber border-amber/60 bg-amber/10' : 'text-muted border-line bg-surface'}`}>Diğer{openOffers ? ` ●${openOffers}` : ''}</button>
      </div>

      <div className="m26-market-list flex-1 overflow-y-auto no-scrollbar px-4 pb-6 space-y-2.5">
        {['gelen', 'sozlesme', 'gecmis'].includes(tab) && (
          <button onClick={() => setTab('firsat')} className="text-amber text-[11px] font-bold min-h-[36px]">‹ Ana piyasaya dön</button>
        )}
        {(tab === 'firsat' || tab === 'ara') && (
          <div className="flex items-center justify-between">
            <span className="text-muted text-[10.5px]">{(tab === 'firsat' ? market.filter((m) => !budgetOnly || priceOf(m.p) <= g.budget.tb).slice(0, 8) : filtered.filter((m) => !budgetOnly || priceOf(m.p) <= g.budget.tb)).length} oyuncu</span>
            <button onClick={() => setBudgetOnly(!budgetOnly)} aria-pressed={budgetOnly} className={`min-h-[36px] px-2.5 rounded-md border text-[10px] font-bold ${budgetOnly ? 'text-amber border-amber bg-amber/10' : 'text-muted border-line'}`}>Değeri ≤ bütçe {budgetOnly ? '✓' : ''}</button>
          </div>
        )}
        {tab === 'firsat' && (
          <>
            <Card>
              <div data-testid="market-needs" className="text-primary text-[12px] font-bold">Kadroya göre keşif · {g.tactics[0].formation}</div>
              <p className="text-secondary text-[11px] mt-1 leading-snug">{needs.some((need) => need.shortfall > 0)
                ? `Öncelik: ${needs.filter((need) => need.shortfall > 0).slice(0, 3).map((need) => `${need.label} (${need.available}/${need.target})`).join(' · ')}.`
                : 'Bu planın her mevki grubunda hedeflenen seçenek sayısı var.'}</p>
              <p className="text-muted text-[10px] mt-1 leading-snug">Çevrimde kulüp başına en fazla bir aday ve serbestler taranır; mevki açığı, değer ve kısıtlar sıralanır. İkinci mevkiler birden fazla grupta sayılabilir. Değer bir modeldir; anlaşma garantisi değildir.</p>
            </Card>
            {visibleOpportunities.map(renderRow)}
            {visibleOpportunities.length === 0 && <p className="text-secondary text-[12px] text-center py-5">Bu bütçeyle eşleşen fırsat yok. Bütçe filtresini kapatmayı deneyebilirsin.</p>}
          </>
        )}
        {tab === 'ara' && (
          <>
            <div className="space-y-2">
              <input value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Oyuncu veya kulüp ara" placeholder="Oyuncu veya kulüp adı ara…" className="w-full bg-surface border border-line rounded-xl px-4 min-h-touch text-primary text-[14px] focus:outline-none focus:border-amber placeholder:text-muted" />
              <div className="grid grid-cols-5 gap-1.5" role="group" aria-label="Mevki filtresi">
                {(['all', 'GK', 'CB', 'FB', 'WB', 'DM', 'CM', 'AM', 'WG', 'ST'] as const).map((value) => {
                  const label = value === 'all' ? 'Tümü' : positionShortLabel(value);
                  const accessibleLabel = value === 'all' ? 'Tüm mevkiler' : positionLabel(value);
                  return <button key={value} type="button" aria-pressed={posF === value} aria-label={accessibleLabel}
                    onClick={() => setPosF(value)} className={`min-h-[36px] rounded-lg border text-[10px] font-bold ${posF === value ? 'bg-amber/15 border-amber/60 text-amber' : 'border-line bg-surface text-secondary'}`}>{label}</button>;
                })}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <label className="min-w-0 space-y-1">
                  <span className="block text-muted text-[9px] font-bold uppercase tracking-wide">Yaş</span>
                  <select aria-label="Yaş filtresi" value={ageF} onChange={(e) => setAgeF(e.target.value)} className="w-full min-h-[40px] rounded-lg border border-line bg-surface px-2 text-[11px] text-primary focus:outline-none focus:border-amber">
                    <option value="all">Tüm yaşlar</option><option value="u20">20 ve altı</option><option value="21_24">21–24</option><option value="25_29">25–29</option><option value="30p">30 ve üstü</option>
                  </select>
                </label>
                <label className="min-w-0 space-y-1">
                  <span className="block text-muted text-[9px] font-bold uppercase tracking-wide">Uyruk</span>
                  <select aria-label="Yerli / yabancı filtresi" value={nationalityF} onChange={(e) => setNationalityF(e.target.value)} className="w-full min-h-[40px] rounded-lg border border-line bg-surface px-2 text-[11px] text-primary focus:outline-none focus:border-amber">
                    <option value="all">Yerli + yabancı</option><option value="local">Yerli</option><option value="foreign">Yabancı</option>
                  </select>
                </label>
                <label className="min-w-0 space-y-1">
                  <span className="block text-muted text-[9px] font-bold uppercase tracking-wide">En düşük GEN</span>
                  <select aria-label="En düşük GEN" value={genMinF} onChange={(e) => setGenMinF(e.target.value)} className="w-full min-h-[40px] rounded-lg border border-line bg-surface px-2 text-[11px] text-primary focus:outline-none focus:border-amber">
                    <option value="all">Tümü</option><option value="60">60+</option><option value="70">70+</option><option value="80">80+</option>
                  </select>
                </label>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <label className="min-w-0 space-y-1">
                  <span className="block text-muted text-[9px] font-bold uppercase tracking-wide">En az değer · ₺M</span>
                  <input type="number" min="0" step="0.01" inputMode="decimal" aria-label="En düşük piyasa değeri ₺M" value={minPriceF} onChange={(e) => setMinPriceF(e.target.value)} placeholder="Alt sınır yok" className="w-full min-h-[40px] rounded-lg border border-line bg-surface px-2 text-[11px] text-primary placeholder:text-muted focus:outline-none focus:border-amber" />
                </label>
                <label className="min-w-0 space-y-1">
                  <span className="block text-muted text-[9px] font-bold uppercase tracking-wide">En çok değer · ₺M</span>
                  <input type="number" min="0" step="0.01" inputMode="decimal" aria-label="En yüksek piyasa değeri ₺M" value={maxPriceF} onChange={(e) => setMaxPriceF(e.target.value)} placeholder="Üst sınır yok" className="w-full min-h-[40px] rounded-lg border border-line bg-surface px-2 text-[11px] text-primary placeholder:text-muted focus:outline-none focus:border-amber" />
                </label>
              </div>
              <p className="text-muted text-[9.5px] leading-snug">Tutarlar ₺M cinsinden tahmini piyasa değeridir; gerçek transfer bedeli pazarlıkta belirlenir.</p>
              {invalidPriceRange && <p role="alert" className="text-danger text-[10px]">En düşük değer, en yüksek değerden büyük olamaz.</p>}
              <div className="flex gap-1.5 flex-wrap">
                <button data-filter="free" onClick={() => setFreeOnly(!freeOnly)} aria-pressed={freeOnly}
                  className={`min-h-[36px] px-2.5 rounded-md border text-[10.5px] font-bold ${freeOnly ? 'text-amber border-amber bg-amber/10' : 'text-muted border-line bg-surface'}`}>
                  🔓 Serbest / Bosman {freeOnly ? '✓' : ''}
                </button>
                <button data-filter="budget" onClick={() => setBudgetOnly(!budgetOnly)} aria-pressed={budgetOnly}
                  className={`min-h-[36px] px-2.5 rounded-md border text-[10.5px] font-bold ${budgetOnly ? 'text-amber border-amber bg-amber/10' : 'text-muted border-line bg-surface'}`}>
                  Değeri ≤ bütçe {budgetOnly ? '✓' : ''}
                </button>
                {filtersActive && (
                  <button onClick={resetFilters}
                    className="min-h-[36px] px-2.5 rounded-md border border-line text-[10.5px] font-bold text-muted">Filtreleri temizle ✕</button>
                )}
              </div>
            </div>
            <p className="text-muted text-[10.5px] leading-snug">Arama, diğer kulüplerin tüm güncel kadrolarını ve serbest oyuncuları kapsar.</p>
            {visibleSearch.length === 0 && !invalidPriceRange && <div className="text-muted text-center py-8 border border-dashed border-line rounded-xl text-[12px] leading-relaxed">Bu kriterde piyasada oyuncu yok. Aramayı veya filtreleri değiştirmeyi dene.</div>}
            {visibleSearch.slice(0, searchLimit).map(renderRow)}
            {visibleSearch.length > searchLimit && <button type="button" onClick={() => setSearchLimit((limit) => limit + 24)} className="w-full min-h-touch rounded-xl border border-amber/50 bg-amber/10 text-amber text-[12px] font-bold">
              Daha fazla oyuncu göster · {Math.min(searchLimit, visibleSearch.length)}/{visibleSearch.length}
            </button>}
          </>
        )}
        {tab === 'kisa' && (shortlistRows.length === 0
          ? <div className="text-muted text-center py-8 border border-dashed border-line rounded-xl text-[12px] leading-relaxed">Bu görünümde oyuncu yok.<br />Bir oyuncuyu ★ ile eklediğinde pazar yenilense ve uygulama yeniden açılsa bile burada kalır.</div>
          : shortlistRows.map(renderRow))}
        {tab === 'gelen' && <IncomingOffers />}
        {tab === 'sozlesme' && <Contracts />}
        {tab === 'gecmis' && <TransferHistory />}
      </div>

      <Sheet open={moreOpen} onClose={() => setMoreOpen(false)} title="Diğer piyasa bölümleri">
        <div className="pb-2">
          {([['gelen', `Gelen Teklifler${openOffers ? ` · ${openOffers}` : ''}`], ['sozlesme', 'Sözleşmeler'], ['gecmis', 'Transfer Geçmişi']] as const).map(([v, l]) => (
            <button key={v} onClick={() => { setTab(v); setMoreOpen(false); }} className="w-full min-h-[48px] flex items-center gap-3 text-left text-[13.5px] text-primary border-b border-line/40 last:border-0">
              <span className="w-5 h-5 inline-block text-secondary">{(() => { const I = ICONS.market; return I ? <I /> : null; })()}</span>
              <span className="flex-1">{l}</span>
              <span className="w-4 h-4 inline-block text-muted">{(() => { const I = ICONS.chevron; return I ? <I /> : null; })()}</span>
            </button>
          ))}
          <p className="text-muted text-[10.5px] leading-snug mt-3">Dar ekranda sekme kalabalığını azaltmak için tek menüde toplanır.</p>
        </div>
      </Sheet>

      <Sheet open={!!loanTarget} onClose={() => { setLoanTarget(null); setLoanError(null); }} title="Kiralama Koşulları">
        {loanTarget && <div className="space-y-3 pb-3">
          <p className="text-primary text-[13px] font-bold">{loanTarget.name} · {clubByIdSafe(loanTarget.clubId)?.name ?? 'Kulüp'}</p>
          <div className="rounded-xl border border-line bg-surface p-3 text-[12px] text-secondary space-y-1">
            <p>Bonservis: ₺0 · süre: sezon sonuna kadar.</p>
            <p>Kulübünün aylık maaş payı: <b className="text-primary">₺{loanWage(loanTarget)}B/ay</b> · kullanılabilir: ₺{availableIncomingWage(wageHeadroomB)}B/ay.</p>
            <p>{LOAN_RETURN_TERMS}</p>
          </div>
          {!inWin && <p role="alert" className="text-danger text-[12px]">Transfer penceresi kapalı.</p>}
          {loanWage(loanTarget) > availableIncomingWage(wageHeadroomB) && <p role="alert" className="text-danger text-[12px]">Kiralık maaş payı, kullanılabilir maaş bütçesini aşıyor.</p>}
          {loanError && <p role="alert" className="text-danger text-[12px]">{loanError}</p>}
          <p className="text-muted text-[11px]">Kulüp onayı, kadro ve mali koşullar son onayda yeniden kontrol edilir.</p>
          <div className="grid grid-cols-2 gap-2">
            <Btn variant="secondary" onClick={() => { setLoanTarget(null); setLoanError(null); }}>Vazgeç</Btn>
            <Btn variant="amber" testId="loan-confirm" disabled={!inWin || loanWage(loanTarget) > availableIncomingWage(wageHeadroomB)} onClick={confirmLoan}>Kiralamayı Onayla</Btn>
          </div>
        </div>}
      </Sheet>

      <CinematicOverlay open={!!offer} onClose={() => setOffer(null)} title="Transfer Görüşmesi" reducedMotion={g.career.settings.reduceMotion}>
        {offer && (
          <OfferFlow
            p={offer}
            price={priceOf(offer)}
            tb={g.budget.tb}
            wageHeadroom={wageHeadroomB}
            inWindow={inWin || isFreeClub(offer.clubId)}
            onDone={(ok, msg) => { show(msg, ok ? 'ok' : 'warn'); if (ok) setOffer(null); }}
            onCancel={() => setOffer(null)}
            onHome={go ? () => go('hub') : undefined}
            buy={g.buyPlayer}
          />
        )}
      </CinematicOverlay>
      {compare !== null && <ComparisonDesk initialPlayer={compare === 'empty' ? null : compare} onClose={() => setCompare(null)} />}
      {ToastView}
    </div>
  );
};
