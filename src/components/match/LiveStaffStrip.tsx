import React from 'react';
import type { Club } from '../../types';
import { clubStaff } from '../../data/staff';

/** Compact support-staff line for the live match. Presentation only: it reads nothing from the match state. */
export const LiveStaffStrip: React.FC<{ club: Pick<Club, 'id' | 'name'> }> = ({ club }) => {
  const staff = clubStaff(club);
  return <div className="live-match__staff" data-testid="live-staff-strip" aria-label={`${club.name} yardımcı kadro`}
    style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 10px', padding: '4px 10px', fontSize: '10.5px', lineHeight: 1.3, color: 'var(--text-secondary, #c9d8c4)' }}>
    <span style={{ fontWeight: 700, letterSpacing: '.04em' }}>YARDIMCI KADRO</span>
    {staff.map((s) => <span key={s.role}><span style={{ opacity: .75 }}>{s.roleLabel}:</span> {s.name}</span>)}
  </div>;
};
