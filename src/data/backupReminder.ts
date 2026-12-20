// HM26 — Yedek tazelik hatırlatıcısı (raporu P1 · "yedek tazelik hatırlatıcısı").
// Kayıt cihaz/tarayıcı yerel depolamasındadır; bulut eşitleme yoktur. Bu modül yalnızca "son dışa aktarma
// ne kadar eski?" sorusunu yanıtlar. Motor veya kayıt şeması değişmez; işaret yalnız localStorage'da tutulur.
// Tarayıcı, dosya indirmesinin diskte tamamlanıp tamamlanmadığını doğrulayamaz; metin bunu söyler.

/** Bu kadar oyun günü geçtiyse son yedek "eski" sayılır. */
export const BACKUP_STALE_DAYS = 21;
/** Hiç yedek alınmamışsa, kariyerin bu günden sonra hatırlatılır (ilk iki hafta sessiz). */
export const BACKUP_FIRST_REMINDER_DAY = 14;

export interface BackupMarker {
  slot: number;
  day: number;       // dışa aktarma anındaki kariyer günü
  seasonNo: number;  // dışa aktarma anındaki sezon
  exportedAt: number; // epoch ms (bilgi amaçlı)
}

export interface BackupReminder {
  due: boolean;
  /** Hatırlatma metni; due=false ise boş. */
  text: string;
}

const markerKey = (slot: number) => `m26_backup_marker_${slot}`;

export function readBackupMarker(slot: number, storage: Pick<Storage, 'getItem'> | null = typeof localStorage === 'undefined' ? null : localStorage): BackupMarker | null {
  try {
    const raw = storage?.getItem(markerKey(slot));
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<BackupMarker>;
    if (value.slot !== slot || !Number.isFinite(value.day) || !Number.isFinite(value.seasonNo)) return null;
    return value as BackupMarker;
  } catch {
    return null;
  }
}

export function writeBackupMarker(marker: BackupMarker, storage: Pick<Storage, 'setItem'> | null = typeof localStorage === 'undefined' ? null : localStorage): void {
  try { storage?.setItem(markerKey(marker.slot), JSON.stringify(marker)); } catch { /* depolama dolu/kapalıysa hatırlatıcı yalnız görünmez; kayıt etkilenmez */ }
}

/** Saf karar: son yedek işaretine göre hatırlatma gerekip gerekmediği ve metni. */
export function backupReminder(input: { slot: number; day: number; seasonNo: number; marker: BackupMarker | null }): BackupReminder {
  const { marker, day, seasonNo } = input;
  if (!marker) {
    if (day < BACKUP_FIRST_REMINDER_DAY) return { due: false, text: '' };
    return { due: true, text: 'Bu kariyerin henüz yedek dosyası yok. Cihaz verisi temizlenirse ilerleme kaybolabilir; Yedekleme ekranından bir dosya al.' };
  }
  const daysSince = Math.max(0, day - marker.day);
  if (seasonNo > marker.seasonNo) {
    return { due: true, text: 'Sezon değişti ve son yedek önceki sezondan kaldı. Yedekleme ekranından yeni bir dosya al.' };
  }
  if (daysSince >= BACKUP_STALE_DAYS) {
    return { due: true, text: `Son yedek dosyası ${daysSince} gün önce alındı. Yedekleme ekranından yeni bir dosya al.` };
  }
  return { due: false, text: '' };
}
