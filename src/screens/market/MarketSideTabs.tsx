// HM26 — Piyasa ekranının parçası (Market.tsx'ten taşındı; davranış değişmedi).
import React, { useState } from 'react';
import { useGame } from '../../store/game';
import { Card, Badge, Btn, useToast } from '../../components/ui/kit';
import { ExpandableRecords } from '../../components/ui/ExpandableRecords';
import { GameIcon } from '../../components/icons';
import { PlayerPortrait } from '../../components/assets/Portrait';
import { Crest } from '../../components/assets/Crest';
import { clubByIdSafe } from '../../data/clubs';
import { playerValue } from '../../data/gen';
import { formatTransferMoney } from '../../data/transferNegotiation';
import { CinematicOverlay } from '../../components/cinematic/Cinematic';
import { SaleFlow } from '../../components/transfer/SaleFlow';
import { ContractRenewal } from '../../components/transfer/ContractRenewal';
import { type Club, type IncomingOffer, Player } from '../../types';
import { positionLabel } from '../../data/positionLabels';

// ── Gelen Teklifler sekmesi (§11.3): AI kulüpten kendi oyuncuna ──
export const IncomingOffers: React.FC = () => {
  const g = useGame();
  const [activeSale, setActiveSale] = useState<{ offer: IncomingOffer; player: Player; buyer: Club } | null>(null);
  const { show, ToastView } = useToast();
  const open = g.incomingOffers.filter((o) => o.state === 'open');
  const closed = g.incomingOffers.filter((o) => o.state !== 'open').slice(0, 10);

  return (
    <div className="space-y-2.5">
      {open.length === 0 && (
        <div className="text-center py-8">
          <div className="text-3xl mb-2">📬</div>
          <div className="text-primary font-bold">Açık teklif yok</div>
          <p className="text-secondary text-[12.5px] mt-1.5 leading-snug">AI kulüpler pencere içinde izledikleri oyunculara teklif gönderir. Satışa koyduğun oyuncular daha hızlı ilgi çeker.</p>
        </div>
      )}
      {open.map((o) => {
        const p = g.playerOf(o.playerId);
        if (!p) return null;
        const buyer = clubByIdSafe(o.fromClubId);
        if (!buyer) return null;
        const invalidBuyer = buyer.id === g.career.clubId;
        const value = playerValue(p, g.myLeague);
        const fair = o.fee >= value * 0.9;
        return (
          <Card key={o.id} accent={!invalidBuyer && fair ? 'var(--c-ok)' : 'var(--c-warn)'}>
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-lg overflow-hidden bg-elevated border border-line"><PlayerPortrait player={p} size={44} /></div>
              <div className="flex-1 min-w-0">
                <div className="text-primary font-bold text-[14px] truncate">{p.name}</div>
                <div className="text-secondary text-[11.5px] mt-0.5">{positionLabel(p.group)} · {p.ratings.gen} GEN · POT {Number.isFinite(p.potential) ? p.potential : '—'} · değer ₺{value}M</div>
                <div className="flex items-center gap-1.5 mt-1.5 text-[12px]">
                  <Crest club={buyer} size={14} /><span className="text-secondary">{buyer.name}</span>
                  <span className="num text-amber font-bold ml-auto">₺{o.fee.toFixed(1)}M</span>
                </div>
              </div>
            </div>
            <div className="flex items-center justify-between mt-2 text-[11px]">
              <span className="text-muted">Süre: {o.expiresDay - g.career.day > 0 ? `${o.expiresDay - g.career.day} gün kaldı` : 'bugün son gün'}</span>
              <Badge kind={!invalidBuyer && fair ? 'ok' : 'warn'}>{invalidBuyer ? '⚠ geçersiz teklif' : fair ? '✓ makul teklif' : '⚠ değerinin altında'}</Badge>
            </div>
            {invalidBuyer && <p className="text-secondary text-[12px] mt-2">Geçersiz eski teklif: alıcı kendi kulübün görünüyor. Satış yapılamaz; teklifi reddederek kapatabilirsin.</p>}
            <div className="grid grid-cols-[1fr_auto] gap-2 mt-3">
              <Btn variant="amber" testId={`sale-open-${o.id}`} disabled={invalidBuyer} className="!min-h-[44px] !text-[12px]" onClick={() => setActiveSale({ offer: o, player: p, buyer })}>Görüşmeyi Aç</Btn>
              <Btn variant="secondary" className="!min-h-[44px] !text-[12px] text-danger" onClick={() => {
                const result = g.respondOffer(o.id, false);
                show(result.ok ? 'Teklif reddedildi.' : result.reason ?? 'Teklif işlenemedi.', result.ok ? 'ok' : 'warn');
              }}>Reddet</Btn>
            </div>
          </Card>
        );
      })}
      {closed.length > 0 && (
        <>
          <div className="text-[11px] text-muted uppercase tracking-wide pt-2">Kapalı teklifler</div>
          {closed.map((o) => {
            const p = g.playerOf(o.playerId);
            return (
              <div key={o.id} className="bg-base/60 border border-line/40 rounded-lg px-3 py-2 flex items-center justify-between text-[12px]">
                <span className="text-secondary">{p?.name ?? 'Oyuncu'} ← {clubByIdSafe(o.fromClubId)?.short ?? 'Kulüp'}</span>
                <Badge kind={o.state === 'accepted' ? 'ok' : 'muted'}>{o.state === 'accepted' ? `Satıldı ₺${o.fee.toFixed(1)}M` : o.state === 'expired' ? 'Geçersiz / süresi doldu' : 'Reddedildi'}</Badge>
              </div>
            );
          })}
        </>
      )}
      <CinematicOverlay open={!!activeSale} onClose={() => setActiveSale(null)} title="Oyuncu Satışı Görüşmesi" reducedMotion={g.career.settings.reduceMotion}>
        {activeSale && <SaleFlow key={activeSale.offer.id} offer={activeSale.offer} player={activeSale.player} buyer={activeSale.buyer} onClose={() => setActiveSale(null)} />}
      </CinematicOverlay>
      {ToastView}
    </div>
  );
};

