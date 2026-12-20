import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { execSync } from "node:child_process";

// Derleme kimliği: HM26_BUILD_ID verilirse o; yoksa kısa git karması (değişiklik varsa "+değişiklik").
// Makine saati güvenilir olmadığı için tarih eklenmez; git yoksa "yerel".
function buildIdentity(): string {
  const explicit = process.env.HM26_BUILD_ID?.trim();
  if (explicit) return explicit;
  const git = (cmd: string) => execSync(`git ${cmd}`, { stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
  try {
    const commit = git("rev-parse --short=7 HEAD") || "yerel";
    const dirty = git("status --porcelain").length > 0;
    return dirty ? `${commit}+değişiklik` : commit;
  } catch {
    return "yerel";
  }
}

export default defineConfig({
  define: {
    __HM26_BUILD__: JSON.stringify(buildIdentity()),
  },
  build: {
    target: "es2020",
    // Büyük chunk uyarısı bütçe betiğiyle (tools/qa-bundle-budget.mjs) ölçülür; Phaser chunk'ı canlı maçta yüklenir.
    chunkSizeWarningLimit: 1600,
    rollupOptions: {
      output: {
      },
    },
  },
  plugins: [react()],
  server: { host: "0.0.0.0", allowedHosts: true },
  preview: { host: "0.0.0.0", allowedHosts: true },
});
