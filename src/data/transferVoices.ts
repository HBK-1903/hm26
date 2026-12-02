// HM26 — Çevrimdışı transfer diyalogları. Özgün kayıtlar korunur;
// yeni kayıtlara yalnız kendi altyazıları eşlik eder, diğer replikler yazılıdır.
import { transferDialogueHash, type TransferReveal, type TransferTone } from './transferPresentation';
import type { TransferPlayerStatus } from './transferNegotiation';
import { ALL_TRANSFER_WRITTEN_LINES, WRITTEN_TRANSFER_LINES } from './transferWrittenLines';

export type TransferSpeaker = 'manager' | 'representative' | 'player' | 'announcer';
export interface TransferVoiceLine { id: string; text: string; speaker: TransferSpeaker; src?: string }
const line = (id: string, speaker: TransferSpeaker, text: string): TransferVoiceLine => ({
  id, text, speaker, src: `/assets/transfer/voice/${id}.mp3`,
});

const calm: TransferVoiceLine[] = [
  line('manager-calm-1', 'manager', 'İki tarafı da memnun edecek bir yol bulalım.'),
  line('manager-calm-2', 'manager', 'Şartları konuşup ortak noktayı bulalım.'),
  line('manager-calm-3', 'manager', 'Teklifimizi dikkatle değerlendirin lütfen.'),
  line('manager-calm-4', 'manager', 'Sakin sakin konuşup anlaşmaya varalım.'),
];
const witty: TransferVoiceLine[] = [
  line('manager-witty-1', 'manager', 'Krampon sizde kalsın hocam, futbolcuyu gönderin yeter.'),
  line('manager-witty-2', 'manager', 'Maaşla birlikte benim tansiyonu da biraz yükselttin hocam.'),
  line('manager-witty-3', 'manager', "Şu rakamı VAR'a gönderelim, hakem karar versin."),
  line('manager-witty-4', 'manager', 'Hocam bu pazarlık uzarsa çayı da takasa koyacağım.'),
];
const firm: TransferVoiceLine[] = [
  line('manager-firm-1', 'manager', 'Bu şartlarda devam edemeyiz hocam, biraz yaklaşalım.'),
  line('manager-firm-2', 'manager', 'Bütçemiz belli, daha fazlasını zor çıkarırız.'),
  line('manager-firm-3', 'manager', 'Ulan hocam, bu rakama stadı mı alıyoruz?'),
  line('manager-firm-4', 'manager', 'Masayı yıkmadan son bir kez şartları konuşalım.'),
];
const sellerCounter: TransferVoiceLine[] = [
  line('rep-counter-1', 'representative', 'Hocam biraz daha yaklaşın, ben de yönetimi ikna edeyim.'),
  line('rep-counter-2', 'representative', 'Teklifinizi gördük ama şartları biraz iyileştirmeniz gerekiyor.'),
  line('rep-counter-3', 'representative', 'Rakamlar yakın değil hocam, ortada buluşmayı deneyelim.'),
  line('rep-counter-4', 'representative', 'Kulüp biraz daha bekliyor, pazarlığa devam edebiliriz.'),
];
const sellerAccept: TransferVoiceLine[] = [
  line('rep-accept-1', 'representative', 'Tamam hocam, kulüp şartları kabul ediyor.'),
  line('rep-accept-2', 'representative', 'Anlaştık hocam, artık oyuncuyla görüşebilirsiniz.'),
  line('rep-accept-3', 'representative', 'Bu teklif bizim için uygun, şartları kabul ediyoruz.'),
  line('rep-accept-4', 'representative', 'Dosyayı kapatalım hocam, anlaşma sağlandı.'),
];
const sellerWalk: TransferVoiceLine[] = [
  line('rep-walk-1', 'representative', 'Bu şartlarda anlaşamayacağız hocam, görüşmeyi kapatıyoruz.'),
  line('rep-walk-2', 'representative', 'Bugün ortak nokta bulamadık, ben masadan kalkıyorum.'),
  line('rep-walk-3', 'representative', 'Kulüp bu rakamı kabul etmiyor, görüşme burada bitti.'),
];
export const transferLeakLine = line('rep-walk-4', 'representative', 'Görüşme basına sızmış, oyuncunun beklentisini yeniden konuşacağız.');
const playerAccept: TransferVoiceLine[] = [
  line('player-accept-1', 'player', 'Şartlar bana uyuyor hocam, imzaya hazırım.'),
  line('player-accept-2', 'player', 'Teklifiniz uygun hocam, sözleşmeyi görebilirim.'),
  line('player-accept-3', 'player', 'Bu şartlarla anlaşabiliriz, kulübe gelmek isterim.'),
  line('player-accept-4', 'player', 'Formayı hazırlayın hocam, imzam geliyor.'),
];
const playerReject: TransferVoiceLine[] = [
  line('player-reject-1', 'player', 'Hocam projeyi sevdim ama ücrette biraz daha buluşmamız gerek.'),
  line('player-reject-2', 'player', 'Maaş kısmında yazıcı mı bozulmuş hocam? Biraz daha yaklaşalım.'),
  line('player-reject-3', 'player', 'Bu rakama anlaşmamız zor, şartları gözden geçirelim.'),
  line('player-reject-4', 'player', 'Hocam bu teklif maaş mı, forma numaram mı?'),
];
const playerSigned: TransferVoiceLine[] = [
  line('player-sign-2', 'player', 'Tamamdır hocam, artık sahada konuşuruz.'),
  line('player-sign-3', 'player', 'Formayı giymek için sabırsızlanıyorum.'),
  line('player-sign-4', 'player', 'Hocam ışıklar güzel de kalemi görebiliyor muyuz?'),
];
const originalSigningReady = line('player-sign-1', 'player', 'Kalemi verin hocam, fikrimi değiştirmeden imzalayayım.');

