// HM26 — Piyasa ekranının parçası (Market.tsx'ten taşındı; davranış değişmedi).
import React, { useEffect, useRef, useState } from 'react';
import { useGame } from '../../store/game';
import { Btn } from '../../components/ui/kit';
import { PlayerPortrait } from '../../components/assets/Portrait';
import { Crest } from '../../components/assets/Crest';
import { clubByIdSafe } from '../../data/clubs';
import { playerValue } from '../../data/gen';
import { balanceM } from '../../data/clubDevelopment';
import { availableIncomingWage, FOREIGN_QUOTA, isFreeClub } from '../../data/market';
import { inWindow } from '../../data/calendar';
import { counterCashAsk, defaultTransferStatus, sellOnCredit, transferLeakRisk, transferOfferLeaks, transferWageDemand, transferWageRange, type TransferContractYears, type TransferPlayerStatus } from '../../data/transferNegotiation';
import { playerToneHints, respondToPlayerWithTone, respondToSellerWithTone, sellerToneHints, transferRevealForGen, type PlayerToneResult, type TransferTone } from '../../data/transferPresentation';
import { managerTransferLine, playerTransferLine, sellerTransferLine, signedTransferLine, signingReadyLine, transferAnnouncement, transferLeakLine, playerFanMessage } from '../../data/transferVoices';
import { TransferSubtitle, TransferTheatre } from '../../components/transfer/TransferTheatre';
import { TransferRevealMoments } from '../../components/transfer/TransferRevealMoments';
import { CinematicLayout, CinematicActionGuard, resetCinematicScroll, type CameraCue } from '../../components/cinematic/Cinematic';
import { transferVoiceVolume, useTransferSpeech } from '../../components/transfer/useTransferSpeech';
import { audio } from '../../audio/engine';
import { Player } from '../../types';
import { positionLabel } from '../../data/positionLabels';

// Hareketli transfer masası: sahne durumları yalnız bu açık görüşmenin belleğinde tutulur.
type OfferStage = 'offer' | 'seller' | 'player' | 'review' | 'signed';
const TONES: { value: TransferTone; label: string }[] = [
  { value: 'calm', label: 'Sakin' }, { value: 'witty', label: 'Esprili' }, { value: 'firm', label: 'Sert' },
];