// ── Sözleşmeler (§11.4 gerçek yenileme) ──
export const Contracts: React.FC = () => {
  const g = useGame();
  const [confirm, setConfirm] = useState<Player | null>(null);
  const squad = [...g.mySquad].sort((a, b) => (a.contractYears ?? 3) - (b.contractYears ?? 3));

  return (
    <div className="space-y-2">
      <p className="text-[11.5px] text-muted leading-snug">Son 2 yılına giren kendi oyuncularınla sözleşme görüşmesi yapabilirsin. Başlangıç beklentisi mevcut maaşın %15 üzeridir; imza bonusu mevcut maaşın 6 ayıdır.</p>
      {squad.map((p) => {
        const known = typeof p.contractYears === 'number' && Number.isFinite(p.contractYears);
        const cy = known ? p.contractYears! : 3;
        const loaned = (g.loans ?? []).some((loan) => loan.playerId === p.id);
        const expiring = known && !loaned && cy <= 1;
        return (
          <Card key={p.id} className="!p-3" accent={expiring ? 'var(--c-danger)' : known && !loaned && cy <= 2 ? 'var(--c-warn)' : undefined}>
            <div className="flex items-center gap-3" data-testid="contract-player" data-player-id={p.id}>
              <div className="w-10 h-10 rounded-lg overflow-hidden bg-elevated border border-line"><PlayerPortrait player={p} size={40} /></div>
              <div className="flex-1 min-w-0">
                <div className="text-primary text-[13.5px] font-bold truncate">{p.name}</div>
                <div className="text-muted text-[11px] mt-0.5">{positionLabel(p.group)} · {p.ratings.gen} GEN · POT {Number.isFinite(p.potential) ? p.potential : '—'} · ₺{p.wage}B/ay · {p.age} yaş</div>
              </div>
              <div className="text-right shrink-0">
                <Badge kind={expiring ? 'danger' : known && !loaned && cy <= 2 ? 'warn' : 'muted'}>{!known ? 'Süre kayıtlı değil' : cy <= 0 ? 'Sözleşme bitti!' : `${cy} yıl`}</Badge>
                {!known && <div className="text-muted text-[10px] mt-1">Oyun 3 yıl varsayar</div>}
                {loaned ? <div className="text-muted text-[10px] mt-1">Kiralık · asıl kulübünde</div> : known && cy <= 2 && (
                  <Btn variant="secondary" className="!min-h-[36px] !px-3 !text-[11.5px] mt-1.5 w-full" onClick={() => setConfirm(p)}>Yenile</Btn>
                )}
              </div>
            </div>
          </Card>
        );
      })}
      <CinematicOverlay open={!!confirm} onClose={() => setConfirm(null)} title="Sözleşme Yenileme" reducedMotion={g.career.settings.reduceMotion}>
        {confirm && <ContractRenewal key={confirm.id} player={confirm} onClose={() => setConfirm(null)} />}
      </CinematicOverlay>
    </div>
  );
};

// ── Transfer Geçmişi (§11.5) ──
export const TransferHistory: React.FC = () => {
  const g = useGame();
  const log = g.transferLog;
  return (
    <div className="space-y-2">
      {log.length === 0 && <p className="text-center text-secondary text-sm py-8">Bu kariyerde henüz transfer yok — ilk transferin burada arşivlenecek.</p>}
      <ExpandableRecords items={log} preview={40} label="Transfer geçmişi" testId="transfer-history-list" className="space-y-2" rowKey={(t) => t.id} render={(t) => (
        <div data-testid="transfer-history-row" className={`flex items-center gap-2.5 rounded-lg border px-3 py-2.5 text-[12px] ${t.kind === 'in' ? 'border-ok/40 bg-ok/5' : t.kind === 'out' ? 'border-danger/40 bg-danger/5' : 'border-line/40 bg-base'}`}>
          <GameIcon id={t.kind === 'youth' ? 'sprout' : 'market'} className="w-5 h-5 text-secondary" />
          <div className="flex-1 min-w-0">
            <div className="text-primary font-bold truncate">{t.playerName} <span className="text-muted font-normal">· {positionLabel(t.group)} · {t.age} yaş</span></div>
            <div className="text-secondary text-[12px] mt-0.5">{t.fromClubId && clubByIdSafe(t.fromClubId) ? clubByIdSafe(t.fromClubId)!.short : 'Serbest'} → {clubByIdSafe(t.toClubId)?.short ?? t.toClubId} · S{t.seasonNo} Gün {t.day}</div>
            {(t.exchangePlayerName || t.sellOnPct || (t.sellOnPaid ?? 0) > 0) && <div className="text-muted text-[11px] mt-0.5">{t.exchangePlayerName ? `Takas: ${t.exchangePlayerName} · ` : ''}{t.sellOnPct ? `gelecek satış %${t.sellOnPct} · ` : ''}{(t.sellOnPaid ?? 0) > 0 ? `önceki kulüplere ${formatTransferMoney(t.sellOnPaid!)} pay` : ''}</div>}
          </div>
          <span className={`num font-bold ${t.kind === 'out' ? 'text-ok' : 'text-amber'}`}>{t.fee > 0 ? `₺${t.fee.toFixed(1)}M` : '—'}</span>
        </div>
      )} />
    </div>
  );
};

