/** The ceremony is presentation only: this clock never touches the match engine. */
export const WALKOUT_MAX_PLAYERS = 11;
export const WALKOUT_FIRST_STEP = 2_300;
export const WALKOUT_STAGGER = 760;
export const WALKOUT_WALK_TIME = 5_000;
const SETTLE_TIME = 1_700;

const clamp01 = (value: number) => Math.max(0, Math.min(1, value));
const smooth = (value: number) => { const n = clamp01(value); return n * n * (3 - 2 * n); };
const lerp = (from: number, to: number, amount: number) => from + (to - from) * amount;
const safeCount = (value: number) => Number.isFinite(value) ? Math.max(0, Math.min(WALKOUT_MAX_PLAYERS, Math.floor(value))) : 0;

export function walkoutDuration(playerCount: number): number {
  const count = safeCount(playerCount);
  return count ? WALKOUT_FIRST_STEP + (count - 1) * WALKOUT_STAGGER + WALKOUT_WALK_TIME + SETTLE_TIME : 4_000;
}

export interface WalkoutPlayerFrame {
  index: number;
  progress: number;
  opacity: number;
  x: number;
  y: number;
  scale: number;
  stride: number;
  bounce: number;
}

/** Pure frame calculation makes pause, seeking and reduced-motion frames stable. */
export function walkoutFrame(milliseconds: number, playerCount: number) {
  const count = safeCount(playerCount);
  const duration = walkoutDuration(count);
  const time = Number.isFinite(milliseconds) ? Math.max(0, Math.min(duration, milliseconds)) : 0;
  const gate = smooth((time - 350) / 1_550);
  const spacing = count > 1 ? Math.min(45, 450 / (count - 1)) : 0;
  const players: WalkoutPlayerFrame[] = Array.from({ length: count }, (_, index) => {
    const progress = clamp01((time - WALKOUT_FIRST_STEP - index * WALKOUT_STAGGER) / WALKOUT_WALK_TIME);
    const movement = smooth(progress);
    const walking = smooth(progress / .12) * smooth((1 - progress) / .18);
    const cycle = time / 145 + index * .8;
    return {
      index,
      progress,
      opacity: smooth(progress / .12),
      x: lerp(320, 320 + (index - (count - 1) / 2) * spacing, movement),
      y: lerp(257, 350, movement),
      scale: lerp(.67, .97, movement),
      stride: Math.sin(cycle) * 22 * walking,
      bounce: Math.abs(Math.sin(cycle)) * 2.4 * walking,
    };
  });
  const entered = players.filter((player) => player.progress > 0).length;
  const linedUp = players.filter((player) => player.progress >= 1).length;
  const phase = !count ? 'Sahaya çıkacak oyuncu yok'
    : gate < 1 ? 'Tünel kapıları açılıyor'
    : !entered ? 'Takım tünelde hazır'
    : linedUp === count ? 'Takım sahada dizildi' : 'Takım sahaya çıkıyor';
  const chapter = !count ? 0 : linedUp === count ? 2 : entered ? 1 : 0;

  // The camera begins near the tunnel and pulls back for the entire line.
  const pullBack = count ? smooth((time - 4_000) / Math.max(1, duration - 5_000)) : 1;
  const zoom = 1.25 - .25 * pullBack;
  const viewWidth = 640 / zoom, viewHeight = 420 / zoom;
  const cameraX = (640 - viewWidth) / 2;
  const cameraY = Math.max(0, Math.min(420 - viewHeight, 250 - viewHeight / 2));
  return { time, duration, progress: time / duration, gate, players, entered, linedUp, phase, chapter, zoom, cameraX, cameraY, viewWidth, viewHeight };
}