// The original recordings remain in the offline inventory for compatibility.
// Player scenes use the explicitly selected male voice instead: device/OS voice
// names do not reliably encode gender, and some original player recordings did
// not match the on-screen male character. Recordings and subtitles stay paired.
const malePlayerAccept = [
  line('male-player-accept-1', 'player', playerAccept[0].text),
  line('male-player-accept-2', 'player', playerAccept[1].text),
];
const malePlayerReject = [
  line('male-player-reject-1', 'player', playerReject[0].text),
  line('male-player-reject-3', 'player', playerReject[2].text),
];
const malePlayerSigned = line('male-player-sign-2', 'player', playerSigned[0].text);
const maleSigningReady = line('male-player-sign-ready', 'player', originalSigningReady.text);
const maleSaleSigned = line('male-player-sale-signed', 'player', 'Yeni yolculuğuma çıkarken kulüpteki herkese iyi şanslar diliyorum.');
const maleRenewalSigned = line('male-player-renew-signed', 'player', 'Yeni sözleşmeyi imzaladık hocam, burada çalışmaya devam edeceğim.');
// Generic first messages fit both an arrival and the buying club's presentation
// after a sale. Each recording uses the player voice selected by the user.
const maleFanMessages = [
  line('male-player-fans-1', 'player', 'Bu formayı giyeceğim için çok mutluyum. Sahada her şeyimi vereceğim, tribünde görüşmek üzere!'),
  line('male-player-fans-2', 'player', 'Yeni takımım için elimden geleni yapacağım. Taraftarımızın önünde sahaya çıkmayı sabırsızlıkla bekliyorum!'),
  line('male-player-fans-3', 'player', 'Beni burada karşılayan herkese teşekkür ederim. Bu arma için sonuna kadar mücadele edeceğim!'),
];
const maleBuyerAccept = line('male-buyer-accept', 'representative', 'Şartlar bizim için uygun; son onayınızı bekliyoruz.');
const maleBuyerReject = line('male-buyer-reject', 'representative', 'Karşı teklifinizi değerlendirdik ama kabul edemiyoruz.');

const announcements: TransferVoiceLine[] = [
  line('announcer-1', 'announcer', 'Yeni transferimize hoş geldiniz diyelim.'),
  line('announcer-2', 'announcer', 'Kulübümüze yeni bir isim katıldı, hoş geldin.'),
  line('announcer-4', 'announcer', 'Kulübümüze yeni bir isim katıldı, forma törenine hoş geldiniz.'),
];
const starAnnouncement = line('announcer-3', 'announcer', 'Yıldız transferimizi taraftarımızın önünde karşılıyoruz.');

// A fixed base plus the current round rotates within an unchanged pool. Neither
// selection nor an extra line consumes the negotiation's decision randomness.
function pick(lines: readonly TransferVoiceLine[], key: string, round = 1): TransferVoiceLine {
  const offset = Number.isSafeInteger(round) && round > 0 ? round - 1 : 0;
  return lines[(transferDialogueHash(key) + offset) % lines.length];
}

// A larger text bank must not make the few real recordings almost inaudible.
// Pick a recorded reply for about two thirds of contexts, and a distinct
// written reply otherwise. These hashes never affect the negotiation itself.
function pickMixed(recorded: readonly TransferVoiceLine[], written: readonly TransferVoiceLine[], key: string, round = 1): TransferVoiceLine {
  const useRecording = transferDialogueHash(`${key}|media|${round}`) % 3 !== 0;
  return useRecording ? pick(recorded, `${key}|recording`, round) : pick(written, `${key}|written`, round);
}

