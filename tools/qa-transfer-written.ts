// Focused regression: written transfer dialogue is offline, deterministic and
// selected only in its actual negotiation stage. No career state is written.
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { WRITTEN_TRANSFER_LINES } from '../src/data/transferWrittenLines';
import {
  ALL_TRANSFER_VOICES, ORIGINAL_TRANSFER_VOICES, NEW_TRANSFER_VOICES, ALL_TRANSFER_WRITTEN_LINES, buyerTransferLine, managerRenewalLine, managerSaleLine,
  managerTransferLine, playerRenewalLine, playerTransferLine, renewalSignedLine, sellerTransferLine, playerFanMessage,
  signedTransferLine, signingReadyLine, type TransferVoiceLine,
} from '../src/data/transferVoices';
import { respondToPlayerWithTone, respondToSellerWithTone, type TransferTone } from '../src/data/transferPresentation';

let passed = 0, failed = 0;
const check = (name: string, ok: unknown, detail = '') => {
  ok ? passed++ : failed++;
  console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ` | ${detail}` : ''}`);
};
const recordings = new Map(ALL_TRANSFER_VOICES.map((line) => [line.id, line]));
const texts = new Map(ALL_TRANSFER_WRITTEN_LINES.map((line) => [line.id, line]));
const ids = ALL_TRANSFER_WRITTEN_LINES.map((line) => line.id);
check('Yazılı envanter kimlikleri tekil ve ses/ağ kaynağı içermiyor', ids.length >= 180 && new Set(ids).size === ids.length
  && ALL_TRANSFER_WRITTEN_LINES.every((line) => !line.src && line.text.trim().length > 12 && !recordings.has(line.id)), `${ids.length} yeni replik`);
check('40 eski yerel kayıt korunuyor; 13 yeni kayıtla bütün kaynaklar mevcut', ORIGINAL_TRANSFER_VOICES.length === 40
  && NEW_TRANSFER_VOICES.length === 13 && recordings.size === 53
  && ALL_TRANSFER_VOICES.every((line) => !!line.src && existsSync(resolve('public', `.${line.src}`))));
const expectedNew: Record<string, string> = {
  'male-player-accept-1': 'Şartlar bana uyuyor hocam, imzaya hazırım.',
  'male-player-accept-2': 'Teklifiniz uygun hocam, sözleşmeyi görebilirim.',
  'male-player-reject-1': 'Hocam projeyi sevdim ama ücrette biraz daha buluşmamız gerek.',
  'male-player-reject-3': 'Bu rakama anlaşmamız zor, şartları gözden geçirelim.',
  'male-player-sign-ready': 'Kalemi verin hocam, fikrimi değiştirmeden imzalayayım.',
  'male-player-sign-2': 'Tamamdır hocam, artık sahada konuşuruz.',
  'male-player-sale-signed': 'Yeni yolculuğuma çıkarken kulüpteki herkese iyi şanslar diliyorum.',
  'male-player-renew-signed': 'Yeni sözleşmeyi imzaladık hocam, burada çalışmaya devam edeceğim.',
  'male-player-fans-1': 'Bu formayı giyeceğim için çok mutluyum. Sahada her şeyimi vereceğim, tribünde görüşmek üzere!',
  'male-player-fans-2': 'Yeni takımım için elimden geleni yapacağım. Taraftarımızın önünde sahaya çıkmayı sabırsızlıkla bekliyorum!',
  'male-player-fans-3': 'Beni burada karşılayan herkese teşekkür ederim. Bu arma için sonuna kadar mücadele edeceğim!',
  'male-buyer-accept': 'Şartlar bizim için uygun; son onayınızı bekliyoruz.',
  'male-buyer-reject': 'Karşı teklifinizi değerlendirdik ama kabul edemiyoruz.',
};
check('Seçilen yeni erkek seslerin altyazıları birebir kayıt metinleriyle eşleşiyor', NEW_TRANSFER_VOICES.every((line) =>
  expectedNew[line.id] === line.text && line.speaker === (line.id.startsWith('male-player-') ? 'player' : 'representative')
  && line.src === `/assets/transfer/voice/${line.id}.mp3`));

const selected: TransferVoiceLine[] = [];
const seen = new Set<string>();
const capture = (line: TransferVoiceLine) => { selected.push(line); seen.add(line.id); return line; };
const tones: TransferTone[] = ['calm', 'witty', 'firm'];
let stable = true, repeatSafe = true, contexts = true, noPrematureSale = true, variants = true, malePlayersOnly = true;
let playerResponseCount = 0, recordedPlayerResponses = 0;
capture(signingReadyLine);
for (let i = 0; i < 800; i++) {
  const key = `kariyer|${i}|oyuncu-${i % 17}`;
  for (const tone of tones) {
    for (const phase of ['seller', 'player'] as const) {
      const line = capture(managerTransferLine(tone, phase, key));
      const alternative = capture(managerTransferLine(tone, phase, key, 1, 1));
      stable &&= JSON.stringify(line) === JSON.stringify(managerTransferLine(tone, phase, key));
      repeatSafe &&= line.id !== managerTransferLine(tone, phase, key, 2).id;
      variants &&= line.id !== alternative.id && line.text !== alternative.text && alternative.speaker === 'manager' && !!line.src !== !!alternative.src;
    }
    const sale = capture(managerSaleLine(tone, key));
    const saleAlt = capture(managerSaleLine(tone, key, 1));
    const renewal = capture(managerRenewalLine(tone, key));
    const renewalAlt = capture(managerRenewalLine(tone, key, 1, 1));
    variants &&= sale.id !== saleAlt.id && sale.text !== saleAlt.text && !!sale.src !== !!saleAlt.src
      && renewal.id !== renewalAlt.id && renewal.text !== renewalAlt.text && !!renewal.src !== !!renewalAlt.src;
    repeatSafe &&= renewal.id !== managerRenewalLine(tone, key, 2).id;
  }
  capture(sellerTransferLine('accept', key));
  capture(sellerTransferLine('walk', key));
  const near = capture(sellerTransferLine('counter', key, { round: 1, offerValue: 9.2, ask: 10 }));
  const standard = capture(sellerTransferLine('counter', key, { round: 1, offerValue: 4, ask: 10 }));
  const intermediate = sellerTransferLine('counter', key, { offerValue: 8.5, ask: 10 });
  const noNumbers = sellerTransferLine('counter', key);
  const invalid = sellerTransferLine('counter', key, { offerValue: 10, ask: 10 });
  contexts &&= (!near.id.startsWith('text-') || near.id.startsWith('text-seller-near-'))
    && (!standard.id.startsWith('text-') || standard.id.startsWith('text-seller-counter-'))
    && [near, intermediate, noNumbers, invalid].every((line) => line.id !== 'rep-counter-3');
  const buyerAccept = capture(buyerTransferLine(true, key));
  const buyerReject = capture(buyerTransferLine(false, key));
  noPrematureSale &&= !/imzalandı|satış tamamlandı|transfer tamamlandı|oyuncuyla görüşebilirsiniz/i.test(buyerAccept.text);
  contexts &&= [buyerAccept, buyerReject].every((line) => !line.src || line.id.startsWith('male-buyer-'));
  for (const status of ['rotasyon', 'ilk11', 'yildiz'] as const) {
    const acceptance = capture(playerTransferLine(true, key, { offeredWage: 150, demand: 100, status }));
    const allowedRole = status === 'rotasyon' ? 'rotation' : status === 'ilk11' ? 'first-team' : 'star';
    contexts &&= !acceptance.id.startsWith('text-player-role-') || acceptance.id.startsWith(`text-player-role-${allowedRole}-`);
    playerResponseCount++; if (acceptance.src) recordedPlayerResponses++;
  }
  const nearWage = capture(playerTransferLine(false, key, { offeredWage: 92, demand: 100 }));
  const lowWage = capture(playerTransferLine(false, key, { offeredWage: 70, demand: 100 }));
  const unspecified = capture(playerTransferLine(false, key));
  contexts &&= (!nearWage.id.startsWith('text-') || nearWage.id.startsWith('text-player-near-'))
    && (!lowWage.id.startsWith('text-') || lowWage.id.startsWith('text-player-low-'))
    && (!unspecified.id.startsWith('text-') || unspecified.id.startsWith('text-player-reject-'));
  capture(playerRenewalLine(true, key));
  const renewalNear = capture(playerRenewalLine(false, key, { offeredWage: 95, demand: 100 }));
  const renewalLow = capture(playerRenewalLine(false, key, { offeredWage: 60, demand: 100 }));
  contexts &&= (!renewalNear.id.startsWith('text-') || renewalNear.id.startsWith('text-renew-player-near-'))
    && (!renewalLow.id.startsWith('text-') || renewalLow.id.startsWith('text-renew-player-reject-'));
  capture(renewalSignedLine(key));
  capture(signedTransferLine(key, 'purchase'));
  const sold = capture(signedTransferLine(key, 'sale'));
  contexts &&= sold.id.startsWith('text-signed-sale-') || sold.id === 'male-player-sale-signed';
  const fan = capture(playerFanMessage(key));
  stable &&= JSON.stringify(fan) === JSON.stringify(playerFanMessage(key));
  contexts &&= fan.speaker === 'player' && fan.id.startsWith('male-player-fans-');
}
for (const line of selected) if (line.speaker === 'player' && line.src) malePlayersOnly &&= line.id.startsWith('male-player-');
const wrongNumbers = [NaN, Infinity, -1, 0, 100, 101];
for (let i = 0; i < 200; i++) for (const offeredWage of wrongNumbers) {
  const line = playerTransferLine(false, String(i), { offeredWage, demand: 100 });
  if (offeredWage !== 0) contexts &&= !line.id.startsWith('text-player-near-');
}
check('Alım/satış/yenileme ve ücret/rol/karşı teklif bağlamları birbirine karışmıyor', contexts);
check('Alıcı şart kabulünü son satış veya imza gibi ilan etmiyor', noPrematureSale);
check('Her üslupta aynı etkili iki farklı ifade: biri kayıtlı, diğeri yazılı', variants);
check('Oyuncu sahnelerinde kayıt varsa yalnız seçilmiş erkek sesi kullanılır', malePlayersOnly && [...NEW_TRANSFER_VOICES].every((line) => seen.has(line.id)));
check('Oyuncu kabul yanıtlarının çoğu sesli kalırken yazılı çeşitlilik de korunuyor',
  recordedPlayerResponses / playerResponseCount > 0.5 && recordedPlayerResponses / playerResponseCount < 0.8,
  `${recordedPlayerResponses}/${playerResponseCount} kayıtlı`);
check('Her yazılı replik gerçek seçim havuzlarından erişilebilir', ALL_TRANSFER_WRITTEN_LINES.every((line) => seen.has(line.id)), `${seen.size} toplam ayrı replik, ${ids.filter((id) => !seen.has(id)).join(', ') || 'erişilemeyen yok'}`);
check('Seçilen kayıtlı repliğin ses kaynağı, konuşmacısı ve altyazısı özgün kayıtla birebir', selected.filter((line) => line.src).length > 0
  && selected.every((line) => line.src ? JSON.stringify(line) === JSON.stringify(recordings.get(line.id)) : JSON.stringify(line) === JSON.stringify(texts.get(line.id))));
check('Aynı tur ve bağlam kararlı; yeni tur aynı havuzda farklı cümle gösteriyor', stable && repeatSafe);
check('Üç teklif üslubu en az altı yazılı cümleyle ayrı kalıyor', ['managerSeller', 'managerPlayer', 'managerSale', 'managerRenewal'].every((group) => {
  const bank = WRITTEN_TRANSFER_LINES[group as 'managerSeller'];
  return tones.every((tone) => bank[tone].length >= 6);
}));

const seller = Object.freeze({ price: 1, currentAsk: 1.2, floor: .92, patience: 3, offerValue: .9, usedDiscount: 0,
  usedExtraPatience: false, seed: 42, day: 1, playerId: 'p', round: 1, tone: 'witty' as const });
const player = Object.freeze({ baseDemand: 100, offeredWage: 90, usedDiscount: 0, tone: 'firm' as const,
  alreadyTried: false, seed: 42, day: 1, playerId: 'p' });
const before = JSON.stringify([respondToSellerWithTone(seller), respondToPlayerWithTone(player)]);
for (let i = 0; i < 100; i++) {
  managerTransferLine('firm', 'seller', String(i), i + 1);
  playerTransferLine(false, String(i), { round: i + 1, offeredWage: 90, demand: 100 });
}
check('Replik seçimi pazarlık kararlarını veya dondurulmuş teklif girdisini değiştirmiyor', before === JSON.stringify([respondToSellerWithTone(seller), respondToPlayerWithTone(player)]) && seller.offerValue === .9 && player.offeredWage === 90);

console.log(`\nYAZILI TRANSFER REPLİKLERİ: ${passed}/${passed + failed}`);
if (failed) process.exitCode = 1;
