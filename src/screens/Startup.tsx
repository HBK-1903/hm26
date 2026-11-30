// HM26 — UI/UX §5.1 Açılış + §5.2 Kariyer Yuvaları (Aşama 1: IndexedDB kalıcı slotlar)
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Btn, Card, Sheet, useToast } from '../components/ui/kit';
import { Crest } from '../components/assets/Crest';
import { clubById, clubByIdSafe } from '../data/clubs';
import { ERAS } from '../data/meta';
import { listSaves, readSave, deleteSave, exportSaveFile, parseImportFile, writeSave, exportFileName, SaveConflictError, SaveMeta } from '../store/persist';
import { SaveBlob } from '../store/persist';
import './splash.css';

export const Splash: React.FC<{ onContinue: () => void; onQuickContinue?: (slot: number) => void; quick?: { slot: number; label: string } | null }> = ({ onContinue, onQuickContinue, quick }) => {
  const canQuickContinue = !!quick && !!onQuickContinue;
  return (
    <div className="m26-splash" data-testid="splash-screen">
      {/* Static, decorative marks echo the native splash without covering controls. */}
      <svg className="m26-splash__ornament" viewBox="0 0 390 844" preserveAspectRatio="none" aria-hidden="true" focusable="false" fill="none">
        <defs>
          <linearGradient id="m26-splash-arc" x1="50" y1="412" x2="339" y2="412" gradientUnits="userSpaceOnUse">
            <stop stopColor="#b58e4b" stopOpacity=".12" /><stop offset=".26" stopColor="#cda95f" stopOpacity=".46" />
            <stop offset=".5" stopColor="#e0c384" stopOpacity=".62" /><stop offset=".74" stopColor="#cda95f" stopOpacity=".46" />
            <stop offset="1" stopColor="#b58e4b" stopOpacity=".12" />
          </linearGradient>
          <linearGradient id="m26-splash-inner-arc" x1="68" y1="292" x2="322" y2="292" gradientUnits="userSpaceOnUse">
            <stop stopColor="#cda95f" stopOpacity="0" /><stop offset=".5" stopColor="#d5b575" stopOpacity=".36" /><stop offset="1" stopColor="#cda95f" stopOpacity="0" />
          </linearGradient>
        </defs>
        <g stroke="#d0aa63" strokeWidth=".8" opacity=".52">
          <path d="M22 98V75h23 M368 98V75h-23" />
          <path d="M28 90V81h9 M362 90V81h-9" opacity=".5" />
          <g className="m26-splash__lower-corners">
            <path d="M22 795v23h23 M368 795v23h-23" />
            <path d="M28 803v9h9 M362 803v9h-9" opacity=".5" />
          </g>
        </g>
        <g className="m26-splash__arch">
          <path d="M52 407 C45 389 43 368 47 345 C57 258 116 209 195 209 C274 209 333 258 343 345 C347 368 345 389 338 407" stroke="url(#m26-splash-arc)" strokeWidth=".85" />
          <path d="M67 297 C91 248 136 226 195 226 C254 226 299 248 323 297" stroke="url(#m26-splash-inner-arc)" strokeWidth=".7" />
          <g stroke="#cba45b" strokeWidth=".8" opacity=".54">
            <path d="M89 252l4 3 M79 269l5 2 M71 288l5 1 M301 252l-4 3 M311 269l-5 2 M319 288l-5 1" />
            <path d="M51 337h7 M50 346h4 M339 337h-7 M340 346h-4" />
          </g>
          <g fill="#d2ae6d">
            <path d="M195 192l1.4 4.5 4.5 1.4-4.5 1.4-1.4 4.5-1.4-4.5-4.5-1.4 4.5-1.4z" opacity=".76" />
            <path d="M85 206l.9 2.9 2.9.9-2.9.9-.9 2.9-.9-2.9-2.9-.9 2.9-.9z" opacity=".39" />
            <path d="M305 206l.9 2.9 2.9.9-2.9.9-.9 2.9-.9-2.9-2.9-.9 2.9-.9z" opacity=".39" />
            <circle cx="109" cy="184" r=".8" opacity=".36" /><circle cx="281" cy="184" r=".8" opacity=".36" />
            <circle cx="126" cy="260" r=".75" opacity=".36" /><circle cx="264" cy="260" r=".75" opacity=".36" />
            <circle cx="51" cy="375" r="1.1" opacity=".45" /><circle cx="339" cy="375" r="1.1" opacity=".45" />
          </g>
        </g>
      </svg>
      <div className="m26-splash__layout">
        <div className="m26-splash__brand-area">
          <div className="m26-splash__brand">
            <img
              className="m26-splash__logo" src="/assets/brand/HM26_Seffaf.webp" alt="" draggable={false}
              onError={(event) => { if (!event.currentTarget.src.endsWith('/icon-transparent.svg')) event.currentTarget.src = '/icon-transparent.svg'; }}
            />
            <span className="m26-splash__rule" aria-hidden="true" />
            <h1 className="m26-splash__tagline"><span className="sr-only">HM26 — </span>Türk Futbol Menajerlik Oyunu</h1>
          </div>
        </div>
        <div className="m26-splash-actions m26-splash__actions">
          {canQuickContinue && (
            <>
              <div className="m26-splash__career">
                <p className="m26-splash__eyebrow">Son Kariyer</p>
                <p className="m26-splash__career-name">{quick.label}</p>
              </div>
              <button type="button" className="m26-splash__button m26-splash__button--primary" aria-label={`Devam Et — ${quick.label}`} onClick={() => onQuickContinue(quick.slot)}>
                Devam Et <span className="m26-splash__arrow" aria-hidden="true">→</span>
              </button>
            </>
          )}
          <button type="button" className={`m26-splash__button ${canQuickContinue ? 'm26-splash__button--secondary' : 'm26-splash__button--primary'}`} onClick={onContinue}>
            {canQuickContinue ? 'Kayıt Yuvaları' : 'Başla'} {!canQuickContinue && <span className="m26-splash__arrow" aria-hidden="true">→</span>}
          </button>
        </div>
      </div>
    </div>
  );
};

