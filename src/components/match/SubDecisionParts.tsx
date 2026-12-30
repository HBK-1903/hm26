// HM26 — Oyuncu Değişikliği Karar Masası: sunum parçaları.
// Durum tutmaz ve hesap yapmaz; gösterilen her değer subDecision.ts'in mevcut oyun verisinden kurduğu modelden gelir.
import React from 'react';
import { ICONS } from '../icons';
import type { BenchCardModel, PitchCardModel, SubFit, SubSummaryModel, SuggestionMark } from './subDecision';

type ChipTone = 'accent' | 'ok' | 'info' | 'warn' | 'danger' | 'muted';

export const DeskIcon: React.FC<{ id: string }> = ({ id }) => {
  const Glyph = ICONS[id];
  return <span className="sub-desk__icon" aria-hidden="true">{Glyph ? <Glyph /> : null}</span>;
};

const Chip: React.FC<{ tone: ChipTone; icon?: string; strong?: boolean; quiet?: boolean; wrap?: boolean; title?: string; children: React.ReactNode }> = ({ tone, icon, strong, quiet, wrap, title, children }) => (
  <span className={`sub-chip${tone === 'muted' ? '' : ` sub-chip--${tone}`}${strong ? ' sub-chip--strong' : ''}${quiet ? ' sub-chip--quiet' : ''}${wrap ? ' sub-chip--wrap' : ''}`} title={title}>
    {icon && <DeskIcon id={icon} />}{children}
  </span>
);

const FIT_TONE: Record<SubFit, ChipTone> = { 'Doğal': 'ok', 'Yakın': 'info', 'Uyumsuz': 'warn' };
const FIT_ICON: Record<SubFit, string> = { 'Doğal': 'check', 'Yakın': 'info', 'Uyumsuz': 'alert' };

/** Mevki uyumu: ton + ikon + kelime; açıklama `title` ve kartın erişilebilir adındadır. */
export const FitChip: React.FC<{ fit: SubFit; explanation?: string | null; role?: string | null }> = ({ fit, explanation, role }) => (
  <Chip tone={FIT_TONE[fit]} icon={FIT_ICON[fit]} title={explanation ?? undefined}>{fit}{role && <span className="sub-chip__more"> · {role} görevi</span>}</Chip>
);

/** `ÖNERİLEN` işareti: yıldız ikonu + metin. Öneri başka bir çıkış içinse bunu açıkça söyler. */
export const SuggestionChip: React.FC<{ mark: SuggestionMark }> = ({ mark }) => {
  if (mark.kind === 'none') return null;
  if (mark.kind === 'stale') return <Chip tone="muted" icon="star" quiet wrap>Öneri {mark.forName} içindi</Chip>;
  return <Chip tone={mark.secondary ? 'muted' : 'accent'} icon={mark.secondary ? 'star' : 'starF'} quiet={mark.secondary}>ÖNERİLEN</Chip>;
};

const FitnessBar: React.FC<{ value: number; band: 'low' | 'mid' | 'ok' }> = ({ value, band }) => (
  <span className="sub-card__bar" aria-hidden="true"><i className={band === 'ok' ? '' : `is-${band}`} style={{ width: `${value}%` }} /></span>
);

const cardClass = (side: 'out' | 'in', mark: SuggestionMark) =>
  `sub-card sub-card--${side}${mark.kind === 'suggested' ? ` is-suggested${mark.linked ? ' is-linked' : ''}${mark.secondary ? ' is-secondary' : ''}` : ''}`;

export const SubPitchCard: React.FC<{ card: PitchCardModel; selected: boolean; mark: SuggestionMark; label: string; onSelect: () => void }> = ({ card, selected, mark, label, onSelect }) => (
  <button type="button" data-sub-out-id={card.id} data-suggested={mark.kind === 'suggested' ? 'true' : undefined} aria-pressed={selected} disabled={card.queued}
    aria-label={label} onClick={onSelect} className={cardClass('out', mark)}>
    <span className="sub-card__name"><span className="sub-card__no">#{card.shirt}</span> {card.name}</span>
    <span className="sub-card__role">{card.roleLabel}{card.naturalDiffers ? ` · doğal mevki ${card.naturalLabel}` : ''}</span>
    <span className="sub-card__stats">
      <span className="sub-card__stat"><span><abbr title="Genel puan">GEN</abbr></span><b>{card.gen}</b></span>
      <span className="sub-card__stat"><span>Maç notu</span><b>{card.rating}</b></span>
      <span className="sub-card__stat"><span>Kondisyon</span><b>%{card.fitness}</b></span>
    </span>
    {(mark.kind !== 'none' || card.injured || card.yellow || card.red || card.queued) && <span className="sub-card__chips">
      <SuggestionChip mark={mark} />
      {card.injured && <Chip tone="danger" icon="medical" strong>Sakat</Chip>}
      {card.red && <Chip tone="danger" icon="cardR">Kırmızı kart</Chip>}
      {card.yellow && <Chip tone="warn" icon="cardY">Sarı kart</Chip>}
      {card.queued && <Chip tone="info" icon="timer">Sırada</Chip>}
    </span>}
    <FitnessBar value={card.fitness} band={card.band} />
    {selected && <span className="sub-card__check" aria-hidden="true"><DeskIcon id="check" /></span>}
  </button>
);

