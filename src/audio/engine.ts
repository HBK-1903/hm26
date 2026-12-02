// HM26 ses motoru: prosedürel efektler ve yerel, CC0 tribün tepkileri.
// Ağ servisi gerektirmez; kayıtlar service worker ile çevrimdışı kullanılabilir.

export type SfxKind = 'goal' | 'whistle-start' | 'whistle-end' | 'whistle-half' | 'card' | 'var' | 'save' | 'woodwork' | 'click' | 'celebrate' | 'heartbreak' | 'ui-toggle' | 'nudge';
type CrowdReaction = 'goal' | 'chance' | 'applause';
type CrowdSample = CrowdReaction | 'bed';
const CROWD_SAMPLES: Record<CrowdSample, { path: string; level: number }> = {
  bed: { path: '/assets/match/atmosphere/stadium-bed.wav', level: 0.55 },
  goal: { path: '/assets/match/atmosphere/crowd_roar_1.wav', level: 0.65 },
  chance: { path: '/assets/match/atmosphere/crowd_ooh_1.wav', level: 0.45 },
  applause: { path: '/assets/match/atmosphere/crowd_applause_1.wav', level: 0.5 },
};
const volume = (value: number): number => Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0;

export interface AudioPrefs {
  master: number;   // 0-1
  crowd: number;    // 0-1
  fx: number;       // 0-1
  music: number;    // 0-1 (ana menü ambient)
}

const DEFAULT_PREFS: AudioPrefs = { master: 0.8, crowd: 0.7, fx: 0.9, music: 0.45 };

class AudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private crowdGain: GainNode | null = null;
  private crowdSource: AudioBufferSourceNode | null = null;
  private crowdIntensity = 0.25;   // dinamik tribün yoğunluğu (§15.2)
  private crowdTimer: number | null = null;
  private crowdPulseUntil = 0;
  private bedSource: AudioBufferSourceNode | null = null;
  private bedGain: GainNode | null = null;
  private audienceGain: GainNode | null = null;
  private audienceBuffers = new Map<CrowdSample, AudioBuffer>();
  private audienceLoading = new Map<CrowdSample, Promise<void>>();
  private audienceSources = new Map<AudioBufferSourceNode, { kind: CrowdReaction; gain: GainNode }>();
  private lastChanceAt = -Infinity;
  private prefs: AudioPrefs = { ...DEFAULT_PREFS };
  private unlocked = false;

  init(prefs?: Partial<AudioPrefs>) {
    this.prefs = { ...DEFAULT_PREFS, ...prefs };
  }

  setPrefs(p: Partial<AudioPrefs>) {
    this.prefs = { ...this.prefs, ...p };
    if (this.masterGain && this.ctx) this.masterGain.gain.setValueAtTime(volume(this.prefs.master), this.ctx.currentTime);
    if (this.ctx && this.audienceGain) this.audienceGain.gain.setValueAtTime(volume(this.prefs.crowd) * 0.4, this.ctx.currentTime);
    if (this.ctx && p.crowd !== undefined) {
      const t = this.ctx.currentTime, crowd = volume(this.prefs.crowd);
      if (this.crowdGain) {
        this.crowdGain.gain.cancelScheduledValues(t);
        this.crowdGain.gain.setValueAtTime(this.crowdIntensity * crowd * 0.22, t);
      }
      if (this.bedGain) {
        this.bedGain.gain.cancelScheduledValues(t);
        this.bedGain.gain.setValueAtTime(this.crowdIntensity * crowd * CROWD_SAMPLES.bed.level, t);
      }
      this.crowdPulseUntil = 0;
    }
    if (p.master !== undefined && volume(p.master) <= 0) this.stopAudience();
    if (p.crowd !== undefined) {
      if (volume(p.crowd) <= 0) { this.stopAudience(); this.stopStadiumBed(); }
      else if (this.ctx) { this.prepareAtmosphere(); this.startStadiumBed(); }
    }
  }

  /** Etkin kanal ayarları: localStorage kullanılamasa da geçerli kullanıcı tercihini döndürür. */
  getPrefs(): AudioPrefs { return { ...this.prefs }; }

  /** Call on user interaction: iOS can interrupt an already-unlocked context
   * after a phone call, app switch or screen lock. Do not recreate its graph. */
  unlock() {
    if (this.unlocked && this.ctx) {
      if (this.ctx.state === 'suspended' || (this.ctx.state as string) === 'interrupted') {
        void this.ctx.resume().catch(() => { /* a later user gesture may resume it */ });
      }
      return;
    }
    try {
      const Ctx = (window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext }).AudioContext
        ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return;
      this.ctx = new Ctx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = volume(this.prefs.master);
      this.masterGain.connect(this.ctx.destination);
      if (this.ctx.state === 'suspended' || (this.ctx.state as string) === 'interrupted') {
        void this.ctx.resume().catch(() => { /* wait for another user gesture */ });
      }
      this.unlocked = true;
    } catch { /* sessiz düş */ }
  }

  private out(gain = 1): GainNode | null {
    if (!this.ctx || !this.masterGain) return null;
    const g = this.ctx.createGain();
    g.gain.value = gain;
    g.connect(this.masterGain);
    return g;
  }

  /** Yerel kayıtları önceden çöz. Bir olay sırasında henüz hazır değillerse
   * geç/yanlış zamanda çalmak yerine mevcut sentez sessizce devam eder. */
  prepareAtmosphere() {
    const ctx = this.ctx;
    if (!ctx || !this.masterGain || volume(this.prefs.crowd) <= 0 || typeof fetch !== 'function') return;
    if (!this.audienceGain) {
      this.audienceGain = ctx.createGain();
      this.audienceGain.gain.value = volume(this.prefs.crowd) * 0.4;
      this.audienceGain.connect(this.masterGain);
    }
    for (const kind of Object.keys(CROWD_SAMPLES) as CrowdSample[]) {
      if (this.audienceBuffers.has(kind) || this.audienceLoading.has(kind)) continue;
      const loading = fetch(CROWD_SAMPLES[kind].path)
        .then((response) => { if (!response.ok) throw new Error('Atmosfer kaydı kullanılamıyor'); return response.arrayBuffer(); })
        .then((bytes) => ctx.decodeAudioData(bytes))
        .then((buffer) => {
          if (this.ctx !== ctx) return;
          this.audienceBuffers.set(kind, buffer);
          // Only the continuous bed may start on load; a goal/ooh must never
          // play late after its event or after a scene has already closed.
          if (kind === 'bed') this.startStadiumBed();
        })
        .catch(() => { /* Eski prosedürel atmosfer güvenli yedektir. */ })
        .finally(() => this.audienceLoading.delete(kind));
      this.audienceLoading.set(kind, loading);
    }
  }

  private startStadiumBed() {
    const ctx = this.ctx, buffer = this.audienceBuffers.get('bed');
    if (!ctx || !this.masterGain || !this.crowdSource || this.bedSource || !buffer || volume(this.prefs.crowd) <= 0) return;
    const source = ctx.createBufferSource(), gain = ctx.createGain();
    source.buffer = buffer; source.loop = true;
    gain.gain.value = this.crowdIntensity * volume(this.prefs.crowd) * CROWD_SAMPLES.bed.level;
    source.connect(gain); gain.connect(this.masterGain);
    this.bedSource = source; this.bedGain = gain;
    source.onended = () => {
      if (this.bedSource === source) { this.bedSource = null; this.bedGain = null; }
      source.disconnect(); gain.disconnect();
    };
    try { source.start(); } catch { this.stopStadiumBed(); }
  }

  private stopStadiumBed() {
    const source = this.bedSource, gain = this.bedGain;
    this.bedSource = null; this.bedGain = null;
    if (source) {
      source.onended = null;
      try { source.stop(); } catch { /* kaynak zaten durmuş olabilir */ }
      source.disconnect();
    }
    gain?.disconnect();
  }

  private stopAudience() {
    for (const [source, { gain }] of this.audienceSources) {
      source.onended = null;
      try { source.stop(); source.disconnect(); gain.disconnect(); } catch { /* kaynak zaten durmuş olabilir */ }
    }
    this.audienceSources.clear();
  }

  /** Yalnız sunulmuş olayda çalınır; ayarlar kapalıysa veya kayıt hazır
   * değilse yeni istek/ertelemeli ses yoktur. Sık pozisyonlar üst üste binmez. */
  playCrowdReaction(kind: CrowdReaction) {
    const ctx = this.ctx, buffer = this.audienceBuffers.get(kind);
    if (!ctx || !this.audienceGain || !buffer || volume(this.prefs.master) <= 0 || volume(this.prefs.crowd) <= 0) return;
    if (kind === 'chance' && (ctx.currentTime - this.lastChanceAt < 4
      || [...this.audienceSources.values()].some((source) => source.kind !== 'chance'))) return;
    if (kind !== 'chance') this.stopAudience();
    const source = ctx.createBufferSource(), gain = ctx.createGain();
    source.buffer = buffer;
    gain.gain.value = CROWD_SAMPLES[kind].level;
    source.connect(gain); gain.connect(this.audienceGain);
    this.audienceSources.set(source, { kind, gain });
    source.onended = () => { this.audienceSources.delete(source); source.disconnect(); gain.disconnect(); };
    try {
      source.start();
      if (kind === 'chance') this.lastChanceAt = ctx.currentTime;
    } catch {
      this.audienceSources.delete(source); source.disconnect(); gain.disconnect();
    }
  }

  // ——— Tribün (§15.2: skor/dakika/bağlama göre dinamik) ————————————
  startCrowd(derby = false) {
    if (!this.ctx || !this.masterGain) return;
    this.prepareAtmosphere();
    if (this.crowdSource) return;
    this.crowdIntensity = derby ? 0.45 : 0.3;
    // Gürültü + bandpass: tribün gürültüsü
    const buf = this.ctx.createBuffer(1, this.ctx.sampleRate * 2, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * 0.5;
    const src = this.ctx.createBufferSource();
    src.buffer = buf; src.loop = true;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass'; filter.frequency.value = 500; filter.Q.value = 0.6;
    this.crowdGain = this.ctx.createGain();
    this.crowdGain.gain.value = this.crowdIntensity * volume(this.prefs.crowd) * 0.25;
    src.connect(filter); filter.connect(this.crowdGain); this.crowdGain.connect(this.masterGain);
    src.start();
    this.crowdSource = src;
    this.startStadiumBed();
    this.crowdTimer = window.setInterval(() => {
      if (!this.crowdGain || !this.ctx || this.ctx.currentTime < this.crowdPulseUntil) return;
      const t = this.crowdIntensity * volume(this.prefs.crowd) * 0.22 * (0.85 + Math.random() * 0.3);
      this.crowdGain.gain.linearRampToValueAtTime(t, this.ctx.currentTime + 0.6);
    }, 700);
  }

  stopCrowd() {
    if (this.crowdTimer !== null) { clearInterval(this.crowdTimer); this.crowdTimer = null; }
    try { this.crowdSource?.stop(); this.crowdSource?.disconnect(); this.crowdGain?.disconnect(); } catch { /* noop */ }
    this.crowdSource = null;
    this.crowdGain = null;
    this.crowdIntensity = 0.25;
    this.crowdPulseUntil = 0;
    this.lastChanceAt = -Infinity;
    this.stopStadiumBed();
    this.stopAudience();
  }

  /** Tehlikeli atak/şut → tribün yükselir; gol → patlama; sonra sakinleşir */
  pulseCrowd(spike: number) {
    if (!this.ctx || !this.crowdGain) return;
    const t = this.ctx.currentTime, crowd = volume(this.prefs.crowd);
    const peak = (volume(spike) * 0.55 + 0.12) * crowd;
    this.crowdGain.gain.cancelScheduledValues(t);
    this.crowdGain.gain.setValueAtTime(this.crowdGain.gain.value, t);
    this.crowdGain.gain.linearRampToValueAtTime(peak, t + 0.18);
    this.crowdGain.gain.linearRampToValueAtTime(this.crowdIntensity * crowd * 0.24, t + 2.4);
    if (this.bedGain) {
      const base = this.crowdIntensity * crowd * CROWD_SAMPLES.bed.level;
      this.bedGain.gain.cancelScheduledValues(t);
      this.bedGain.gain.setValueAtTime(this.bedGain.gain.value, t);
      this.bedGain.gain.linearRampToValueAtTime(base + volume(spike) * 0.18 * crowd, t + 0.18);
      this.bedGain.gain.linearRampToValueAtTime(base, t + 2.4);
    }
    this.crowdPulseUntil = t + 2.4;
  }

  // ——— Efektler —————————————————————————————————————
  play(kind: SfxKind) {
    if (!this.ctx) return;
    // Tribün tepkisi ayrı kanaldır; efektler kapalı olsa bile tribün açıksa
    // çalışır. Gol/sakatlık gibi olaylar yalnız sunulduklarında tetiklenir.
    if (kind === 'goal') { this.pulseCrowd(1); this.playCrowdReaction('goal'); }
    if (kind === 'save') { this.pulseCrowd(0.55); this.playCrowdReaction('chance'); }
    if (kind === 'celebrate') { this.pulseCrowd(1); this.playCrowdReaction('applause'); }
    const fx = volume(this.prefs.fx);
    if (fx <= 0) return;
    const t = this.ctx.currentTime;

    switch (kind) {
      case 'goal': {
        const out = this.out(fx * 0.5); if (!out) return;
        const o1 = this.ctx.createOscillator(); o1.type = 'sine'; o1.frequency.setValueAtTime(523, t);
        o1.frequency.linearRampToValueAtTime(784, t + 0.12);
        const g1 = this.ctx.createGain(); g1.gain.setValueAtTime(0.4, t); g1.gain.exponentialRampToValueAtTime(0.001, t + 0.9);
        o1.connect(g1); g1.connect(out); o1.start(t); o1.stop(t + 0.95);
        const o2 = this.ctx.createOscillator(); o2.type = 'triangle'; o2.frequency.setValueAtTime(1046, t + 0.14);
        const g2 = this.ctx.createGain(); g2.gain.setValueAtTime(0.0001, t); g2.gain.linearRampToValueAtTime(0.3, t + 0.14); g2.gain.exponentialRampToValueAtTime(0.001, t + 0.8);
        o2.connect(g2); g2.connect(out); o2.start(t); o2.stop(t + 0.85);
        break;
      }
      case 'whistle-start': case 'whistle-end': case 'whistle-half': {
        const out = this.out(fx * 0.35); if (!out) return;
        const reps = kind === 'whistle-end' ? 3 : kind === 'whistle-half' ? 2 : 1;
        for (let i = 0; i < reps; i++) {
          const o = this.ctx.createOscillator(); o.type = 'square'; o.frequency.setValueAtTime(2400, t + i * 0.35);
          const g = this.ctx.createGain(); g.gain.setValueAtTime(0.14, t + i * 0.35); g.gain.exponentialRampToValueAtTime(0.001, t + i * 0.35 + 0.22);
          o.connect(g); g.connect(out); o.start(t + i * 0.35); o.stop(t + i * 0.35 + 0.25);
        }
        break;
      }
      case 'card': {
        const out = this.out(fx * 0.3); if (!out) return;
        const o = this.ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(1800, t); o.frequency.linearRampToValueAtTime(1500, t + 0.18);
        const g = this.ctx.createGain(); g.gain.setValueAtTime(0.12, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
        o.connect(g); g.connect(out); o.start(t); o.stop(t + 0.32);
        break;
      }
      case 'var': {
        const out = this.out(fx * 0.25); if (!out) return;
        const o = this.ctx.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(660, t);
        const g = this.ctx.createGain(); g.gain.setValueAtTime(0.15, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
        o.connect(g); g.connect(out); o.start(t); o.stop(t + 0.55);
        break;
      }
      case 'save': {
        // Crowd reaction was handled independently of the effects channel.
        break;
      }
      case 'woodwork': {
        const out = this.out(fx * 0.38); if (!out) return;
        const o = this.ctx.createOscillator(); o.type = 'triangle'; o.frequency.setValueAtTime(760, t); o.frequency.exponentialRampToValueAtTime(175, t + 0.22);
        const g = this.ctx.createGain(); g.gain.setValueAtTime(0.22, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.42);
        o.connect(g); g.connect(out); o.start(t); o.stop(t + 0.44);
        break;
      }
      case 'celebrate': {  // kupa/sezon başarısı — arpej
        const out = this.out(fx * 0.4); if (!out) return;
        const seq = [523, 659, 784, 1046, 1318];
        seq.forEach((f, i) => {
          const o = this.ctx!.createOscillator(); o.type = 'triangle'; o.frequency.setValueAtTime(f, t + i * 0.11);
          const g = this.ctx!.createGain(); g.gain.setValueAtTime(0.22, t + i * 0.11); g.gain.exponentialRampToValueAtTime(0.001, t + i * 0.11 + 0.5);
          o.connect(g); g.connect(out); o.start(t + i * 0.11); o.stop(t + i * 0.11 + 0.55);
        });
        break;
      }
      case 'heartbreak': {
        const out = this.out(fx * 0.35); if (!out) return;
        const seq = [392, 349, 311, 261];
        seq.forEach((f, i) => {
          const o = this.ctx!.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(f, t + i * 0.16);
          const g = this.ctx!.createGain(); g.gain.setValueAtTime(0.2, t + i * 0.16); g.gain.exponentialRampToValueAtTime(0.001, t + i * 0.16 + 0.45);
          o.connect(g); g.connect(out); o.start(t + i * 0.16); o.stop(t + i * 0.16 + 0.5);
        });
        break;
      }
      case 'click': {
        const out = this.out(fx * 0.15); if (!out) return;
        const o = this.ctx.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(880, t);
        const g = this.ctx.createGain(); g.gain.setValueAtTime(0.1, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.07);
        o.connect(g); g.connect(out); o.start(t); o.stop(t + 0.08);
        break;
      }
      case 'ui-toggle': {
        const out = this.out(fx * 0.18); if (!out) return;
        const o = this.ctx.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(660, t); o.frequency.linearRampToValueAtTime(990, t + 0.06);
        const g = this.ctx.createGain(); g.gain.setValueAtTime(0.12, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
        o.connect(g); g.connect(out); o.start(t); o.stop(t + 0.13);
        break;
      }
      case 'nudge': {
        const out = this.out(fx * 0.2); if (!out) return;
        const o = this.ctx.createOscillator(); o.type = 'triangle'; o.frequency.setValueAtTime(440, t); o.frequency.linearRampToValueAtTime(550, t + 0.1);
        const g = this.ctx.createGain(); g.gain.setValueAtTime(0.14, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
        o.connect(g); g.connect(out); o.start(t); o.stop(t + 0.24);
        break;
      }
    }
  }
}

export const audio = new AudioEngine();