// Each manager tone offers one real recording and one written alternative.
// This prevents a larger text bank from accidentally leaving a whole meeting
// without a selectable voice. The choice never changes the tone or its effect.
function pickManagerLine(pool: readonly TransferVoiceLine[], key: string, round: number, variant: number): TransferVoiceLine {
  const first = pick(pool, key, round);
  if (variant !== 1) return first;
  const otherMedia = pool.filter((candidate) => !!candidate.src !== !!first.src);
  return otherMedia.length ? pick(otherMedia, `${key}|alternative`, round) : pick(pool, key, round + 1);
}

const managerBuy = {
  seller: {
    calm: [...calm, ...WRITTEN_TRANSFER_LINES.managerSeller.calm],
    witty: [witty[0], witty[2], witty[3], ...WRITTEN_TRANSFER_LINES.managerSeller.witty],
    firm: [...firm, ...WRITTEN_TRANSFER_LINES.managerSeller.firm],
  },
  player: {
    calm: [...calm, ...WRITTEN_TRANSFER_LINES.managerPlayer.calm],
    witty: [witty[1], witty[2], witty[3], ...WRITTEN_TRANSFER_LINES.managerPlayer.witty],
    firm: [firm[0], firm[1], firm[3], ...WRITTEN_TRANSFER_LINES.managerPlayer.firm],
  },
} as const;
const managerSale = {
  calm: [...calm, ...WRITTEN_TRANSFER_LINES.managerSale.calm],
  witty: [witty[2], witty[3], ...WRITTEN_TRANSFER_LINES.managerSale.witty],
  firm: [firm[0], firm[3], ...WRITTEN_TRANSFER_LINES.managerSale.firm],
} as const;
const managerRenewal = {
  calm: [...calm, ...WRITTEN_TRANSFER_LINES.managerRenewal.calm],
  witty: [witty[1], witty[2], witty[3], ...WRITTEN_TRANSFER_LINES.managerRenewal.witty],
  firm: [firm[0], firm[1], firm[3], ...WRITTEN_TRANSFER_LINES.managerRenewal.firm],
} as const;

/** Her üslubun iki ayrı ifadesi aynı pazarlık etkisine sahiptir. */
export function managerTransferLine(tone: TransferTone, phase: 'seller' | 'player', key: string, round = 1, variant = 0): TransferVoiceLine {
  return pickManagerLine(managerBuy[phase][tone], `${key}|${phase}|${tone}`, round, variant);
}
export interface SellerDialogueContext { round?: number; offerValue?: number; ask?: number }
export function sellerTransferLine(outcome: 'accept' | 'counter' | 'walk', key: string, context: SellerDialogueContext = {}): TransferVoiceLine {
  // Compare with the ask the buyer actually responded to, not the seller's
  // newly calculated counter. One old recording explicitly says "not close";
  // use it only when the recorded gap is large and the numbers are valid.
  const comparable = outcome === 'counter' && Number.isFinite(context.offerValue) && Number.isFinite(context.ask)
    && context.ask! > 0 && context.offerValue! >= 0 && context.offerValue! < context.ask!;
  const close = comparable && context.offerValue! >= context.ask! * 0.9;
  const far = comparable && context.offerValue! < context.ask! * 0.8;
  const recordedCounters = far ? sellerCounter : sellerCounter.filter((item) => item.id !== 'rep-counter-3');
  const pool = outcome === 'accept' ? [...sellerAccept, ...WRITTEN_TRANSFER_LINES.seller.accept]
    : outcome === 'walk' ? [...sellerWalk, ...WRITTEN_TRANSFER_LINES.seller.walk]
      : close ? [...recordedCounters, ...WRITTEN_TRANSFER_LINES.seller.near]
        : [...recordedCounters, ...WRITTEN_TRANSFER_LINES.seller.counter];
  return pick(pool, `${key}|seller|${outcome}|${close ? 'near' : 'standard'}`, context.round);
}

/** Sale and renewal use only lines that fit those separate situations. */
export function managerSaleLine(tone: TransferTone, key: string, variant = 0): TransferVoiceLine {
  return pickManagerLine(managerSale[tone], `${key}|sale|${tone}`, 1, variant);
}
export function buyerTransferLine(accepted: boolean, key: string): TransferVoiceLine {
  // The buyer accepts terms here; the manager still has to authorize the sale.
  return pickMixed(accepted ? [maleBuyerAccept] : [maleBuyerReject],
    accepted ? WRITTEN_TRANSFER_LINES.buyer.accept : WRITTEN_TRANSFER_LINES.buyer.reject, `${key}|buyer|${accepted}`);
}

