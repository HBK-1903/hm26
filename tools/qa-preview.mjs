import { spawn } from 'node:child_process';
import { closeSync, mkdirSync, openSync, readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

/** Verify a reachable preview is serving this build, not another app/build. */
export async function checkQaPreviewBuild(root, origin, timeoutMs = 1200) {
  for (const [urlPath, localPath] of [['/', 'index.html'], ['/sw.js', 'sw.js']]) {
    let response;
    try { response = await fetch(new URL(urlPath, origin), { signal: AbortSignal.timeout(timeoutMs), cache: 'no-store' }); }
    catch (error) { return { ok: false, reachable: false, reason: `Preview unavailable: ${error.message}` }; }
    if (!response.ok) return { ok: false, reachable: true, reason: `${urlPath}: HTTP ${response.status}` };
    try {
      const expected = await readFile(join(root, 'dist', localPath));
      const actual = Buffer.from(await response.arrayBuffer());
      if (!actual.equals(expected)) return { ok: false, reachable: true, reason: `${urlPath} differs from dist/${localPath}` };
    } catch (error) { return { ok: false, reachable: true, reason: `${urlPath}: ${error.message}` }; }
  }
  return { ok: true, reachable: true, reason: '' };
}

/** Start Vite directly, so the runner owns the actual listening process. */
/** Önizleme sunucusunun log dosyası; zaman aşımı veya tarayıcı hatasında son satırları raporlamak için. */
export function qaPreviewLogPath(root) {
  return join(root, '_shots', 'qa-preview.log');
}

export function startQaPreview(root, port = 4173) {
  // Log dosyasına yönlendirilir (sessiz değil); başarısız bir aşamada son satırlar rapora eklenir.
  const logPath = qaPreviewLogPath(root);
  mkdirSync(dirname(logPath), { recursive: true });
  const logFd = openSync(logPath, 'w');
  const child = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--host', '0.0.0.0', '--port', String(port), '--strictPort'], {
    cwd: root,
    stdio: ['ignore', logFd, logFd],
  });
  child.once('exit', () => { try { closeSync(logFd); } catch { /* yoksay */ } });
  return child;
}

/** Log dosyasının son n satırı (yoksa boş metin). */
export function readQaPreviewLogTail(root, lines = 60) {
  try {
    return readFileSync(qaPreviewLogPath(root), 'utf8').split('\n').slice(-lines).join('\n').trim();
  } catch {
    return '';
  }
}

/** Stop only the server we started, and wait until its port is released. */
export async function stopQaPreview(child, timeoutMs = 3000) {
  if (!child?.pid || child.exitCode !== null || child.signalCode !== null) return;
  await new Promise((resolve) => {
    const finish = () => { clearTimeout(timer); resolve(); };
    child.once('exit', finish);
    const timer = setTimeout(() => child.kill('SIGKILL'), timeoutMs);
    if (!child.kill('SIGTERM')) {
      child.removeListener('exit', finish);
      finish();
    }
  });
}
