// Isolated real-Chromium WebAudio check of the audio engine and local offline assets.
// A separately transformed copy of the engine is tested, not LiveMatch event timing,
// human perception, or a physical device. Playwright's headless output is muted.
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { transformWithEsbuild } from 'vite';
import { checkQaPreviewBuild } from './qa-preview.mjs';

const base = process.env.HM26_BASE_URL ?? 'http://127.0.0.1:4173';
const preview = await checkQaPreviewBuild(process.cwd(), base);
if (!preview.ok) throw new Error(`Güncel üretim önizlemesi gerekli: ${preview.reason}`);
const source = await readFile('src/audio/engine.ts', 'utf8');
const bundle = await transformWithEsbuild(source, 'src/audio/engine.ts', {
  loader: 'ts', format: 'iife', globalName: 'HM26AudioTest', target: 'es2020',
});
const executablePath = process.env.HM26_CHROMIUM;
const browser = await chromium.launch(executablePath ? { executablePath, headless: true, args: ['--no-sandbox', '--single-process', '--no-zygote', '--disable-dev-shm-usage'] } : {});
const context = await browser.newContext();
const page = await context.newPage();
let passed = 0, failed = 0;
const check = (name, ok, detail = '') => { ok ? passed++ : failed++; console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ` | ${detail}` : ''}`); };
const rms = () => {
  const samples = new Float32Array(window.__audioProbe.fftSize);
  window.__audioProbe.getFloatTimeDomainData(samples);
  return Math.sqrt(samples.reduce((sum, value) => sum + value * value, 0) / samples.length);
};
try {
  await page.goto(base, { waitUntil: 'networkidle' });
  await page.waitForFunction(() => !!navigator.serviceWorker?.controller, null, { timeout: 15000 });
  await context.setOffline(true);
  await page.addScriptTag({ content: bundle.code });
  await page.evaluate(() => {
    const button = document.createElement('button');
    button.id = 'qa-start-audio'; button.textContent = 'Ses testi';
    button.style.cssText = 'position:fixed;z-index:2147483647;top:0;left:0;width:100px;height:50px';
    button.onclick = () => {
      const engine = window.HM26AudioTest.audio;
      engine.init({ master: 1, crowd: 0.7, fx: 0, music: 0 });
      engine.unlock(); engine.startCrowd();
      const sink = engine.ctx.createGain(); sink.gain.value = 0; sink.connect(engine.ctx.destination);
      window.__audioProbe = engine.ctx.createAnalyser();
      window.__audioProbe.fftSize = 512;
      engine.masterGain.connect(window.__audioProbe); window.__audioProbe.connect(sink);
      window.__reactionProbe = engine.ctx.createAnalyser();
      window.__reactionProbe.fftSize = 512;
      engine.audienceGain.connect(window.__reactionProbe); window.__reactionProbe.connect(sink);
      window.__audioProbeSink = sink;
    };
    document.body.append(button);
  });
  await page.locator('#qa-start-audio').click();
  await page.waitForFunction(() => {
    const engine = window.HM26AudioTest.audio;
    return engine.ctx?.state === 'running' && engine.audienceBuffers.size === 4 && !!engine.bedSource;
  }, null, { timeout: 10000 });
  const state = await page.evaluate(() => {
    const engine = window.HM26AudioTest.audio;
    return { offline: !navigator.onLine && !!navigator.serviceWorker.controller, duration: engine.bedSource.buffer.duration, loop: engine.bedSource.loop };
  });
  check('Çevrimdışı gerçek WebAudio stadyum döngüsünü başlatır', state.offline && state.loop && state.duration > 10 && state.duration < 12, JSON.stringify(state));
  await page.evaluate(() => {
    const engine = window.HM26AudioTest.audio;
    window.__bedProbe = engine.ctx.createAnalyser(); window.__bedProbe.fftSize = 512;
    engine.bedGain.connect(window.__bedProbe); window.__bedProbe.connect(window.__audioProbeSink);
  });
  await page.waitForFunction(() => {
    const samples = new Float32Array(window.__bedProbe.fftSize); window.__bedProbe.getFloatTimeDomainData(samples);
    return samples.some((value) => Math.abs(value) > 0.000001);
  }, null, { timeout: 5000 });
  check('Stadyum kaydının kendi kanalı gerçek ses örnekleri üretir', true);
  await page.waitForFunction(rms, null, { timeout: 5000 });
  const activeRms = await page.evaluate(rms);
  check('Açık tribün grafiği gerçek sıfır olmayan ses örnekleri üretir', activeRms > 0.000001, String(activeRms));
  await page.evaluate(() => { const engine = window.HM26AudioTest.audio; engine.setPrefs({ crowd: 0 }); engine.pulseCrowd(1); engine.play('goal'); });
  await page.waitForFunction(() => {
    const samples = new Float32Array(window.__audioProbe.fftSize); window.__audioProbe.getFloatTimeDomainData(samples);
    return samples.every((value) => Math.abs(value) < 0.000001);
  }, null, { timeout: 5000 });
  const muted = await page.evaluate(() => {
    const engine = window.HM26AudioTest.audio;
    return { crowd: engine.crowdGain.gain.value, bed: !!engine.bedSource, reactions: engine.audienceSources.size };
  });
  check('Tribün sıfırken gerçek grafikte yükseliş/gol dahil ses yok', muted.crowd === 0 && !muted.bed && muted.reactions === 0, JSON.stringify(muted));
  await page.evaluate(() => { const engine = window.HM26AudioTest.audio; engine.setPrefs({ crowd: 0.7 }); engine.play('goal'); });
  const goal = await page.evaluate(() => {
    const engine = window.HM26AudioTest.audio;
    return { bed: !!engine.bedSource, clips: [...engine.audienceSources.keys()].map((source) => source.buffer.duration), fx: engine.getPrefs().fx };
  });
  check('Efekt kanalı sıfırken açık tribün gol kaydını başlatır', goal.bed && goal.fx === 0 && goal.clips.length === 1 && goal.clips[0] > 5, JSON.stringify(goal));
  await page.waitForFunction(() => {
    const samples = new Float32Array(window.__reactionProbe.fftSize); window.__reactionProbe.getFloatTimeDomainData(samples);
    return samples.some((value) => Math.abs(value) > 0.000001);
  }, null, { timeout: 5000 });
  check('Gol kaydının kendi kanalı gerçek ses örnekleri üretir', true);
  await page.evaluate(() => window.HM26AudioTest.audio.setPrefs({ master: 0 }));
  await page.waitForFunction(() => {
    const samples = new Float32Array(window.__audioProbe.fftSize); window.__audioProbe.getFloatTimeDomainData(samples);
    return samples.every((value) => Math.abs(value) < 0.000001);
  }, null, { timeout: 5000 });
  const masterMuted = await page.evaluate(() => {
    const engine = window.HM26AudioTest.audio;
    return { master: engine.masterGain.gain.value, bed: !!engine.bedSource, crowd: !!engine.crowdSource, reactions: engine.audienceSources.size };
  });
  check('Ana ses sıfırı, açık döngüye rağmen gerçek grafiği susturur', masterMuted.master === 0 && masterMuted.bed && masterMuted.crowd && masterMuted.reactions === 0, JSON.stringify(masterMuted));
  await page.evaluate(() => { const engine = window.HM26AudioTest.audio; engine.stopCrowd(); engine.setPrefs({ master: 1 }); });
  await page.waitForFunction(() => {
    const samples = new Float32Array(window.__audioProbe.fftSize); window.__audioProbe.getFloatTimeDomainData(samples);
    // setValueAtTime becomes observable when the audio rendering thread advances.
    return window.HM26AudioTest.audio.masterGain.gain.value === 1 && samples.every((value) => Math.abs(value) < 0.000001);
  }, null, { timeout: 5000 });
  const stopped = await page.evaluate(async () => {
    const engine = window.HM26AudioTest.audio;
    const result = { master: engine.masterGain.gain.value, bed: !!engine.bedSource, crowd: !!engine.crowdSource, reactions: engine.audienceSources.size };
    await engine.ctx.close(); return result;
  });
  check('Sahne sonu kaynakları kapatır; ana ses açılsa da çıkış sessiz kalır', stopped.master === 1 && !stopped.bed && !stopped.crowd && stopped.reactions === 0, JSON.stringify(stopped));
} catch (error) {
  failed++;
  console.error('❌ Gerçek WebAudio kontrolü:', error);
} finally { await browser.close(); }
console.log(`\nGERÇEK WEB AUDIO: ${passed}/${passed + failed}`);
if (failed) process.exitCode = 1;
