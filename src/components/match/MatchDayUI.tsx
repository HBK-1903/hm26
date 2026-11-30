import React from 'react';
import { useFocusTrap } from '../ui/kit';
import './matchDay.css';

/** Shared, in-app match-day chrome. Exiting is always an explicit action. */
export function MatchDayHeader({ title, onBack, backLabel = 'Merkez', backShortLabel, status }: {
  title: string;
  onBack?: () => void;
  backLabel?: string;
  backShortLabel?: string;
  status?: React.ReactNode;
}) {
  return <header className="matchday-header" aria-label="Maç günü">
    <div className="matchday-header__brand" aria-hidden="true">HM<span>26</span><i /></div>
    <div className="matchday-header__title"><span>MAÇ GÜNÜ <b> / </b> MATCHDAY</span><strong>{title}</strong></div>
    {status && <div className="matchday-header__status">{status}</div>}
    {onBack && <button type="button" className={`matchday-header__back${backShortLabel ? ' matchday-header__back--short' : ''}`} onClick={onBack} aria-label={backLabel === 'Merkez' ? 'Ana Merkez’e dön' : backLabel}><span aria-hidden="true">←</span><span className="matchday-header__back-full">{backLabel}</span>{backShortLabel && <span className="matchday-header__back-short" aria-hidden="true">{backShortLabel}</span>}</button>}
  </header>;
}

/** A right-hand match desk. Shares the app's stacked focus/escape handling, so
 * nested decisions and the existing tactics pickers retain proper focus. */
export function MatchDrawer({ open, onClose, title, children, fill = false }: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  fill?: boolean;
}) {
  const trap = useFocusTrap<HTMLDivElement>(open, { lockBody: true, onEscape: onClose });
  const titleId = React.useId();
  if (!open) return null;
  return <div className="match-drawer" role="dialog" aria-modal="true" aria-labelledby={titleId}>
    <div className="match-drawer__backdrop" onClick={onClose} aria-hidden="true" />
    <div className="match-drawer__panel" ref={trap} tabIndex={-1}>
      <div className="match-drawer__header">
        <div><span>HM26 <b>/</b> MAÇ MASASI</span><h2 id={titleId}>{title}</h2></div>
        <button type="button" onClick={onClose} aria-label="Kapat" className="match-drawer__close">×</button>
      </div>
      <div className={`match-drawer__content ${fill ? 'match-drawer__content--fill' : ''}`}>{children}</div>
    </div>
  </div>;
}