export interface PlayerDialogueContext {
  round?: number;
  offeredWage?: number;
  demand?: number;
  status?: TransferPlayerStatus;
}
function wageIsNear(context: PlayerDialogueContext): boolean {
  return Number.isFinite(context.offeredWage) && Number.isFinite(context.demand) && context.demand! > 0
    && context.offeredWage! < context.demand! && context.offeredWage! >= context.demand! * 0.9;
}
function wageIsLow(context: PlayerDialogueContext): boolean {
  return Number.isFinite(context.offeredWage) && Number.isFinite(context.demand) && context.demand! > 0
    && context.offeredWage! >= 0 && context.offeredWage! < context.demand! * 0.9;
}
export function playerTransferLine(accepted: boolean, key: string, context: PlayerDialogueContext = {}): TransferVoiceLine {
  const near = !accepted && wageIsNear(context);
  const low = !accepted && wageIsLow(context);
  const role = context.status === 'rotasyon' ? WRITTEN_TRANSFER_LINES.player.rotation
    : context.status === 'ilk11' ? WRITTEN_TRANSFER_LINES.player.firstTeam
      : context.status === 'yildiz' ? WRITTEN_TRANSFER_LINES.player.star : [];
  const written = accepted ? [...WRITTEN_TRANSFER_LINES.player.accept, ...role]
    : near ? WRITTEN_TRANSFER_LINES.player.near
      : low ? WRITTEN_TRANSFER_LINES.player.low : WRITTEN_TRANSFER_LINES.player.reject;
  return pickMixed(accepted ? malePlayerAccept : malePlayerReject, written,
    `${key}|player|${accepted ? `accept|${context.status ?? 'none'}` : near ? 'near' : low ? 'low' : 'reject'}`, context.round);
}

export function managerRenewalLine(tone: TransferTone, key: string, round = 1, variant = 0): TransferVoiceLine {
  return pickManagerLine(managerRenewal[tone], `${key}|renew|${tone}`, round, variant);
}
export function playerRenewalLine(accepted: boolean, key: string, context: PlayerDialogueContext = {}): TransferVoiceLine {
  const near = !accepted && wageIsNear(context);
  const written = accepted ? WRITTEN_TRANSFER_LINES.renewal.accept
    : near ? WRITTEN_TRANSFER_LINES.renewal.near : WRITTEN_TRANSFER_LINES.renewal.reject;
  return pickMixed(accepted ? malePlayerAccept : malePlayerReject, written,
    `${key}|renew|${accepted ? 'accept' : near ? 'near' : 'reject'}`, context.round);
}
export function renewalSignedLine(key: string): TransferVoiceLine {
  return pickMixed([malePlayerSigned, maleRenewalSigned], WRITTEN_TRANSFER_LINES.signed.renewal, `${key}|renew|signed`);
}
export const signingReadyLine = maleSigningReady;
export function signedTransferLine(key: string, context: 'purchase' | 'sale' = 'purchase'): TransferVoiceLine {
  // Arrival lines do not fit a departure, and signing is not announced early.
  return pickMixed(context === 'purchase' ? [malePlayerSigned] : [maleSaleSigned],
    WRITTEN_TRANSFER_LINES.signed[context], `${key}|signed|${context}`);
}
export function transferAnnouncement(reveal: TransferReveal, key: string): TransferVoiceLine {
  return reveal === 'star' ? starAnnouncement : pick(announcements, `${key}|announce`);
}
/** Sahnedeki ilk mesaj yalnız seçilmiş oyuncu kaydını ve kendi altyazısını kullanır. */
export function playerFanMessage(key: string): TransferVoiceLine {
  return pick(maleFanMessages, `${key}|fans`);
}

/** Orijinal 40 kayıt yerinde korunur; yeni seçilmiş sesler ayrı dosyalardır. */
export const ORIGINAL_TRANSFER_VOICES = [...calm, ...witty, ...firm, ...sellerCounter, ...sellerAccept, ...sellerWalk,
  transferLeakLine, ...playerAccept, ...playerReject, originalSigningReady, ...playerSigned, ...announcements, starAnnouncement];
export const NEW_TRANSFER_VOICES = [...malePlayerAccept, ...malePlayerReject, maleSigningReady, malePlayerSigned,
  maleSaleSigned, maleRenewalSigned, maleBuyerAccept, maleBuyerReject, ...maleFanMessages];
export const ALL_TRANSFER_VOICES = [...ORIGINAL_TRANSFER_VOICES, ...NEW_TRANSFER_VOICES];
export { ALL_TRANSFER_WRITTEN_LINES };