// ─────────────────────────────────────────────
// Kariyer Yuvaları — §5.2 birebir: liste, 3 slot, yeni başlatma, silme ≤2 adım onay, dışa/içe aktarma (§5.17)
// ─────────────────────────────────────────────
export const CareerSlots: React.FC<{
  onNew: (slot: number) => void;
  onContinue: (slot: number, blob: SaveBlob, updatedAt?: number) => void;
  onBack: () => void;
}> = ({ onNew, onContinue, onBack }) => {
  const [saves, setSaves] = useState<SaveMeta[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [menuSlot, setMenuSlot] = useState<SaveMeta | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<SaveMeta | null>(null);
  const { show, ToastView } = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const importTarget = useRef<number>(1);

  const refresh = useCallback(async () => {
    setLoading(true);
    try { setSaves(await listSaves()); setLoadError(false); }
    catch { setLoadError(true); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);

  const continueSlot = async (slot: number) => {
    try {
      const r = await readSave(slot);
      if (!r) { show('Bu yuvada kayıt bulunamadı. Listeyi yenileyebilirsin.', 'warn'); return; }
      onContinue(slot, r.blob, Number.isFinite(r.meta.updatedAt) ? r.meta.updatedAt : undefined);
    } catch (error) {
      show(error instanceof Error && error.message ? `Kariyer açılamadı: ${error.message}` : 'Kariyer okunamadı. Lütfen tekrar dene.', 'warn');
    }
  };

  const doExport = async (slot: number) => {
    let url: string | undefined;
    try {
      const r = await readSave(slot);
      if (!r) { show('Dışa aktarılacak kayıt bulunamadı.', 'warn'); return; }
      const blob = exportSaveFile(r.blob, r.meta);
      url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = exportFileName(r.meta.clubName || clubById(r.blob.career.clubId).name, r.blob.career.day);
      a.click();
      show('Kariyer dosyası indirildi (tek dosya).', 'ok');
    } catch (error) {
      show(error instanceof Error && error.message ? `Dışa aktarılamadı: ${error.message}` : 'Kariyer dışa aktarılamadı. Tekrar dene.', 'warn');
    } finally { if (url) URL.revokeObjectURL(url); }
  };

  const doImport = async (file: File) => {
    try {
      const text = await file.text();
      const { blob } = parseImportFile(text);
      const target = importTarget.current;
      const existing = saves.find((s) => s.slot === target);
      if (existing) { show(`Yuva ${target} dolu — önce sil veya boş yuva seç.`, 'warn'); return; }
      blob.career = { ...blob.career, slot: target };
      await writeSave(blob, { onlyIfEmpty: true });
      show(`İçe aktarıldı → Yuva ${target}.`, 'ok');
      await refresh();
    } catch (e) {
      show(e instanceof Error ? e.message : 'Dosya okunamadı.', 'warn');
    }
  };

  const doDelete = async (meta: SaveMeta) => {
    if (deleting) return;
    setDeleting(true);
    try {
      await deleteSave(meta.slot, Number.isFinite(meta.updatedAt) ? meta.updatedAt : null);
      setConfirmDelete(null);
      show(`Yuva ${meta.slot} kalıcı olarak silindi.`, 'ok');
      await refresh();
    } catch (error) {
      if (error instanceof SaveConflictError) { setConfirmDelete(null); await refresh(); }
      show(error instanceof Error && error.message ? `Kariyer silinemedi: ${error.message}` : 'Kariyer silinemedi. Lütfen tekrar dene.', 'warn');
    } finally { setDeleting(false); }
  };

  const meta = (slot: number) => saves.find((s) => s.slot === slot);
  const clubNameOf = (m: SaveMeta) => m.clubName?.trim() || clubByIdSafe(m.clubId)?.name || 'Kulüp';

  return (
    <div className="h-full flex flex-col safe-t safe-b m26-safe-sides">
      <div className="px-5 pt-5 pb-3 flex items-center gap-3">
        <Btn variant="secondary" onClick={onBack} className="!px-3">←</Btn>
        <div className="flex-1">
          <h1 className="font-display text-2xl text-primary">Kariyerler</h1>
          <div className="text-muted text-[11px]">3 bağımsız yuva · kayıtlar yalnızca bu cihazda</div>
        </div>
      </div>
      <div className="flex-1 overflow-y-auto no-scrollbar px-5 pb-6 space-y-3">
        {loading && <p className="text-muted text-sm text-center pt-8">Kayıtlar okunuyor…</p>}
        {!loading && loadError && (
          <div role="alert" className="rounded-card border border-danger/50 bg-surface p-4 text-center">
            <p className="text-primary text-sm font-bold">Kayıtlar okunamadı.</p>
            <p className="text-secondary text-xs mt-2">Yuvaların dolu olup olmadığı şu anda bilinmiyor. Tarayıcı depolama iznini kontrol edip tekrar dene; bu işlem kayıtları silmez.</p>
            <Btn variant="secondary" className="w-full mt-3" onClick={() => void refresh()}>Tekrar Dene</Btn>
          </div>
        )}
        {!loading && !loadError && [1, 2, 3].map((slot) => {
          const m = meta(slot);
          if (!m) {
            const empty = (
              <Card key={slot} onClick={() => onNew(slot)} className="border-dashed border-line/80">
                <div className="flex items-center justify-center gap-2 py-3 text-secondary">
                  <span className="text-xl">＋</span><span className="font-bold text-sm">Yeni Kariyer — Yuva {slot}</span>
                </div>
              </Card>
            );
            return (
              <div key={slot}>
                {empty}
                <div className="mt-1.5 flex justify-end">
                  <button className="min-h-touch px-2 text-[11px] text-muted underline underline-offset-2"
                    onClick={() => { importTarget.current = slot; fileRef.current?.click(); }}>
                    Buraya dosya içe aktar
                  </button>
                </div>
              </div>
            );
          }
          const c = clubById(m.clubId);
          return (
            <Card key={slot} accent={c.color1}>
              <div className="flex items-center gap-3">
                <Crest club={c} size={46} />
                <div className="flex-1 min-w-0">
                  <div className="text-primary font-bold truncate">{clubNameOf(m)}</div>
                  <div className="text-secondary text-[12px] mt-0.5">{m.season} · {m.day}. Gün · {ERAS.find((e) => e.id === m.eraName)?.name ?? m.eraName} · KZP {m.kzp}</div>
                  <div className="text-muted text-[11px] mt-0.5">
                    {m.managerName} · Son kayıt: {new Date(m.updatedAt).toLocaleString('tr-TR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}
                  </div>
                </div>
                <button aria-label={`Yuva ${slot} yönet menüsü`} onClick={(e) => { e.stopPropagation(); setMenuSlot(m); }}
                  className="shrink-0 min-w-touch min-h-touch rounded-lg border border-line bg-surface text-secondary text-lg font-bold flex items-center justify-center">⋯</button>
              </div>
              <div className="mt-2.5 flex gap-2">
                <Btn variant="amber" className="flex-1 !min-h-[40px]" onClick={() => void continueSlot(slot)}>Devam Et</Btn>
                <button aria-label={`Yuva ${slot} kariyerini sil`} title="Kariyeri sil" onClick={(e) => { e.stopPropagation(); setConfirmDelete(m); }}
                  className="shrink-0 min-w-touch min-h-touch rounded-xl border border-danger/50 text-danger text-[15px] font-bold flex items-center justify-center bg-danger/5 active:scale-[0.96] transition-transform">🗑</button>
              </div>
            </Card>
          );
        })}
        <p className="text-[11px] text-muted leading-snug px-1">Her yuva kartında Devam Et / arşive taşımak için ⋯ menüsü (Dışa Aktar) / silmek için 🗑 (iki aşamalı onay) vardır. Dosya başka cihaza taşınabilir; aynı sürüm kuralı korunur.</p>
        <p className="text-[11px] text-secondary leading-snug px-1">iPhone: Safari ve Ana Ekran’a eklenen oyun ayrı kayıtlar kullanabilir. Kariyerini taşımak için önce eski ortamda dışa aktar, sonra burada boş yuvaya içe aktar.</p>
      </div>

      <input ref={fileRef} type="file" accept=".json,application/json" className="hidden"
        onChange={(e) => { const f = e.target.files?.[0]; if (f) void doImport(f); e.target.value = ''; }} />

      {/* Yönet menüsü */}
      <Sheet open={!!menuSlot} onClose={() => setMenuSlot(null)} title={menuSlot ? `Yuva ${menuSlot.slot} — ${clubNameOf(menuSlot)}` : ''}>
        {menuSlot && (
          <div className="space-y-2">
            <Btn variant="secondary" className="w-full justify-start" onClick={() => { void doExport(menuSlot.slot); setMenuSlot(null); }}>📤 Dışa Aktar — tek JSON dosyası</Btn>
            <Btn variant="secondary" className="w-full justify-start text-danger" onClick={() => { setConfirmDelete(menuSlot); setMenuSlot(null); }}>🗑 Kariyeri Sil</Btn>
            <Btn variant="secondary" className="w-full" onClick={() => setMenuSlot(null)}>Vazgeç</Btn>
          </div>
        )}
      </Sheet>

      {/* İki aşamalı silme onayı */}
      <Sheet open={!!confirmDelete} onClose={() => setConfirmDelete(null)} title="Silme Onayı (2/2)">
        {confirmDelete && (
          <div className="space-y-3">
            <p className="text-secondary text-sm leading-relaxed">
              <b className="text-primary">{clubNameOf(confirmDelete)}</b> kariyeri kalıcı silinecek. Bu işlem geri alınamaz; ihtiyaç varsa önce dışa aktar.
            </p>
            <Btn variant="danger" className="w-full" disabled={deleting} onClick={() => void doDelete(confirmDelete)}>{deleting ? 'Siliniyor…' : 'Evet, Kalıcı Olarak Sil'}</Btn>
            <Btn variant="secondary" className="w-full" onClick={() => setConfirmDelete(null)}>Vazgeç</Btn>
          </div>
        )}
      </Sheet>
      {ToastView}
    </div>
  );
};