export const OfferFlow: React.FC<{
  p: Player; price: number; tb: number; wageHeadroom: number; inWindow: boolean;
  onDone: (ok: boolean, msg: string) => void;
  onCancel: () => void;
  buy: (p: Player, fee: number, wage: number, years?: number, status?: TransferPlayerStatus, swapPlayerId?: string, sellOnPct?: number) => { ok: boolean; reason?: string };
  onHome?: () => void;
}> = ({ p, price, tb, wageHeadroom, inWindow, onDone, onCancel, buy, onHome }) => {
  const g = useGame();
  const seller = isFreeClub(p.clubId) ? null : clubByIdSafe(p.clubId) ?? null;
  const voice = useTransferSpeech();
  const [stage, setStage] = useState<OfferStage>('offer');
  const [fee, setFee] = useState(Math.round(price * 10) / 10);
  const [swapId, setSwapId] = useState('');
  const [sellOnPct, setSellOnPct] = useState(0);
  const validReferenceWage = Number.isSafeInteger(p.wage) && p.wage >= 0;
  const referenceWage = validReferenceWage ? p.wage : 0;
  const [years, setYears] = useState<TransferContractYears>(3);
  const [status, setStatus] = useState<TransferPlayerStatus>(() => defaultTransferStatus(p.ratings.gen));
  const [wage, setWage] = useState(() => transferWageDemand(referenceWage, defaultTransferStatus(p.ratings.gen), 3));
  const [sellerAsk, setSellerAsk] = useState(Math.round(price * 1.2 * 100) / 100);
  const [patience, setPatience] = useState(3);
  const [round, setRound] = useState(0);
  const [sellerAgreed, setSellerAgreed] = useState(false);
  const [sellerWalked, setSellerWalked] = useState(false);
  const [sellerDiscount, setSellerDiscount] = useState(0);
  const [sellerExtraPatience, setSellerExtraPatience] = useState(false);
  const [sellerTone, setSellerTone] = useState<TransferTone | null>(null);
  const [playerTone, setPlayerTone] = useState<TransferTone | null>(null);
  const [sellerVariant, setSellerVariant] = useState<0 | 1>(0);
  const [playerVariant, setPlayerVariant] = useState<0 | 1>(0);
  const [triedPlayerTones, setTriedPlayerTones] = useState<TransferTone[]>([]);
  const [playerDiscount, setPlayerDiscount] = useState(0);
  const [playerRound, setPlayerRound] = useState(0);
  const [playerResponse, setPlayerResponse] = useState<PlayerToneResult | null>(null);
  const [agreedFee, setAgreedFee] = useState<number | null>(null);
  const [leaked, setLeaked] = useState(false);
  const [signedFee, setSignedFee] = useState(0);
  const [signedSwap, setSignedSwap] = useState<Player | null>(null);
  const [signedBudget, setSignedBudget] = useState(0);
  const [signedWageRoom, setSignedWageRoom] = useState(0);
  const [showReveal, setShowReveal] = useState(false);
  const sellerSubmitted = useRef(false);
  const playerSubmitted = useRef(false);
  const signedOnce = useRef(false);
  const stageRef = useRef<HTMLDivElement>(null);
  const crowdTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const originalSquad = useRef(g.mySquad);
  useEffect(() => { resetCinematicScroll(stageRef.current); }, [stage, showReveal]);
  useEffect(() => () => { if (crowdTimer.current) clearTimeout(crowdTimer.current); audio.stopCrowd(); }, []);

  const swapPlayer = swapId ? g.mySquad.find((x) => x.id === swapId) ?? null : null;
  const swapVal = swapPlayer ? Math.round(playerValue(swapPlayer, g.myLeague) * 0.85 * 10) / 10 : 0;
  const swapOptions = g.mySquad.filter((x) => (x.injuredDays ?? 0) === 0 && !g.loans?.some((loan) => loan.playerId === x.id))
    .sort((a, b) => playerValue(b, g.myLeague) - playerValue(a, g.myLeague));
  const sellOnValue = seller ? sellOnCredit(price, sellOnPct) : 0;
  const offerValue = fee + swapVal + sellOnValue;
  const floor = Math.round(price * 0.92 * 100) / 100;
  const counterFee = counterCashAsk(sellerAsk, swapVal, sellOnValue);
  const leakRisk = transferLeakRisk({ playerGen: p.ratings.gen, price, offerValue, round: round + 1 });
  const demandBase = transferWageDemand(referenceWage, status, years, leaked);
  const cappedPlayerDiscount = Math.min(playerDiscount, Math.floor(demandBase * 0.03));
  const demandWage = demandBase - cappedPlayerDiscount;
  const wageRange = transferWageRange(referenceWage);
  const availableWage = availableIncomingWage(wageHeadroom, swapPlayer?.wage ?? 0);
  const wageBreach = wage > availableWage;
  const quotaTeam = swapPlayer ? g.mySquad.filter((x) => x.id !== swapPlayer.id) : g.mySquad;
  const foreignCount = quotaTeam.filter((x) => x.foreign).length;
  const quota = FOREIGN_QUOTA[g.myLeague] ?? 8;
  const quotaBreach = !!p.foreign && foreignCount >= quota;
  const squadFull = g.mySquad.length >= 30 && !swapPlayer;
  const playerLabel = status === 'yildiz' ? 'Yıldız' : status === 'ilk11' ? 'İlk 11' : 'Rotasyon';
  const reveal = transferRevealForGen(p.ratings.gen);
  const voiceKey = `${g.career.seed}|${g.career.day}|${p.id}`;
  const sellerInput = { price, currentAsk: sellerAsk, floor, patience, offerValue, usedDiscount: sellerDiscount,
    usedExtraPatience: sellerExtraPatience, seed: g.career.seed, day: g.career.day, playerId: p.id, round: round + 1 };
  const subtitle = <TransferSubtitle line={voice.lastLine} muted={voice.muted} systemMuted={transferVoiceVolume() <= 0}
    emptyText={stage === 'signed' && showReveal ? 'Tanıtım anonsunu veya oyuncunun ilk mesajını seçebilirsin.' : undefined}
    onReplay={() => { if (voice.lastLine) voice.play(voice.lastLine); }} onSkip={voice.stop}
    onToggle={() => { if (!voice.muted) { if (crowdTimer.current) clearTimeout(crowdTimer.current); audio.stopCrowd(); } voice.toggle(); }} />;
  const theatreMode = stage === 'signed' && showReveal ? 'reveal' : stage === 'seller' || (stage === 'offer' && !!seller) ? 'seller' : 'player';
  const significantResponse = voice.lastLine && ((stage === 'seller' && voice.lastLine.speaker === 'representative')
    || (stage === 'player' && !!playerResponse && voice.lastLine.speaker === 'player')
    || (stage === 'review' && voice.lastLine.speaker === 'player'));
  const managerReply = voice.lastLine?.speaker === 'manager' && ((stage === 'offer' && !!sellerTone) || (stage === 'player' && !!playerTone));
  const cameraCue: CameraCue = significantResponse || managerReply
    ? { key: `${stage}:${voice.lastLine!.id}:${round}:${playerRound}`, target: managerReply ? 'manager' : 'opponent' } : null;
  const theatre = <TransferTheatre mode={theatreMode} player={p} club={g.myClub} seller={seller} manager={g.career.manager}
    speaking={voice.speaking} cinematic cameraCue={cameraCue} beat={stage} />;
  const clearPlayerResponse = () => { setPlayerResponse(null); setPlayerTone(null); playerSubmitted.current = false; voice.clear(); };
  const chooseTerms = (nextStatus: TransferPlayerStatus, nextYears: TransferContractYears) => {
    const base = transferWageDemand(referenceWage, nextStatus, nextYears, leaked);
    const discount = Math.min(playerDiscount, Math.floor(base * 0.03));
    setStatus(nextStatus); setYears(nextYears); setWage(base - discount); clearPlayerResponse();
  };
  const goOffer = () => { sellerSubmitted.current = false; setSellerTone(null); setAgreedFee(null); voice.clear(); setStage('offer'); };
  const goPlayer = (finalFee: number) => { setAgreedFee(finalFee); clearPlayerResponse(); setStage('player'); };

  const sendOffer = () => {
    if (sellerSubmitted.current || !inWindow || fee > tb || (seller && !sellerTone)) return;
    sellerSubmitted.current = true;
    const nextRound = round + 1;
    setRound(nextRound);
    if (seller && sellerTone) {
      const response = respondToSellerWithTone({ ...sellerInput, tone: sellerTone });
      setSellerAsk(response.ask);
      setPatience(response.patience);
      setSellerAgreed(response.outcome === 'accept');
      setSellerWalked(response.outcome === 'walk');
      setSellerDiscount(response.usedDiscount);
      setSellerExtraPatience(response.usedExtraPatience);
      voice.play(sellerTransferLine(response.outcome, voiceKey, { round: nextRound, offerValue, ask: sellerInput.currentAsk }));
      setStage('seller');
    } else {
      setAgreedFee(0);
      voice.clear();
      setStage('player');
    }
    if (!leaked && transferOfferLeaks({ seed: g.career.seed, day: g.career.day, playerId: p.id, round: nextRound, risk: leakRisk })) {
      setLeaked(true);
      const id = `transfer-leak-${p.id}-${g.career.day}`;
      g.setInbox((messages) => messages.some((item) => item.id === id) ? messages : [{
        id, kind: 'transfer', title: 'Pazarlık basına sızdı',
        body: seller
          ? `Basın, ${seller.short} ile ${p.name} için görüşme yapıldığını öğrendi. Oyuncunun ücret beklentisi güncellendi; yeni teklifinde %5 daha yüksek maaş talep ediyor.`
          : `Basın, serbest oyuncu ${p.name} ile görüşme yapıldığını öğrendi. Oyuncunun ücret beklentisi güncellendi; yeni teklifinde %5 daha yüksek maaş talep ediyor.`,
        day: g.career.day, read: false,
      }, ...messages]);
    }
  };
  const sendPlayerOffer = () => {
    if (playerSubmitted.current || !validReferenceWage || !playerTone || wageBreach || agreedFee === null) return;
    playerSubmitted.current = true;
    const response = respondToPlayerWithTone({ baseDemand: demandBase, offeredWage: wage, usedDiscount: playerDiscount,
      tone: playerTone, alreadyTried: triedPlayerTones.includes(playerTone), seed: g.career.seed, day: g.career.day, playerId: p.id });
    setTriedPlayerTones((prior) => prior.includes(playerTone) ? prior : [...prior, playerTone]);
    setPlayerDiscount(response.usedDiscount);
    setPlayerRound((prior) => prior + 1);
    setPlayerResponse(response);
    setPlayerTone(null);
    voice.play(playerTransferLine(response.accepted, voiceKey, {
      round: playerRound + 1, offeredWage: wage, demand: response.demand, status,
    }));
  };
  const signDeal = () => {
    if (signedOnce.current || !validReferenceWage || agreedFee === null || !playerResponse?.accepted || wageBreach || quotaBreach || squadFull || !inWindow || agreedFee > tb) return;
    signedOnce.current = true;
    const result = buy(p, agreedFee, wage, years, status, swapPlayer?.id, seller ? sellOnPct : 0);
    if (!result.ok) { signedOnce.current = false; onDone(false, result.reason ?? 'İmza tamamlanamadı.'); return; }
    setSignedFee(agreedFee);
    setSignedSwap(swapPlayer);
    setSignedBudget(balanceM(tb - agreedFee));
    setSignedWageRoom(wageHeadroom - wage + (swapPlayer?.wage ?? 0));
    setShowReveal(false);
    setStage('signed');
    voice.play(signedTransferLine(voiceKey));
    if (!voice.muted) { audio.unlock(); audio.prepareAtmosphere(); audio.play('click'); }
  };
  const openReveal = () => {
    if (showReveal) return;
    voice.clear();
    setShowReveal(true);
    if (!voice.muted) {
      audio.unlock(); audio.play('celebrate');
      if (reveal !== 'press') { audio.startCrowd(); crowdTimer.current = setTimeout(() => audio.stopCrowd(), 6000); }
    }
  };
  const newMeeting = () => {
    setRound(0); setPatience(3); setSellerAsk(Math.round(price * 1.2 * 100) / 100);
    setSellerWalked(false); setSellerAgreed(false); setSellerDiscount(0); setSellerExtraPatience(false);
    goOffer();
  };
  const samePosition = originalSquad.current.filter((candidate) => candidate.group === p.group);
  const bestPositionGen = samePosition.length ? Math.max(...samePosition.map((candidate) => candidate.ratings.gen)) : null;
  const leakNotice = leaked && <div role="status" className="rounded-lg bg-warn/10 border border-warn/40 p-3 text-warn text-[12px]">Görüşme basına sızdı; oyuncunun temel maaş beklentisi %5 arttı. <button type="button" className="font-bold underline" onClick={() => voice.play(transferLeakLine)}>Sızıntı haberini dinle</button></div>;
  const replyChoices = (phase: 'seller' | 'player') => {
    const selected = phase === 'seller' ? sellerTone : playerTone;
    const selectedVariant = phase === 'seller' ? sellerVariant : playerVariant;
    return <div className="transfer-replies" role="group" aria-label={phase === 'seller' ? 'Kulüp görüşmesi cevapları' : 'Oyuncu görüşmesi cevapları'}>
      {TONES.flatMap(({ value, label }) => ([0, 1] as const).map((variant) => {
        const line = managerTransferLine(value, phase, voiceKey, phase === 'seller' ? round + 1 : playerRound + 1, variant);
        const hints = phase === 'seller' ? sellerToneHints(sellerInput, value) : playerToneHints(demandBase, cappedPlayerDiscount, value, triedPlayerTones.includes(value));
        return <button type="button" key={`${value}-${variant}`} className="transfer-reply" aria-pressed={selected === value && selectedVariant === variant} data-testid={`transfer-reply-${phase}-${value}${variant ? '-alt' : ''}`} onClick={() => {
          if (phase === 'seller') { setSellerTone(value); setSellerVariant(variant); }
          else { setPlayerTone(value); setPlayerVariant(variant); playerSubmitted.current = false; }
          voice.play(line);
        }}><span className="transfer-reply__tone block">{label} · {variant + 1}. ifade · {line.src ? 'Ses kaydı var' : 'Yalnız yazı'}</span><span className="transfer-reply__label">“{line.text}”</span><span className="transfer-reply__hint">{hints.join(' · ')}</span></button>;
      }))}
    </div>;
  };
  const termsFacts = (finalFee: number) => <div className="transfer-facts">
    <div><span>Nakit bonservis</span><strong>{!seller ? 'Bedelsiz · ₺0M' : `₺${finalFee.toFixed(2)}M`}</strong></div>
    <div><span>Aylık maaş</span><strong>₺{wage} bin/ay</strong></div>
    <div><span>Süre / rol</span><strong>{years} yıl · {playerLabel}</strong></div>
    <div><span>Sabit maaş toplamı</span><strong>₺{(wage * 12 * years / 1000).toFixed(2)}M</strong></div>
  </div>;

  return <CinematicLayout ref={stageRef} testId="transfer-flow" stage={stage} scene={theatre} subtitle={subtitle}>
    <div className="flex items-center gap-1 text-[10px] font-bold tracking-wide text-secondary" aria-label="Görüşme adımları">
      <span className={stage === 'offer' || stage === 'seller' ? 'text-amber' : ''}>01 {seller ? 'KULÜP' : 'SERBEST'}</span><span>—</span>
      <span className={stage === 'player' ? 'text-amber' : ''}>02 OYUNCU</span><span>—</span>
      <span className={stage === 'review' || stage === 'signed' ? 'text-amber' : ''}>03 İMZA</span>
    </div>
    {!inWindow && <div role="alert" className="bg-danger/10 border border-danger/40 rounded-xl p-3 text-[12.5px] text-danger font-semibold">Pencere kapalı — kulüplü oyuncu alınamaz.</div>}

    {stage === 'offer' && <div className="space-y-4">
      <div className="bg-base rounded-xl p-3 flex items-center gap-3">
        <PlayerPortrait player={p} size={44} /><div className="flex-1 min-w-0"><div className="text-primary font-bold truncate">{p.name}</div><div className="text-secondary text-[12px]">{seller?.name ?? 'Serbest oyuncu'} · {p.ratings.gen} GEN · {p.age} yaş</div></div>
        <div className="text-right"><div className="m26-overline">Piyasa</div><div className="num text-amber font-bold">₺{price.toFixed(1)}M</div></div>
      </div>
      {seller ? <>
        <div className="transfer-facts"><div><span>Satıcı beklentisi</span><strong>₺{sellerAsk.toFixed(2)}M</strong></div><div><span>Toplam teklif değeri</span><strong>₺{offerValue.toFixed(2)}M</strong></div></div>
        <div>
          <div className="flex justify-between text-[13px] mb-1.5"><span className="text-primary font-semibold">Nakit bonservis</span><span className={`num font-bold ${fee > tb ? 'text-danger' : 'text-amber'}`}>₺{fee.toFixed(2)}M</span></div>
          <input aria-label="Nakit bonservis teklifi" type="range" min={0} max={Math.max(1, price * 1.6, tb)} step={0.1} value={fee} onChange={(e) => { setFee(+e.target.value); setSellerTone(null); voice.clear(); }} className="w-full accent-amber h-6" />
          <div className="text-secondary text-[12px] leading-relaxed">{fee > tb ? 'Bütçe aşılıyor' : offerValue >= sellerAsk ? 'Toplam teklif satıcı beklentisine ulaşıyor' : 'Satıcıdan karşı teklif gelebilir'} · Transfer bütçesi ₺{tb.toFixed(3)}M</div>
          <div className={`text-[12px] mt-1 font-semibold ${tb - fee >= 0 ? 'text-ok' : 'text-danger'}`}>Teklif sonrası bütçe: ₺{balanceM(tb - fee).toFixed(3)}M</div>
        </div>
        <div className="space-y-3 rounded-xl border border-line bg-surface p-3">
          <div className="m26-overline">Oyuncu + nakit takası</div>
          <select aria-label="Takas oyuncusu" value={swapId} onChange={(e) => { setSwapId(e.target.value); setSellerTone(null); voice.clear(); }} className="w-full min-h-touch bg-base border border-line rounded-lg px-2.5 text-[12.5px] text-primary">
            <option value="">Oyuncu ekleme — yalnız nakit</option>
            {swapOptions.map((x) => <option key={x.id} value={x.id}>{x.name} · {positionLabel(x.group)} · takas değeri ₺{(playerValue(x, g.myLeague) * 0.85).toFixed(1)}M</option>)}
          </select>
          {swapPlayer && <p className="text-secondary text-[12px] leading-relaxed">{swapPlayer.name}, {seller.short} kadrosuna geçer; ₺{swapVal.toFixed(1)}M takas değeri sayılır.</p>}
          <div><div className="m26-overline mb-2">Sonraki satış payı</div><div className="grid grid-cols-5 gap-1.5">{([0, 10, 15, 20, 25] as const).map((pct) => <button type="button" key={pct} aria-pressed={sellOnPct === pct} onClick={() => { setSellOnPct(pct); setSellerTone(null); voice.clear(); }} className={`min-h-touch rounded-lg border text-[12px] font-bold ${sellOnPct === pct ? 'bg-amber text-on-accent border-amber' : 'bg-base text-secondary border-line'}`}>{pct}%</button>)}</div>
            <p className="text-secondary text-[12px] mt-1.5 leading-relaxed">{sellOnPct ? `İlerideki satış bedelinin %${sellOnPct}’i satıcıya gider; bugün yaklaşık ₺${sellOnValue.toFixed(2)}M pazarlık kredisi sayılır.` : 'Satış payı yok. Bu madde yalnızca kulüplü oyuncu transferinde sunulur.'}</p>
          </div>
        </div>
        <div><h3 className="text-primary text-[14px] font-bold mb-2">Masada ne söyleyeceksin?</h3>{replyChoices('seller')}<p className="text-muted text-[11px] mt-2">Aynı üslubun iki ifadesi pazarlığı aynı etkiler. İndirimler görüşme boyunca oyuncu değerinin toplam %3’üyle sınırlı; en fazla bir ek sabır kaybı olabilir.</p></div>
      </> : <div className="rounded-xl bg-ok/10 border border-ok/40 p-3 text-ok text-[13px] font-semibold">Serbest oyuncu: kulüp bonservisi veya takas yok. Doğrudan sözleşme görüşmesine geç.</div>}
      <div className="flex items-center justify-between rounded-lg bg-surface px-3 py-2 text-[12px] text-secondary"><span>Basına sızma riski</span><b className={leakRisk >= 30 ? 'text-warn' : 'text-ok'}>%{leakRisk}</b></div>
      <Btn variant="amber" testId="transfer-send-seller" className="w-full" disabled={fee > tb || !inWindow || (!!seller && !sellerTone)} onClick={sendOffer}>{seller ? 'Teklifi Masaya Koy' : 'Oyuncuyla Görüşmeye Başla'}</Btn>
    </div>}

    {stage === 'seller' && <div className="space-y-4">
      {seller && <div className="flex items-center gap-3 rounded-xl bg-surface p-3"><Crest club={seller} size={36} /><div className="flex-1"><div className="text-primary font-bold">{seller.name} temsilcisi</div><div className="text-secondary text-[12px]">Pazarlık turu {round} · sabır {patience}/3</div></div><div className="flex gap-1" aria-label={`Satıcı sabrı ${patience} / 3`}>{[0, 1, 2].map((index) => <span key={index} className={`w-2.5 h-2.5 rounded-full ${index < patience ? 'bg-ok' : 'bg-line'}`} />)}</div></div>}
      <div className="transfer-facts"><div><span>Nakit teklif</span><strong>₺{fee.toFixed(2)}M</strong></div><div><span>Masadaki toplam değer</span><strong>₺{offerValue.toFixed(2)}M</strong></div></div>
      {swapPlayer && <p className="text-secondary text-[12px]">Takas: {swapPlayer.name} · ₺{swapVal.toFixed(1)}M. {sellOnPct > 0 ? `Satış payı: %${sellOnPct}.` : ''}</p>}
      {!swapPlayer && sellOnPct > 0 && <p className="text-secondary text-[12px]">Sonraki satış payı: %{sellOnPct}.</p>}
      {leakNotice}
      {sellerWalked ? <div className="space-y-3"><p className="text-secondary text-[13px] leading-relaxed">Kulüp bu şartlarda masadan kalktı. Yeni bir görüşme açabilir veya vazgeçebilirsin.</p><div className="grid grid-cols-2 gap-2"><Btn variant="secondary" onClick={onCancel}>Vazgeç</Btn><Btn variant="amber" onClick={newMeeting}>Yeni Görüşme</Btn></div></div>
        : sellerAgreed ? <div className="space-y-3"><div className="rounded-lg bg-ok/10 border border-ok/40 p-3 text-ok text-[13px]">Kulüp şartları kabul etti. Transfer henüz tamamlanmadı; sırada oyuncunun sözleşmesi var.</div><Btn variant="amber" testId="transfer-meet-player" className="w-full" onClick={() => goPlayer(fee)}>Oyuncuyla Görüş</Btn><Btn variant="secondary" className="w-full" onClick={goOffer}>Kulüp Şartlarını Düzenle</Btn></div>
        : <div className="space-y-3"><div className="rounded-lg bg-warn/10 border border-warn/40 p-3"><div className="text-warn font-bold text-[13px]">Satıcının karşı teklifi: ₺{sellerAsk.toFixed(2)}M toplam değer</div><p className="text-secondary text-[12px] mt-1">Takas ve satış payı düşüldüğünde nakit ₺{counterFee.toFixed(2)}M. Sabır: {patience}/3.</p>{counterFee > tb && <p role="alert" className="text-danger text-[12px] mt-1">Karşı teklif transfer bütçesini aşıyor.</p>}</div><Btn variant="amber" testId="transfer-accept-counter" className="w-full" disabled={counterFee > tb || !inWindow} onClick={() => goPlayer(counterFee)}>Karşı Teklifi Kabul Et · Oyuncuyla Görüş</Btn><Btn variant="secondary" className="w-full" onClick={goOffer}>Şartları Yeniden Düzenle</Btn></div>}
    </div>}

    {stage === 'player' && <div className="space-y-4">
      {leakNotice}
      <div className="rounded-xl border border-line bg-surface p-3 text-[12px] text-secondary">{seller ? `${seller.name} ile nakit ₺${(agreedFee ?? 0).toFixed(2)}M üzerinde anlaşıldı.` : 'Serbest oyuncu ile sözleşme görüşmesi · bonservis ₺0M.'} İmza henüz atılmadı.</div>
      <div className="rounded-xl border border-line bg-surface p-3 space-y-2" data-testid="transfer-wage-panel">
        <div className="flex justify-between gap-2 text-[13px]"><span className="text-primary font-semibold">Aylık maaş teklifi</span><span className="num text-amber font-bold">{validReferenceWage ? `₺${wage} bin/ay` : '—'}</span></div>
        <input aria-label="Aylık maaş teklifi" aria-describedby="transfer-wage-explanation" aria-valuetext={`${wage} bin Türk lirası aylık`} type="range" min={wageRange.min} max={wageRange.max} step={1} value={wage} disabled={!validReferenceWage} onChange={(e) => { setWage(+e.target.value); clearPlayerResponse(); }} className="w-full accent-amber h-6" />
        <div id="transfer-wage-explanation" className="text-secondary text-[12px] leading-relaxed">
          <div>{seller ? 'Mevcut maaş' : p.clubId === 'FA' ? 'Son maaş' : 'Ücret referansı'}: {validReferenceWage ? `₺${referenceWage} bin/ay` : 'kayıt yok'}.</div>
          <div>Güncel beklenti: <b className="text-primary">{validReferenceWage ? `₺${demandWage} bin/ay` : 'bilinmiyor'}</b> · Kullanılabilir maaş alanı: <b className="text-primary">₺{availableWage} bin/ay</b>{swapPlayer ? ' (takas maaşı dahil)' : ''}.</div>
        </div>
        <button type="button" data-testid="transfer-match-wage" disabled={!validReferenceWage || wage === demandWage} onClick={() => { setWage(demandWage); clearPlayerResponse(); }} className="min-h-[40px] px-3 rounded-lg border border-amber/40 text-amber text-[11px] font-bold disabled:opacity-50">Teklifi beklentiye eşitle</button>
        {validReferenceWage && demandWage > availableWage && <p className="text-warn text-[11px] leading-relaxed">Güncel beklenti maaş alanını ₺{demandWage - availableWage} bin/ay aşıyor. Rolü veya süreyi değiştirmeyi{seller ? ', takasla' : ''} ya da finans bölümünden alan açmayı deneyebilirsin.</p>}
        {wageHeadroom < 0 && <p className="text-warn text-[11px]">Mevcut bordro tavanın üzerinde; işlem toplam maaşı artıramaz.</p>}
        {!validReferenceWage && <p role="alert" className="text-danger text-[11px]">Oyuncunun ücret kaydı geçersiz veya eksik; sözleşme teklifi sunulamaz.</p>}
      </div>
      <div><div className="m26-overline mb-2">Sözleşme süresi</div><div className="grid grid-cols-4 gap-1.5">{([2, 3, 4, 5] as const).map((year) => <button type="button" key={year} aria-pressed={years === year} onClick={() => chooseTerms(status, year)} className={`min-h-touch rounded-lg text-[12px] font-bold border ${years === year ? 'bg-amber text-on-accent border-amber' : 'bg-base text-secondary border-line'}`}>{year} yıl</button>)}</div></div>
      <div><div className="m26-overline mb-2">Oyuncu rolü</div><div className="grid grid-cols-3 gap-1.5">{([['rotasyon', 'Rotasyon'], ['ilk11', 'İlk 11'], ['yildiz', 'Yıldız']] as const).map(([value, label]) => <button type="button" key={value} aria-pressed={status === value} onClick={() => chooseTerms(value, years)} className={`min-h-touch rounded-lg text-[12px] font-bold border ${status === value ? 'bg-amber text-on-accent border-amber' : 'bg-base text-secondary border-line'}`}>{label}</button>)}</div><p className="text-secondary text-[12px] mt-1.5 leading-relaxed">Yıldız rolü 10 maçlık süre sözüyle kaydedilir. Rol veya süre değişince teklif güncel beklentiye ayarlanır; son tutarı sen seçersin.</p></div>
      {wageBreach && <p role="alert" className="text-danger text-[12px]">Maaş bütçesi aşılıyor — Kulüp → Finans bölümünden tavanı yükselt.</p>}
      {playerResponse && <div role="status" className={`rounded-xl p-3 text-[12.5px] border ${playerResponse.accepted ? 'bg-ok/10 border-ok/40 text-ok' : 'bg-warn/10 border-warn/40 text-warn'}`}>{playerResponse.accepted ? `Oyuncu ₺${wage} bin/ay teklifini kabul etti. İmzadan önce sözleşmeyi inceleyebilirsin.` : `Oyuncu şu anda en az ₺${playerResponse.demand} bin/ay bekliyor; teklifini veya rolü gözden geçir.`}</div>}
      {playerResponse?.accepted ? <Btn variant="amber" testId="transfer-review" className="w-full" onClick={() => { voice.play(signingReadyLine); setStage('review'); }}>Sözleşmeyi Gözden Geçir</Btn> : <>
        <div><h3 className="text-primary text-[14px] font-bold mb-2">Oyuncuya ne söyleyeceksin?</h3>{replyChoices('player')}<p className="text-muted text-[11px] mt-2">Aynı üslubun iki ifadesi pazarlığı aynı etkiler. Her üslup bir kez etkili olabilir; toplam ücret indirimi beklentinin en fazla %3’üdür.</p></div>
        <Btn variant="amber" testId="transfer-send-player" className="w-full" disabled={!validReferenceWage || !playerTone || wageBreach} onClick={sendPlayerOffer}>Sözleşme Teklifini Sun</Btn>
      </>}
      {seller && <Btn variant="secondary" className="w-full" onClick={goOffer}>Kulüp Şartlarına Dön</Btn>}
    </div>}

    {stage === 'review' && agreedFee !== null && <div className="space-y-4">
      <div className="rounded-xl border border-line bg-surface p-3 space-y-3"><h3 className="font-display text-primary text-[17px] font-bold">İmza öncesi son kontrol</h3><p className="text-secondary text-[12px]">{p.name} · {seller?.name ?? 'Serbest statü'} → {g.myClub.name}</p>{termsFacts(agreedFee)}
        {swapPlayer && <p className="text-secondary text-[12px]">Takas: {swapPlayer.name} → {seller?.name}.</p>}{sellOnPct > 0 && <p className="text-secondary text-[12px]">Sonraki satıştan %{sellOnPct} satıcı kulübe.</p>}
        <p className="text-secondary text-[12px]">İmzadan sonra transfer bütçesi: ₺{balanceM(tb - agreedFee).toFixed(3)}M · Yabancı kadrosu (takas sonrası): {foreignCount}/{quota}.</p>
        <p className="text-muted text-[11px]">İmzaya basmadan oyuncu kadroya eklenmez ve transfer bütçesi düşmez.</p>
      </div>
      {quotaBreach && <p role="alert" className="text-danger text-[12px]">Yabancı kotası dolu ({foreignCount}/{quota}). Bir yabancıyla yolları ayır veya yabancı oyuncu takas et.</p>}
      {squadFull && <p role="alert" className="text-danger text-[12px]">Kadro üst sınırı 30. Önce satış yap veya takasla yer aç.</p>}
      {wageBreach && <p role="alert" className="text-danger text-[12px]">Maaş bütçesi aşılıyor.</p>}
      <CinematicActionGuard><Btn variant="amber" testId="transfer-sign" className="w-full" disabled={quotaBreach || squadFull || wageBreach || agreedFee > tb || !inWindow} onClick={signDeal}>Sözleşmeyi İmzala</Btn></CinematicActionGuard>
      <Btn variant="secondary" className="w-full" onClick={() => { clearPlayerResponse(); setStage('player'); }}>Oyuncu Şartlarını Düzenle</Btn>
      {seller && <Btn variant="secondary" className="w-full" onClick={goOffer}>Kulüp Şartlarını Düzenle</Btn>}
    </div>}

    {stage === 'signed' && !showReveal && <div className="space-y-4" data-testid="transfer-signing">
      <div className="rounded-2xl border border-ok/40 bg-ok/10 p-4 space-y-3">
        <div className="text-ok font-display text-[18px] font-bold">{p.name} · sözleşme imzalandı</div>
        <p className="text-secondary text-[12px]">İmza atıldı, oyuncu kadroya katıldı. Tanıtıma ne zaman geçeceğine sen karar verirsin.</p>
        {termsFacts(signedFee)}
        <div className="transfer-facts"><div><span>Kalan transfer bütçesi</span><strong>₺{signedBudget.toFixed(3)}M</strong></div><div><span>Kalan maaş alanı</span><strong>₺{signedWageRoom} bin/ay</strong></div></div>
        {signedSwap && <p className="text-secondary text-[12px]">Takas: {signedSwap.name} → {seller?.short ?? 'satıcı kulüp'}.</p>}
      </div>
      <CinematicActionGuard><Btn variant="amber" testId="transfer-open-reveal" className="w-full" onClick={openReveal}>Tanıtıma Geç →</Btn></CinematicActionGuard>
    </div>}
    {stage === 'signed' && showReveal && <div className="space-y-4" data-testid="transfer-complete" data-reveal-tier={reveal}>
      <TransferRevealMoments player={p} club={g.myClub} message={playerFanMessage(voiceKey)} muted={voice.muted}
        onPlayMessage={() => voice.play(playerFanMessage(voiceKey))} />
      <div className="rounded-2xl border border-ok/40 bg-ok/10 p-4 space-y-3">
        <div className="flex items-center gap-3"><PlayerPortrait player={{ ...p, clubId: g.myClub.id }} size={52} /><div><div className="text-ok font-display text-[18px] font-bold">{p.name} · imza atıldı</div><div className="text-secondary text-[12px]">{seller?.name ?? 'Serbest statü'} → {g.myClub.name}</div></div></div>
        {termsFacts(signedFee)}
        <div className="transfer-facts"><div><span>Kalan transfer bütçesi</span><strong>₺{signedBudget.toFixed(3)}M</strong></div><div><span>Kalan maaş alanı</span><strong>₺{signedWageRoom} bin/ay</strong></div></div>
        <div className="rounded-lg bg-base/70 p-2"><div className="m26-overline">Geri alım</div><div className="text-primary font-bold">Yok</div></div>
        {signedSwap && <p className="text-secondary text-[12px]">Takas: {signedSwap.name} → {seller?.short ?? 'satıcı kulüp'}.</p>}
        {sellOnPct > 0 && <p className="text-secondary text-[12px]">Sonraki satışta %{sellOnPct} pay {seller?.short ?? 'satıcı kulüp'} lehine kaydedildi.</p>}
        <p className="text-secondary text-[12px]">Görüşme öncesinde {positionLabel(p.group)} bölgesinde {samePosition.length} oyuncu vardı{bestPositionGen === null ? '.' : `; en yüksek güç ${bestPositionGen} GEN idi.`}</p>
        <p className="text-muted text-[11px]">Transfer, maaş ve sözleşme süresi kariyer kaydına işlendi.</p>
      </div>
      <Btn variant="secondary" testId="transfer-announcement" className="w-full" onClick={() => voice.play(transferAnnouncement(reveal, voiceKey))}>🎙 Tanıtım Anonsunu Dinle</Btn>
      <Btn variant="amber" className="w-full min-h-touch" onClick={() => { onDone(true, `${p.name} kadroya katıldı.`); onHome?.(); }}>Ana Merkeze Dön</Btn>
      <Btn variant="secondary" className="w-full" onClick={() => onDone(true, `${p.name} kadroya katıldı.`)}>Piyasada Kal</Btn>
    </div>}
  </CinematicLayout>;
};
