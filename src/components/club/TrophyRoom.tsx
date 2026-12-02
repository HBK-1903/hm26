import React from 'react';
import type { Career, Club } from '../../types';
import './trophyRoom.css';

type Trophy = NonNullable<Career['trophyCabinet']>[number];

/** A symbolic piece of room art, not a claim about the club that won a record. */
const CabinetEmblem: React.FC<{ type: Trophy['type'] | null; color1: string; color2: string }> = ({ type, color1, color2 }) => <svg viewBox="0 0 110 92" aria-hidden="true" focusable="false">
  <ellipse cx="55" cy="82" rx="38" ry="5" fill="#071b1b" opacity=".45" />
  {type === 'yukse' ? <g>
    <path d="M20 75h17V63h17V51h17V39h19v36Z" fill="#aab9a4" stroke="#e6dec4" strokeWidth="2" />
    <path d="M20 75h70v5H20Z" fill="#d1b578" /><path d="M73 17l4 8 9 1-7 6 2 9-8-4-8 4 2-9-7-6 9-1Z" fill="#f0d28c" stroke="#a58045" strokeWidth="2" />
    <path d="M27 67h7M44 55h7M61 43h7" stroke={color1} strokeWidth="4" />
  </g> : <g>
    <path d="M31 24q-19-3-17 12t19 14M79 24q19-3 17 12T77 50" fill="none" stroke="#dab976" strokeWidth="5" />
    <path d="M30 16h50l-4 31q-2 16-21 19-19-3-21-19Z" fill="#e5c680" stroke="#9e7b45" strokeWidth="2.5" />
    <path d="M37 22h36l-1 6H38Z" fill="#fff1bb" opacity=".85" />
    <path d="M50 65h10v9h12v6H38v-6h12Z" fill="#c4a364" stroke="#927346" strokeWidth="2" />
    <path d="M31 30l-12 5v23l12-5ZM79 30l12 5v23l-12-5Z" fill={color1} stroke={color2} strokeWidth="2" />
    {type === 'lig' && <path d="M55 32l3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1Z" fill="#fff0b8" />}
    {type === 'kupa' && <circle cx="55" cy="42" r="8" fill="none" stroke="#fff0b8" strokeWidth="3" />}
  </g>}
</svg>;

/** Career trophy rows do not store a club ID. Club colours decorate the room
 * only; the labels and ordering come exclusively from the saved career. */
export const TrophyRoom: React.FC<{ club: Club; trophies: readonly Trophy[] | undefined }> = ({ club, trophies }) => {
  const records = Array.isArray(trophies) ? trophies : [];
  return <section className="trophy-room" data-testid="trophy-room" aria-label="Kariyer kupa müzesi"
    style={{ '--room-club-primary': club.color1, '--room-club-secondary': club.color2 } as React.CSSProperties}>
    <header className="trophy-room__header">
      <div><span>KARİYER ARŞİVİ</span><h2>Kupa Müzesi</h2><p>Kariyerindeki kayıtlı başarılar</p></div>
      <strong data-testid="trophy-room-count">{records.length} <small>kayıt</small></strong>
    </header>
    {records.length === 0 ? <div className="trophy-room__empty" data-testid="trophy-room-empty">
      <span aria-hidden="true">✧</span><div><b>Henüz başarı kaydı yok</b><p>Kazanılan kupalar ve kaydedilen yükselmeler burada yer alır.</p></div>
    </div> : <ul className="trophy-room__shelf" aria-label="Kayıtlı kariyer başarıları">
      {records.map((record, index) => {
        // Defensive placeholders keep old or incomplete records honest.
        const type = record?.type === 'lig' || record?.type === 'kupa' || record?.type === 'yukse' ? record.type : null;
        const title = typeof record?.title === 'string' && record.title.trim() ? record.title : 'Başlık bilgisi yok';
        const season = typeof record?.season === 'string' && record.season.trim() ? record.season : 'Sezon bilgisi yok';
        return <li key={index} className="trophy-room__record" data-testid="career-trophy" data-type={type ?? 'unknown'} data-season={season} data-title={title}>
          <div className="trophy-room__art"><CabinetEmblem type={type} color1={club.color1} color2={club.color2} /></div>
          <div className="trophy-room__label"><span>{type === 'lig' ? 'LİG' : type === 'kupa' ? 'KUPA' : type === 'yukse' ? 'YÜKSELME' : 'KAYIT'}</span>
            <b>{title}</b><small>{season}</small></div>
        </li>;
      })}
    </ul>}
    <p className="trophy-room__note">Oda mevcut kulübün renkleriyle süslenir. Kayıtlarda hangi kulüpte kazanıldığı saklanmadığından başarılar kariyer geçmişi olarak gösterilir.</p>
  </section>;
};
