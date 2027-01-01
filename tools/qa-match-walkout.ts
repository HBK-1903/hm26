import { WALKOUT_FIRST_STEP, WALKOUT_MAX_PLAYERS, WALKOUT_STAGGER, WALKOUT_WALK_TIME, walkoutDuration, walkoutFrame } from '../src/components/match/walkoutTimeline';

let passed = 0, failed = 0;
const check = (name: string, condition: unknown, detail = '') => { condition ? passed++ : failed++; console.log(`${condition ? '✅' : '❌'} ${name}${detail ? ` | ${detail}` : ''}`); };
const duration = walkoutDuration(11);
const first = walkoutFrame(0, 11), doors = walkoutFrame(1_000, 11), opened = walkoutFrame(WALKOUT_FIRST_STEP, 11);
const stepOne = walkoutFrame(WALKOUT_FIRST_STEP + WALKOUT_STAGGER / 2, 11);
const stepTwo = walkoutFrame(WALKOUT_FIRST_STEP + WALKOUT_STAGGER * 1.5, 11);
const moving = walkoutFrame(WALKOUT_FIRST_STEP + WALKOUT_WALK_TIME / 2, 11);
const end = walkoutFrame(duration, 11);

check('Geçersiz zaman ve sınır dışı süre güvenle sınırlandırılır', walkoutFrame(NaN, 11).time === 0 && walkoutFrame(-1, 11).time === 0 && walkoutFrame(duration + 1_000, 11).time === duration);
check('Kadro sayısı 0–11 aralığında ve tam sayı olarak sınırlandırılır', walkoutFrame(0, -1).players.length === 0 && walkoutFrame(0, NaN).players.length === 0 && walkoutFrame(0, 3.9).players.length === 3 && walkoutFrame(0, 99).players.length === WALKOUT_MAX_PLAYERS);
check('İlk karede kapı kapalı, oyuncular henüz görünmez', first.gate === 0 && first.entered === 0 && first.players.every((p) => p.opacity === 0 && p.progress === 0));
check('Tünel kapısı yumuşakça açılır ve ilk oyuncudan önce tamamen açılmıştır', doors.gate > 0 && doors.gate < 1 && opened.gate === 1 && opened.entered === 0);
check('Oyuncular birden değil, seçili sırayla ve aralıklarla çıkar', stepOne.entered === 1 && stepOne.players[0].progress > 0 && stepOne.players[1].progress === 0 && stepTwo.entered === 2);
check('Yürüyen oyuncu tünelden sahaya ilerler, ayak ve kol ritmi vardır', moving.players[0].y > stepOne.players[0].y && moving.players[0].scale > stepOne.players[0].scale && Math.abs(moving.players[0].stride) > .1 && moving.players[0].bounce > 0);
check('Görünürlük çıkışın başında yumuşakça artar', stepOne.players[0].opacity > 0 && moving.players[0].opacity === 1);
check('Son oyuncu çıkmadan takımın tamamı sahada gösterilmez', walkoutFrame(WALKOUT_FIRST_STEP + 10 * WALKOUT_STAGGER, 11).entered === 10 && moving.linedUp < 11);
check('Son karede 11 oyuncu sahada tek sıra, sabit ve eksiksizdir', end.players.length === 11 && end.linedUp === 11 && end.phase === 'Takım sahada dizildi'
  && end.players.every((p) => p.progress === 1 && p.opacity === 1 && p.stride === 0 && p.bounce === 0 && p.y === 350)
  && end.players.every((p, index, all) => index === 0 || p.x > all[index - 1].x));
check('Tek sıra merkeze simetrik yerleşir', Math.abs((end.players[0].x + end.players[10].x) / 2 - 320) < .001 && end.players[5].x === 320);
check('Bir oyuncu merkezde; üç oyuncu yalnız üç gerçek yerde durur', walkoutFrame(walkoutDuration(1), 1).players[0].x === 320 && walkoutFrame(walkoutDuration(3), 3).players.length === 3);
check('Kısa kadroda süre de kısalır ve son oyuncu gelince sahada aşaması açılır', walkoutDuration(3) < duration && walkoutFrame(WALKOUT_FIRST_STEP + 2 * WALKOUT_STAGGER + WALKOUT_WALK_TIME, 3).chapter === 2);
check('Boş kadro oyuncu üretmez ve açık boş durum verir', walkoutFrame(walkoutDuration(0), 0).players.length === 0 && walkoutFrame(walkoutDuration(0), 0).phase === 'Sahaya çıkacak oyuncu yok');
check('Aşamalar tünel, çıkış ve sahada sırasındadır', first.chapter === 0 && moving.chapter === 1 && end.chapter === 2);
check('Kamera sabit geniş kadraj: zoom ve kaydırma yok, tünel ve tüm sıra ilk karede de görünür', first.zoom === 1 && end.zoom === 1 && first.viewWidth === 640 && end.viewWidth === 640 && first.cameraX === 0 && first.cameraY === 0 && end.cameraX === 0 && end.cameraY === 0 && end.viewHeight === 420);
const samples = [0, 1, 3, 11].flatMap((count) => Array.from({ length: 101 }, (_, index) => walkoutFrame(walkoutDuration(count) * index / 100, count)));
check('Bütün karelerde kamera saha sınırındadır; konum ve hareket sayıları sonludur', samples.every((f) => f.cameraX >= 0 && f.cameraY >= 0 && f.cameraX + f.viewWidth <= 640.00001 && f.cameraY + f.viewHeight <= 420.00001
  && [f.time, f.gate, f.zoom, f.cameraX, f.cameraY, ...f.players.flatMap((p) => [p.progress, p.opacity, p.x, p.y, p.scale, p.stride, p.bounce])].every(Number.isFinite)));
check('Her oyuncunun yürüyüş ilerlemesi zamanda geri gitmez', [0, 1, 5, 10].every((index) => samples.filter((f) => f.players.length === 11).every((f, i, all) => i === 0 || f.players[index].progress >= all[i - 1].players[index].progress)));
const selected = JSON.stringify(walkoutFrame(8_431, 11));
walkoutFrame(0, 11); walkoutFrame(duration, 11);
check('Aynı zamana dönmek aynı kapı, kamera ve oyuncu karesini üretir', selected === JSON.stringify(walkoutFrame(8_431, 11)));
console.log(`\nSAHAYA ÇIKIŞ ZAMAN ÇİZELGESİ: ${passed}/${passed + failed}`);
if (failed) process.exitCode = 1;
