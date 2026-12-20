import { commandFor, type Action, type Result } from '../game/actions';
import type { Game } from '../game/game';

export type AppId = 'terminal' | 'mail' | 'jobs' | 'map' | 'market' | 'wallet' | 'files' | 'monitor' | 'trace' | 'vesper';
export const APP_INFO: Record<AppId, { title: string; icon: string; w: number; h: number; key?: string }> = {
  terminal: { title: 'Terminal', icon: '>_', w: 760, h: 480, key: 'Alt+Enter' },
  mail: { title: 'Mail', icon: '@', w: 720, h: 440, key: 'Alt+M' },
  jobs: { title: 'Job board', icon: '#', w: 780, h: 460, key: 'Alt+J' },
  map: { title: 'Network map', icon: '%', w: 720, h: 460, key: 'Alt+N' },
  market: { title: 'Market', icon: '$', w: 720, h: 520, key: 'Alt+B' },
  wallet: { title: 'Wallet', icon: '=', w: 460, h: 400 },
  files: { title: 'Files', icon: '/', w: 640, h: 420 },
  monitor: { title: 'System monitor', icon: '~', w: 440, h: 460 },
  trace: { title: 'Trace monitor', icon: '!', w: 400, h: 260 },
  vesper: { title: 'vesper', icon: '*', w: 400, h: 400 },
};

export interface Win { id: number; app: AppId; x: number; y: number; w: number; h: number; z: number; min: boolean; max: boolean }

/** Window manager and other screen-only state. None of this is part of the save. */
export class Desktop {
  wins: Win[] = [];
  focused = 0;
  toasts: { id: number; level: string; text: string }[] = [];
  /** Last GUI action per app, shown as its terminal equivalent. */
  last: Partial<Record<AppId, { cmd: string; text: string; ok: boolean }>> = {};
  width = 1280;
  height = 700;
  private next = 1;
  private top = 1;
  private listeners = new Set<() => void>();

  constructor(readonly game: Game) {}
  subscribe(f: () => void) { this.listeners.add(f); return () => { this.listeners.delete(f); }; }
  changed() { for (const l of this.listeners) l(); }

  open(app: AppId, at?: Partial<Win>): Win {
    const old = app !== 'terminal' && this.wins.find((w) => w.app === app);
    if (old) { this.focus(old.id); return old; }
    const info = APP_INFO[app], n = this.next++, w = Math.min(info.w, this.width - 16), h = Math.min(info.h, this.height - 16);
    const win: Win = { id: n, app, w, h, x: Math.max(8, (this.width - w) / 2 + ((n * 28) % 140) - 70), y: Math.max(8, (this.height - h) / 2 + ((n * 24) % 96) - 48), z: 0, min: false, max: false, ...at };
    this.wins.push(win);
    this.clamp(win);
    this.focus(n);
    return win;
  }
  focus(id: number) {
    const w = this.wins.find((x) => x.id === id);
    if (!w) return;
    w.min = false;
    if (this.focused !== id || w.z !== this.top) w.z = ++this.top;
    this.focused = id;
    this.changed();
  }
  private focusTop() {
    const t = this.wins.filter((w) => !w.min).sort((a, b) => b.z - a.z)[0];
    this.focused = t?.id ?? 0;
    this.changed();
  }
  close(id: number) { this.wins = this.wins.filter((w) => w.id !== id); this.focusTop(); }
  minimize(id: number) { const w = this.wins.find((x) => x.id === id); if (w) { w.min = true; this.focusTop(); } }
  maximize(id: number) { const w = this.wins.find((x) => x.id === id); if (w) { w.max = !w.max; this.focus(id); } }
  cycle(step: number) {
    const ids = this.wins.map((w) => w.id).sort((a, b) => a - b);
    if (ids.length) this.focus(ids[(ids.indexOf(this.focused) + step + ids.length) % ids.length]!);
  }
  move(id: number, p: Partial<Win>) { const w = this.wins.find((x) => x.id === id); if (w) { Object.assign(w, p); this.clamp(w); this.changed(); } }
  private clamp(w: Win) {
    w.w = Math.max(280, Math.min(w.w, this.width));
    w.h = Math.max(160, Math.min(w.h, this.height));
    w.x = Math.min(Math.max(w.x, 80 - w.w), this.width - 80);
    w.y = Math.min(Math.max(w.y, 0), Math.max(0, this.height - 40));
  }
  resize(width: number, height: number) {
    this.width = width;
    this.height = height;
    for (const w of this.wins) { w.x = Math.max(0, Math.min(w.x, width - Math.min(w.w, width))); w.y = Math.max(0, Math.min(w.y, height - Math.min(w.h, height))); this.clamp(w); }
    this.changed();
  }
  /** Arrange everything visible: the focused window on the left, the rest stacked on the right. */
  tile() {
    const vis = this.wins.filter((w) => !w.min).sort((a, b) => Number(b.id === this.focused) - Number(a.id === this.focused) || a.id - b.id);
    const g = 8, W = this.width, H = this.height, mainW = vis.length > 1 ? Math.round(W * 0.6) : W;
    vis.forEach((w, i) => {
      w.max = false;
      if (i === 0) Object.assign(w, { x: g, y: g, w: mainW - g * (vis.length > 1 ? 1.5 : 2), h: H - g * 2 });
      else { const n = vis.length - 1, h = (H - g) / n; Object.assign(w, { x: mainW + g / 2, y: g + (i - 1) * h, w: W - mainW - g * 1.5, h: h - g }); }
    });
    this.changed();
  }
  defaultLayout() {
    const g = 12, W = this.width, H = this.height, side = Math.min(420, Math.round(W * 0.34));
    const help = this.game.tutorialActive();
    if (W < 760) { if (help) this.open('vesper'); this.open('terminal', { x: 8, y: 8, w: W - 16, h: H - 16 }); return; }
    const topH = Math.round((H - g * 3) * (help ? 0.55 : 0.6));
    this.open(help ? 'vesper' : 'map', { x: W - side - g, y: g, w: side, h: topH });
    this.open('trace', { x: W - side - g, y: g * 2 + topH, w: side, h: H - topH - g * 3 });
    this.open('terminal', { x: g, y: g, w: W - side - g * 3, h: H - g * 2 });
  }

  toast(level: string, text: string) {
    const id = this.next++;
    this.toasts = [...this.toasts, { id, level, text }].slice(-4);
    this.changed();
    setTimeout(() => { this.toasts = this.toasts.filter((t) => t.id !== id); this.changed(); }, level === 'bad' ? 9000 : 5000);
  }
  /** Run a GUI action and remember which command would have done the same. */
  act(app: AppId, a: Action): Result {
    const r = this.game.dispatch(a);
    this.last[app] = { cmd: commandFor(a), ok: r.ok, text: a.type === 'mail.read' ? '' : r.text };
    this.changed();
    return r;
  }
  show(app: AppId, cmd: string) { this.last[app] = { cmd, ok: true, text: '' }; this.changed(); }
}
