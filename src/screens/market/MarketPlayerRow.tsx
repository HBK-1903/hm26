// HM26 — Piyasa ekranının parçası (Market.tsx'ten taşındı; davranış değişmedi).
import React from 'react';
import { Btn } from '../../components/ui/kit';
import { GameIcon, ICONS } from '../../components/icons';
import { PlayerPortrait } from '../../components/assets/Portrait';
import { Crest } from '../../components/assets/Crest';
import { clubByIdSafe } from '../../data/clubs';
import { isFreeClub } from '../../data/market';
import { inWindow } from '../../data/calendar';
import { Player } from '../../types';
import { positionLabel } from '../../data/positionLabels';

// Stable rows retain keyboard focus when the shortlist changes; memoization also
// avoids repainting dozens of portraits for unrelated filter changes.
export const MarketPlayerRow = React.memo(function MarketPlayerRow({ player, reason, price, inShort, alreadyOwn, onLoanNow, inWindow, onShort, onOffer, onLoan, onCompare }: {
  player: Player; reason: string; price: number; inShort: boolean; alreadyOwn: boolean; onLoanNow: boolean; inWindow: boolean;
  onShort: (player: Player) => void; onOffer: (player: Player) => void; onLoan: (player: Player) => void; onCompare: (player: Player) => void;
}) {
  const isFree = isFreeClub(player.clubId);
  const seller = isFree ? null : clubByIdSafe(player.clubId) ?? null;
  const IStar = inShort ? ICONS.starF : ICONS.star;
  return (
    <article className="bg-surface border border-line rounded-xl p-3" data-testid="market-player" data-player-id={player.id} data-position={player.group}
      data-age={player.age} data-gen={player.ratings.gen} data-foreign={player.foreign ? 'true' : 'false'} data-market-value={price}>
      <div className="flex items-start gap-2.5">
        <span className="w-[36px] h-[39px] rounded-lg overflow-hidden border border-line/60 bg-elevated shrink-0"><PlayerPortrait player={player} size={36} /></span>
        <div className="flex-1 min-w-0">
          <div className="text-primary text-[13px] font-bold truncate flex items-center gap-1">{player.name}{player.important && <span className="text-amber text-[10px]" title="Önemli oyuncu">★</span>}</div>
          <div className="text-muted text-[9.5px] mt-0.5 truncate flex items-center gap-1">
            {seller && <Crest club={seller} size={11} />}
            <span className="truncate">{player.clubId === 'FA' ? '🔓 Bosman' : seller ? seller.name : 'Serbest'} · {positionLabel(player.group)} · {player.age} yaş</span>
          </div>
          <div className="text-muted text-[9.5px] mt-0.5">{player.foreign ? 'Yabancı oyuncu' : 'Yerli oyuncu'}{onLoanNow ? ' · 🔁 kiralık' : ''}</div>
          <div className="text-secondary text-[10px] mt-1" data-testid="market-reference-wage">{player.clubId === 'free' ? 'Ücret referansı' : isFree ? 'Son maaş' : 'Mevcut maaş'}: {Number.isFinite(player.wage) ? `₺${player.wage} bin/ay` : 'kayıt yok'}</div>
          <div className="text-amber/90 text-[10px] mt-1 leading-snug">⚑ {reason}</div>
        </div>
        <div className="shrink-0 flex flex-col items-center">
          <span className="w-[38px] min-h-[38px] rounded-lg bg-amber/10 border border-amber/25 flex flex-col items-center justify-center">
            <span className="num text-[15px] font-extrabold text-amber leading-none">{player.ratings.gen}</span>
            <span className="text-[7px] text-muted mt-0.5">GEN</span>
          </span>
          <span className="text-secondary text-[10px] font-bold mt-1 num" aria-label={`Potansiyel ${Number.isFinite(player.potential) ? player.potential : 'bilinmiyor'}`}>
            POT {Number.isFinite(player.potential) ? player.potential : '—'}
          </span>
        </div>
      </div>
      <div className="flex items-center gap-2 border-t border-line/60 mt-2.5 pt-2">
        <span className="flex-1 min-w-0">
          <span className="block text-muted text-[8.5px] uppercase">Piyasa değeri</span>
          <span className="num text-primary font-extrabold text-[14px]">{isFree ? 'Bedelsiz' : `₺${price.toFixed(2).replace('.', ',')}M`}</span>
        </span>
        <button onClick={() => onShort(player)} aria-pressed={inShort} aria-label={inShort ? 'Kısa listeden çıkar' : 'Kısa listeye ekle'}
          className={`min-w-[44px] min-h-[44px] rounded-lg border flex items-center justify-center ${inShort ? 'text-amber bg-amber/10 border-amber/50' : 'text-muted border-line'}`}>
          <span className="w-[18px] h-[18px] inline-block">{IStar ? <IStar /> : null}</span>
        </button>
        <Btn variant="amber" className="!min-h-[44px] !text-[11.5px] !px-3.5" onClick={() => onOffer(player)}
          disabled={alreadyOwn || (!!seller && !inWindow) || onLoanNow}>
          {alreadyOwn ? 'Kadromuzda' : onLoanNow ? 'Kiralıkta' : seller && !inWindow ? 'Pencere Kapalı' : 'Teklif'}
        </Btn>
        {seller && !alreadyOwn && !onLoanNow && inWindow && (
          <Btn variant="secondary" testId="loan-open" className="!min-h-[44px] !text-[12px] !px-3" onClick={() => onLoan(player)}><span aria-hidden="true">🔁</span><span className="sr-only">{player.name} için kiralama koşullarını incele</span></Btn>
        )}
      </div>
      <button type="button" onClick={() => onCompare(player)} aria-label={`${player.name} karşılaştır`}
        className="mt-2 w-full min-h-[40px] flex items-center justify-center gap-1.5 rounded-lg border border-line bg-base/60 text-secondary text-[11px] font-bold"><GameIcon id="market" className="w-4 h-4" />Oyuncuyu karşılaştır</button>
    </article>
  );
});

// Turkish and ASCII spellings should find the same name (e.g. Işık / isik).
export const searchKey = (value: string) => value.trim().toLocaleLowerCase('tr').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ı/g, 'i');

