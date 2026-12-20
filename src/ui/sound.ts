let ctx: AudioContext | null = null;
let muted = localStorage.getItem('root-muted') === '1';

export const isMuted = () => muted;
export function toggleMute() {
  muted = !muted;
  localStorage.setItem('root-muted', muted ? '1' : '0');
}
/** Browsers only allow audio after a click, so this runs from the start button. */
export function wakeAudio() { ctx ??= new AudioContext(); void ctx.resume(); }

function tone(freq: number, at: number, length: number, volume: number, type: OscillatorType = 'sine') {
  if (!ctx || muted) return;
  const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + at;
  o.type = type;
  o.frequency.value = freq;
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(volume, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + length);
  o.connect(g).connect(ctx.destination);
  o.start(t);
  o.stop(t + length);
}
export const sounds = {
  info: () => tone(660, 0, 0.12, 0.04),
  good: () => { tone(523, 0, 0.12, 0.05); tone(784, 0.1, 0.2, 0.05); },
  warn: () => tone(330, 0, 0.2, 0.05, 'triangle'),
  bad: () => { for (let i = 0; i < 3; i++) { tone(440, i * 0.22, 0.1, 0.06, 'square'); tone(330, i * 0.22 + 0.1, 0.1, 0.06, 'square'); } },
  /** Heartbeat during a trace. Pitch climbs as it closes in. */
  pulse: (closeness: number) => tone(90 + closeness * 160, 0, 0.12, 0.09, 'triangle'),
};
