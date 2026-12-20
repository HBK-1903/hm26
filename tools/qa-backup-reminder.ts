// Yedek tazelik hatırlatıcısının saf karar mantığı (src/data/backupReminder.ts): ilk yedek eşiği,
// eski yedek, sezon değişimi, yedek yoksa sessiz başlangıç ve slot ayrımı.
import { BACKUP_FIRST_REMINDER_DAY, BACKUP_STALE_DAYS, backupReminder, readBackupMarker, writeBackupMarker, type BackupMarker } from '../src/data/backupReminder';

let passed = 0, failed = 0;
const check = (name: string, condition: boolean, detail = '') => {
  condition ? passed++ : failed++;
  console.log(`${condition ? '✅' : '❌'} ${name}${detail ? ` | ${detail}` : ''}`);
};

const marker = (over: Partial<BackupMarker> = {}): BackupMarker => ({ slot: 1, day: 10, seasonNo: 1, exportedAt: 0, ...over });

// Yedek yok
check('yedek yokken ilk iki hafta sessiz', backupReminder({ slot: 1, day: BACKUP_FIRST_REMINDER_DAY - 1, seasonNo: 1, marker: null }).due === false);
const never = backupReminder({ slot: 1, day: BACKUP_FIRST_REMINDER_DAY, seasonNo: 1, marker: null });
check('yedek yokken eşikten sonra hatırlatır', never.due && /henüz yedek dosyası yok/.test(never.text));

// Yeni yedek
check('yeni alınmış yedekte hatırlatma yok', backupReminder({ slot: 1, day: 12, seasonNo: 1, marker: marker({ day: 10 }) }).due === false);
check('eşiğin bir gün altında hatırlatma yok', backupReminder({ slot: 1, day: 10 + BACKUP_STALE_DAYS - 1, seasonNo: 1, marker: marker({ day: 10 }) }).due === false);

// Eski yedek
const stale = backupReminder({ slot: 1, day: 10 + BACKUP_STALE_DAYS, seasonNo: 1, marker: marker({ day: 10 }) });
check('eşikte eski yedek hatırlatır', stale.due && stale.text.includes(`${BACKUP_STALE_DAYS} gün önce`), stale.text);

// Sezon değişimi (gün farkı küçük olsa bile)
const season = backupReminder({ slot: 1, day: 12, seasonNo: 2, marker: marker({ day: 10, seasonNo: 1 }) });
check('sezon değişince hatırlatır', season.due && /Sezon değişti/.test(season.text));

// Slot ayrımı
check('başka slotun işareti yok sayılır', readBackupMarker(2, { getItem: () => JSON.stringify(marker({ slot: 1 })) }) === null);
check('bozuk işaret güvenle yok sayılır', readBackupMarker(1, { getItem: () => '{bozuk' }) === null);
check('işaret yazma ve okuma tutarlı', (() => {
  const store = new Map<string, string>();
  const fake = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); } };
  writeBackupMarker(marker({ slot: 3, day: 7 }), fake);
  return readBackupMarker(3, fake)?.day === 7;
})());
check('depolama hatası yazmayı çökertmez', (() => {
  try { writeBackupMarker(marker(), { setItem: () => { throw new Error('quota'); } }); return true; } catch { return false; }
})());

console.log(`\nBACKUP-REMINDER: ${passed}/${passed + failed}`);
if (failed) process.exitCode = 1;
