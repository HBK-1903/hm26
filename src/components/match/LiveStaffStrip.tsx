import React from 'react';
import type { Club } from '../../types';
import { clubStaff } from '../../data/staff';

/** Compact support-staff line for the live match. Presentation only: it reads nothing from the match state.
 *  Hidden on very short landscape screens (matchDay.css) so the event band keeps its room. */
export const LiveStaffStrip: React.FC<{ club: Pick<Club, 'id' | 'name'> }> = ({ club }) => {
  const staff = clubStaff(club);
  return <div className="live-match__staff" data-testid="live-staff-strip" aria-label={`${club.name} yardımcı kadro`}>
    <span className="live-match__staff-title">YARDIMCI KADRO</span>
    {staff.map((s) => <span key={s.role}><span className="live-match__staff-role">{s.roleLabel}:</span> {s.name}</span>)}
  </div>;
};
