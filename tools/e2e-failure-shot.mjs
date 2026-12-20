// Başarısız üretim E2E'leri için tanı artefaktı: son ekran görüntüsünü _shots/failures/ altına yazar.
// _shots/ .gitignore içindedir; test sonucunu değiştirmez ve yazılamazsa sessizce atlar.
import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

export async function saveFailureShot(page, name, failed) {
  if (!failed || !page) return null;
  try {
    const dir = resolve(process.cwd(), '_shots', 'failures');
    mkdirSync(dir, { recursive: true });
    const file = join(dir, `${name}.png`);
    await page.screenshot({ path: file, fullPage: true, timeout: 5000 });
    console.log(`[artefakt] ${file}`);
    return file;
  } catch {
    return null;
  }
}

// Playwright trace (ekran görüntüsü + DOM anlık görüntüleri). Yalnızca başarısızlıkta _shots/traces/ altına yazılır;
// geçen koşularda dosya üretilmez. Trace hatası testi asla bozmaz.
export async function startTrace(context) {
  try { await context.tracing.start({ screenshots: true, snapshots: true }); } catch { /* yoksay */ }
}

export async function stopTrace(context, name, failed) {
  try {
    if (failed) {
      const dir = resolve(process.cwd(), '_shots', 'traces');
      mkdirSync(dir, { recursive: true });
      const file = join(dir, `${name}.zip`);
      await context.tracing.stop({ path: file });
      console.log(`[artefakt] ${file}`);
    } else {
      await context.tracing.stop();
    }
  } catch { /* yoksay */ }
}
