// Dışa/içe aktarma dosyası (P2.3 seçeneği b): meta bilgisi, derleme kimliği, boyut sınırı ve hata mesajları.
// Saf dosya katmanı; onay ekranı ve gerçek indirme için tools/e2e-first-career-flow.mjs kapsamına bakın.
import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { exportSaveFile, parseImportFile, MAX_IMPORT_CHARS, SAVE_VERSION } from '../src/store/persist';

const checks: string[] = [];
const ok = (cond: boolean, label: string) => { checks.push(`${cond ? '✅' : '❌'} ${label}`); if (!cond) process.exitCode = 1; };
const fixture = JSON.parse(readFileSync(new URL('./fixtures/save-v2-original.json', import.meta.url), 'utf8'));
const meta = { ...fixture.meta, updatedAt: Date.now() };

const withBuild = exportSaveFile(fixture.blob, meta, 'abc1234');
const withBuildText = await withBuild.text();
const parsed = parseImportFile(withBuildText);
ok(parsed.blob.career.clubId === fixture.blob.career.clubId, 'Dışa aktarılan dosya içe aktarılınca kulüp kimliği korunur');
ok(parsed.info.clubName === fixture.meta.clubName && parsed.info.managerName === fixture.meta.managerName, 'Onay bilgisi kulüp ve menajer adını dosyadan okur');
ok(parsed.info.day === fixture.blob.career.day, 'Onay bilgisi gün bilgisini taşır');
ok(parsed.info.appBuild === 'abc1234', 'Derleme kimliği dosyada kayıtlıdır ve geri okunur');
ok(typeof parsed.info.exportedAt === 'number' && parsed.info.exportedAt > 0, 'Dışa aktarma zamanı okunabilir');
ok(parsed.info.schemaVersion === SAVE_VERSION, 'Kayıt şeması sürümü onayda gösterilir');

// Eski dosya: derleme kimliği yok, bilgi yine de üretilir
const legacyPayload = JSON.parse(withBuildText);
delete legacyPayload.build;
const legacy = parseImportFile(JSON.stringify(legacyPayload));
ok(legacy.info.appBuild === null && legacy.info.clubName === fixture.meta.clubName, 'Derleme kimliği olmayan eski dosya kabul edilir ve bilinmiyor olarak işaretlenir');

// Eski marka biçimi (manager26-save) hâlâ kabul edilir
const rebrand = { ...legacyPayload, format: 'manager26-save' };
ok(parseImportFile(JSON.stringify(rebrand)).info.clubName === fixture.meta.clubName, 'manager26-save biçimi hâlâ içe aktarılır');

// Meta eksikse kulüp adı kayıttan türetilir
const noMeta = { ...legacyPayload, meta: undefined };
const fallback = parseImportFile(JSON.stringify(noMeta));
ok(fallback.info.clubName.length > 0 && fallback.info.managerName === fixture.blob.career.manager.name, 'Meta yoksa ad bilgileri kayıttan türetilir');

// Hata durumları
const expectThrow = (label: string, text: string, fragment: string) => {
  try { parseImportFile(text); ok(false, label); }
  catch (error) { ok(error instanceof Error && error.message.includes(fragment), label); }
};
expectThrow('Büyük dosya boyut sınırında reddedilir', 'x'.repeat(MAX_IMPORT_CHARS + 1), 'çok büyük');
expectThrow('Bozuk JSON okunamadı mesajı verir', '{bozuk', 'bozuk');
expectThrow('HM26 dışındaki dosya reddedilir', JSON.stringify({ format: 'baska' }), 'HM26 kariyer dosyası değil');
expectThrow('Daha yeni sürüm reddedilir', JSON.stringify({ ...legacyPayload, version: SAVE_VERSION + 1 }), 'Sürüm uyumsuz');
expectThrow('Eksik kayıt gövdesi mevcut kariyeri değiştirmeden reddedilir', JSON.stringify({ ...legacyPayload, blob: { version: 2 } }), 'mevcut kariyer değiştirilmedi');

console.log(checks.join('\n'));
console.log(`\n${checks.filter((c) => c.startsWith('✅')).length}/${checks.length} kontrol PASS`);
