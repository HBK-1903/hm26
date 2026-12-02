import React, { useState } from 'react';
import type { Club, Player } from '../../types';
import type { TransferVoiceLine } from '../../data/transferVoices';
import { audio } from '../../audio/engine';
import { Btn } from '../ui/kit';
import { TransferPhoto } from './TransferTheatre';
import { transferVoiceVolume } from './useTransferSpeech';
import './transferRevealMoments.css';

/** Presentation only: no photo file, career data or negotiation state is saved. */
export const TransferRevealMoments: React.FC<{
  player: Player;
  club: Club;
  message: TransferVoiceLine;
  muted: boolean;
  onPlayMessage: () => void;
}> = ({ player, club, message, muted, onPlayMessage }) => {
  const [photoTaken, setPhotoTaken] = useState(false);
  const canListen = !muted && transferVoiceVolume() > 0;
  const togglePhoto = () => {
    if (photoTaken) { setPhotoTaken(false); return; }
    setPhotoTaken(true);
    if (!muted) { audio.unlock(); audio.play('click'); }
  };
  return <section className="transfer-moments" data-testid="transfer-reveal-moments" aria-label="Forma töreni ve taraftar mesajı">
    <div className="transfer-moments__header"><span>SAHNE ARKASI <i /> TRANSFER GÜNÜ</span><strong>İlk anlar<span>.</span></strong></div>
    <div className="transfer-moments__card">
      <div className="transfer-moments__number">01 <span>/ FORMA TÖRENİ</span></div>
      <h3>{club.short} renkleriyle ilk kare</h3>
      <p>{player.name} kulübün formasıyla tanıtılıyor. Yeni kulüpte doğrulanmış numara olmadığından forma numarasız gösterilir.</p>
      {photoTaken && <TransferPhoto player={player} club={club} />}
      <Btn variant="secondary" testId="transfer-take-photo" className="w-full" onClick={togglePhoto}>{photoTaken ? 'Kareyi Kapat' : '📷 Fotoğraf Çek'}</Btn>
      <small>{photoTaken ? 'Hatıra karesi yalnızca bu sahnede görünür; dosya olarak kaydedilmez.' : 'Fotoğraf karesini sahnede görmek için dokun.'}</small>
    </div>
    <div className="transfer-moments__card transfer-moments__message" data-testid="transfer-fan-message" data-line-id={message.id}>
      <div className="transfer-moments__number">02 <span>/ TARAFTARA İLK MESAJ</span></div>
      <h3>{player.name} konuşuyor</h3>
      <blockquote>“{message.text}”</blockquote>
      <Btn variant="secondary" testId="transfer-play-fan-message" className="w-full" onClick={onPlayMessage}>{canListen ? '▶ Mesajı Dinle' : 'Mesajı Altyazıda Göster'}</Btn>
      {!canListen && <small>Ses kapalı olsa da oyuncunun mesajı yazılı olarak görünür.</small>}
    </div>
  </section>;
};
