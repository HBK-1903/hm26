// Focused WebAudio graph/control test. No real audio device or browser is implied.
import { audio } from '../src/audio/engine';

class Param {
  value = 0;
  events: { kind: string; value: number; time: number }[] = [];
  setValueAtTime(value: number, time: number) { this.value = value; this.events.push({ kind: 'set', value, time }); return this; }
  linearRampToValueAtTime(value: number, time: number) { this.value = value; this.events.push({ kind: 'linear', value, time }); return this; }
  exponentialRampToValueAtTime(value: number, time: number) { this.value = value; this.events.push({ kind: 'exponential', value, time }); return this; }
  cancelScheduledValues(_time: number) { this.events = []; return this; }
}
class Node {
  connections: Node[] = [];
  disconnected = false;
  connect(to: Node) { this.connections.push(to); return to; }
  disconnect() { this.disconnected = true; }
}
class Gain extends Node { gain = new Param(); }
class Source extends Node {
  buffer: any; loop = false; onended: (() => void) | null = null; started = false; stopped = false;
  start() { this.started = true; }
  stop() { this.stopped = true; }
}
class Oscillator extends Node {
  type = 'sine'; frequency = new Param();
  start(_at?: number) {} stop(_at?: number) {}
}
class Filter extends Node { type = 'bandpass'; frequency = new Param(); Q = new Param(); }
class Context {
  static last: Context;
  state = 'running'; currentTime = 1; sampleRate = 100;
  destination = new Node(); sources: Source[] = []; oscillators: Oscillator[] = [];
  constructor() { Context.last = this; }
  createGain() { return new Gain(); }
  createBufferSource() { const source = new Source(); this.sources.push(source); return source; }
  createBuffer(_channels: number, length: number, _rate: number) {
    const data = new Float32Array(length); return { getChannelData: () => data };
  }
  createBiquadFilter() { return new Filter(); }
  createOscillator() { const oscillator = new Oscillator(); this.oscillators.push(oscillator); return oscillator; }
  decodeAudioData(bytes: ArrayBuffer) { return Promise.resolve({ path: new TextDecoder().decode(bytes) }); }
  resume() { return Promise.resolve(); }
}
const pending: { path: string; resolve: (response: any) => void }[] = [];
const previousWindow = (globalThis as any).window, previousFetch = globalThis.fetch;
(globalThis as any).window = { AudioContext: Context, setInterval: () => 42 };
(globalThis as any).fetch = (path: string) => new Promise((resolve) => { pending.push({ path, resolve }); });
let passed = 0, failed = 0;
const check = (name: string, condition: unknown, detail = '') => {
  condition ? passed++ : failed++;
  console.log(`${condition ? '✅' : '❌'} ${name}${detail ? ` | ${detail}` : ''}`);
};
const flushed = () => new Promise<void>((resolve) => setImmediate(resolve));
const sourcesFor = (path: string) => Context.last.sources.filter((source) => source.buffer?.path?.endsWith(path));

try {
  audio.init({ master: 1, crowd: 0, fx: 0, music: 0 });
  audio.unlock(); audio.startCrowd();
  audio.pulseCrowd(1); audio.play('goal');
  const zero = (audio as any).crowdGain as Gain;
  check('Tribün sıfırken yükleme veya sesli örnek yok; yükselme sabit ses eklemiyor',
    pending.length === 0 && zero.gain.value === 0 && zero.gain.events.every((event) => event.value === 0)
    && Context.last.sources.filter((source) => source.buffer?.path).length === 0);

  audio.setPrefs({ crowd: 1 });
  check('Yalnız dört uygulama içi tribün dosyası bir kez isteniyor', pending.length === 4
    && new Set(pending.map((entry) => entry.path)).size === 4
    && pending.every((entry) => entry.path.startsWith('/assets/match/atmosphere/')));
  audio.stopCrowd();
  for (const item of pending) item.resolve({ ok: true, arrayBuffer: async () => new TextEncoder().encode(item.path).buffer });
  await flushed();
  check('Geç çözülen stadyum döngüsü sahne kapandıktan sonra başlamıyor', sourcesFor('stadium-bed.wav').length === 0);

  audio.startCrowd();
  const bed = sourcesFor('stadium-bed.wav').at(-1);
  check('Gerçek stadyum kaydı yalnız maç açıkken döngüye girer; tekrar ağ yüklemesi yapmaz',
    !!bed?.started && bed.loop && pending.length === 4 && !!(audio as any).crowdSource);
  audio.play('goal');
  const goal = sourcesFor('crowd_roar_1.wav').at(-1);
  check('Gol tepkisi efektler kapalıyken bile açık tribün kanalında çalar', !!goal?.started
    && Context.last.oscillators.length === 0 && !!(audio as any).audienceGain);
  audio.setPrefs({ crowd: 0 });
  audio.pulseCrowd(1);
  const zeroAfterChange = (audio as any).crowdGain as Gain;
  const goalCount = sourcesFor('crowd_roar_1.wav').length;
  audio.play('goal');
  check('Tribün kapatılınca döngü ve mevcut tepki durur; sonraki gol sessiz kalır',
    bed?.stopped && goal?.stopped && zeroAfterChange.gain.value === 0
    && zeroAfterChange.gain.events.every((event) => event.value === 0) && sourcesFor('crowd_roar_1.wav').length === goalCount);

  audio.setPrefs({ crowd: 0.4 });
  const resumedBed = sourcesFor('stadium-bed.wav').at(-1), bedGain = (audio as any).bedGain as Gain;
  check('Tribün yeniden açılınca seviye tercihe bağlı ve döngü tek kez yeniden başlar',
    resumedBed !== bed && !!resumedBed?.started && Math.abs(bedGain.gain.value - 0.3 * 0.4 * 0.55) < 1e-8);
  audio.play('save'); audio.play('save');
  const chance = sourcesFor('crowd_ooh_1.wav');
  check('Kurtarış kaydı doğru kanalda çalar ve yakın tekrarlar üst üste binmez', chance.length === 1 && chance[0].started);
  audio.setPrefs({ master: 0 });
  const count = Context.last.sources.length;
  audio.play('goal'); audio.play('save');
  check('Ana ses sıfırken devam eden tepki durur ve yenisi başlamaz', chance[0].stopped
    && ((audio as any).masterGain as Gain).gain.value === 0 && Context.last.sources.length === count);
  audio.setPrefs({ master: 1 });
  audio.stopCrowd();
  check('Sahne sonu stadyum ve sentez döngüsünü serbest bırakır', !!resumedBed?.stopped && !(audio as any).bedSource
    && !(audio as any).crowdSource && (audio as any).audienceSources.size === 0);
} finally {
  audio.stopCrowd();
  (globalThis as any).window = previousWindow;
  globalThis.fetch = previousFetch;
}
console.log(`\nATMOSFER SES MOTORU: ${passed}/${passed + failed}`);
if (failed) process.exitCode = 1;