export const SubBenchCard: React.FC<{ card: BenchCardModel; selected: boolean; mark: SuggestionMark; label: string; onSelect: () => void }> = ({ card, selected, mark, label, onSelect }) => (
  <button type="button" data-sub-in-id={card.id} data-suggested={mark.kind === 'suggested' ? 'true' : undefined} data-fit={card.fit ?? undefined} aria-pressed={selected} disabled={card.queued}
    aria-label={label} onClick={onSelect} className={cardClass('in', mark)}>
    <span className="sub-card__name">{card.shirt !== null && <><span className="sub-card__no">#{card.shirt}</span> </>}{card.name}</span>
    <span className="sub-card__role">{card.naturalLabel}</span>
    {card.fit && <span className="sub-card__chips"><FitChip fit={card.fit} explanation={card.fitExplanation} /></span>}
    <span className="sub-card__stats">
      <span className="sub-card__stat"><span><abbr title="Genel puan">GEN</abbr></span><b>{card.gen}</b></span>
      <span className="sub-card__stat"><span>Giriş kondisyonu</span><b>%{card.entryFitness}</b></span>
    </span>
    {(mark.kind !== 'none' || card.needleApproved || card.queued) && <span className="sub-card__chips">
      <SuggestionChip mark={mark} />
      {card.needleApproved && <Chip tone="danger" icon="alert" strong>İğne onaylı · sakatlık riski</Chip>}
      {card.queued && <Chip tone="info" icon="timer">Sırada</Chip>}
    </span>}
    <FitnessBar value={card.entryFitness} band={card.band} />
    {selected && <span className="sub-card__check" aria-hidden="true"><DeskIcon id="check" /></span>}
  </button>
);

/** Seçim yapıldıkça kaybolmayan karşılaştırma. Maç notu (canlı) ile GEN (genel puan) ayrı etiketlenir;
 * tahmini takım profili yalnız motorun gerçek öneri çiftinde ve "tahmin" notuyla görünür. */
export const SubSummary: React.FC<{ summary: SubSummaryModel }> = ({ summary }) => {
  const { out, incoming, estimate } = summary;
  const form = incoming ? [incoming.form !== null ? `Form ${incoming.form}` : '', incoming.sharpness !== null ? `Maç ritmi ${incoming.sharpness}` : ''].filter(Boolean).join(' · ') : '';
  return (
    <section className="sub-summary" aria-label="Değişiklik özeti" data-testid="sub-summary" data-state={summary.state}
      data-suggested-pair={summary.suggestedPair ? 'true' : 'false'} data-out-player-id={out?.id} data-in-player-id={incoming?.id}>
      {summary.state === 'empty' ? <p className="sub-summary__hint">Önce sahadan çıkacak oyuncuyu seç.</p> : <>
        <div className="sub-summary__row sub-summary__row--out" data-summary-side="out">
          <span className="sub-summary__tag"><DeskIcon id="down" />ÇIKAN</span>
          {out ? <div className="sub-summary__body">
            <div className="sub-summary__lead">
              <strong className="sub-summary__name" data-summary="out-name">#{out.shirt} {out.name}</strong>
              <span className="sub-summary__pos">Görev: {out.roleLabel}</span>
              {out.injured && <Chip tone="danger" icon="medical" strong>Sakat</Chip>}
              {out.red && <Chip tone="danger" icon="cardR">Kırmızı kart</Chip>}
              {out.yellow && <Chip tone="warn" icon="cardY">Sarı kart</Chip>}
            </div>
            <div className="sub-summary__metrics">
              <span><b data-summary="out-rating">{out.rating}</b> maç notu</span>
              <span><b data-summary="out-fitness">%{out.fitness}</b> kondisyon</span>
              {summary.outFacts.length > 0 && <span className="sub-summary__extra" data-summary="out-facts">Bu maç: {summary.outFacts.join(' · ')}</span>}
            </div>
          </div> : <span className="sub-summary__placeholder">Önce sahadan çıkacak oyuncuyu seç.</span>}
        </div>
        <div className="sub-summary__row sub-summary__row--in" data-summary-side="in">
          <span className="sub-summary__tag"><DeskIcon id="up" />GİREN</span>
          {incoming ? <div className="sub-summary__body">
            <div className="sub-summary__lead">
              <strong className="sub-summary__name" data-summary="in-name">{incoming.shirt !== null ? `#${incoming.shirt} ` : ''}{incoming.name}</strong>
              <span className="sub-summary__pos">Doğal mevki: {incoming.naturalLabel}</span>
              {incoming.fit && <FitChip fit={incoming.fit} explanation={incoming.fitExplanation} role={incoming.roleLabel} />}
              {incoming.needleApproved && <Chip tone="danger" icon="alert" strong>İğne onaylı</Chip>}
            </div>
            <div className="sub-summary__metrics">
              <span><abbr title="Genel puan">GEN</abbr> <b data-summary="in-gen">{incoming.gen}</b></span>
              <span><b data-summary="in-fitness">%{incoming.entryFitness}</b> giriş<span className="sub-summary__unit"> kondisyonu</span></span>
              {form && <span className="sub-summary__extra" data-summary="in-form">{form}</span>}
            </div>
          </div> : <span className="sub-summary__placeholder">Şimdi yedekten girecek oyuncuyu seç.</span>}
        </div>
        {estimate && <p className="sub-summary__estimate" data-summary="estimate">
          <DeskIcon id="starF" /><b>Akıllı öneri çifti</b> · tahmini takım profili: hücum <b>{estimate.attack}</b>, savunma <b>{estimate.defence}</b> <span>(tahmindir, garanti değildir)</span>
        </p>}
      </>}
    </section>
  );
};
