import { FitAddon } from '@xterm/addon-fit';
import { Terminal } from '@xterm/xterm';
import '@xterm/xterm/css/xterm.css';
import { useEffect, useRef, useState } from 'preact/hooks';
import { THEME_DATA } from '../data/themes';
import { amber, cyan, dim, green, red, strip } from '../shell/ansi';
import { Shell } from '../shell/shell';
import { Interrupted, type ShellIO } from '../shell/types';
import type { AppId, Desktop } from './windows';

interface Edit { name: string; text: string; done: (text: string | null) => void }

const FONT = '"JetBrains Mono", "Cascadia Mono", "Fira Code", "DejaVu Sans Mono", Consolas, Menlo, monospace';
const xtermTheme = (name: string) => {
  const t = THEME_DATA[name] ?? THEME_DATA.dark!, a = t.ansi;
  return {
    background: t.bg, foreground: t.fg, cursor: t.accent, cursorAccent: t.bg, selectionBackground: t.accent + '55',
    brightRed: a.red, brightGreen: a.green, brightYellow: a.amber, brightBlue: a.blue, brightCyan: a.cyan, brightBlack: a.dim, brightWhite: t.fg, white: t.fg,
  };
};

/** Connects an xterm.js screen to a Shell: line editing, history, completion and prompts. */
class TerminalSession implements ShellIO {
  readonly term: Terminal;
  readonly shell: Shell;
  private fit = new FitAddon();
  private buf = '';
  private pos = 0;
  private promptText = '';
  /** Screen row of the cursor, counted from the first row of the prompt. */
  private row = 0;
  private hist = -1;
  private draft = '';
  private reader: { hidden: boolean; done: (s: string) => void; fail: (e: Error) => void } | null = null;
  private search: string | null = null;
  private queue: string[] = [];
  private column = 0;

  constructor(private desk: Desktop, private setEdit: (e: Edit | null) => void) {
    this.term = new Terminal({ fontFamily: FONT, fontSize: 14, lineHeight: 1.2, cursorBlink: true, scrollback: 3000, theme: xtermTheme(desk.game.w.theme), screenReaderMode: false });
    this.term.loadAddon(this.fit);
    this.shell = new Shell(desk.game, this);
    this.term.attachCustomKeyEventHandler((e) => {
      if (e.altKey) return false; // Window manager shortcuts.
      // Let the browser handle paste, and copy when something is selected.
      if (e.ctrlKey && e.code === 'KeyV') return false;
      if (e.ctrlKey && e.code === 'KeyC' && (e.shiftKey || this.term.hasSelection())) return false;
      if (e.ctrlKey && ['KeyR', 'KeyL', 'KeyU', 'KeyK', 'KeyW', 'KeyE', 'KeyA', 'KeyD'].includes(e.code)) e.preventDefault();
      return true;
    });
    this.term.onData((d) => this.input(d));
  }
  mount(el: HTMLElement) {
    this.term.open(el);
    this.resize();
    const { w } = this.desk.game;
    this.term.write(`${w.tutorial === 0 && w.history.length === 0 ? `${cyan('ROOT')} ${dim('rig online.')} Type ${green('hint')} when you are stuck, ${green('help')} for all commands.\r\n\r\n` : ''}`);
    this.prompt();
  }
  resize() {
    try { this.fit.fit(); } catch { return; }
  }
  theme(name: string) { this.term.options.theme = xtermTheme(name); }
  dispose() { this.shell.close(); this.reader = null; this.term.dispose(); }

  // ---- ShellIO ----
  write(text: string) {
    const plain = strip(text), last = Math.max(plain.lastIndexOf('\n'), plain.lastIndexOf('\r'));
    this.column = last < 0 ? this.column + plain.length : plain.length - last - 1;
    this.term.write(text.replace(/\r?\n/g, '\r\n'));
  }
  readLine(prompt: string, hidden: boolean): Promise<string> {
    return new Promise((done, fail) => {
      this.reader = { hidden, done, fail };
      this.start(prompt);
      this.drain();
    });
  }
  edit(name: string, text: string): Promise<string | null> {
    return new Promise((res) => this.setEdit({ name, text, done: (t) => { this.setEdit(null); this.term.focus(); res(t); } }));
  }
  clear() { this.term.write('\x1b[2J\x1b[3J\x1b[H'); this.column = 0; }
  openApp(app: string) { this.desk.open(app as AppId); }

  /** Print a desktop notification without breaking the line being typed. */
  notify(level: string, text: string) {
    const paint = { good: green, warn: amber, bad: red }[level] ?? cyan;
    const line = `${paint(level === 'bad' ? '!!' : '::')} ${text}\r\n`;
    if (this.editing) { this.erase(); this.term.write(line); this.redraw(); } else { this.term.write((this.column ? '\r\n' : '') + line); this.column = 0; }
  }

  // ---- line editor ----
  private get editing() { return !!this.reader || !this.shell.busy; }
  private start(prompt: string) {
    this.promptText = prompt;
    this.buf = '';
    this.pos = this.row = 0;
    this.hist = -1;
    this.search = null;
    this.redraw();
  }
  private prompt() {
    if (this.column) { this.term.write('\r\n'); this.column = 0; }
    this.start(this.shell.prompt());
  }
  private erase() { this.term.write(`${this.row ? `\x1b[${this.row}A` : ''}\r\x1b[J`); this.row = 0; }
  private redraw() {
    this.erase();
    const cols = this.term.cols || 80, hidden = this.reader?.hidden;
    const head = this.search !== null ? `${dim('(search)')} ${this.search}${dim(' : ')}` : this.promptText;
    const shown = hidden ? '' : this.buf, start = strip(head).length, end = start + shown.length, at = start + (hidden ? 0 : this.pos);
    this.term.write(head + shown + (end > 0 && end % cols === 0 ? '\r\n' : ''));
    const endRow = Math.floor(end / cols), atRow = Math.floor(at / cols);
    this.term.write(`${endRow > atRow ? `\x1b[${endRow - atRow}A` : ''}\r${at % cols ? `\x1b[${at % cols}C` : ''}`);
    this.row = atRow;
  }
  private set(text: string, pos = text.length) { this.buf = text; this.pos = pos; this.redraw(); }
  private finishLine() { this.pos = this.buf.length; this.redraw(); this.term.write('\r\n'); this.row = 0; this.column = 0; }

  private input(data: string) {
    // Split pasted text into keys, keeping escape sequences whole.
    for (const k of data.match(/\x1b\[[0-9;]*[A-Za-z~]|\x1bO[A-Z]|\r\n|[\s\S]/gu) ?? []) {
      if (k === '\x03') { this.queue = []; this.interrupt(); } else this.queue.push(k);
    }
    this.drain();
  }
  private drain() { while (this.queue.length && this.editing) this.key(this.queue.shift()!); }

  private interrupt() {
    if (!this.editing) { this.term.write('^C'); this.column = 2; this.shell.interrupt(); return; }
    this.search = null;
    this.redraw();
    this.term.write('^C\r\n');
    this.row = this.column = 0;
    const r = this.reader;
    this.reader = null;
    if (r) { r.fail(new Interrupted()); this.shell.interrupt(); } else this.prompt();
  }

  private key(k: string) {
    if (this.search !== null && this.searchKey(k)) return;
    const b = this.buf, p = this.pos;
    switch (k) {
      case '\r': case '\n': case '\r\n': return this.enter();
      case '\x7f': case '\b': if (p) this.set(b.slice(0, p - 1) + b.slice(p), p - 1); return;
      case '\x1b[3~': return this.set(b.slice(0, p) + b.slice(p + 1), p);
      case '\x1b[D': return this.set(b, Math.max(0, p - 1));
      case '\x1b[C': return this.set(b, Math.min(b.length, p + 1));
      case '\x1b[1;5D': return this.set(b, b.slice(0, p).replace(/\S+\s*$/, '').length);
      case '\x1b[1;5C': return this.set(b, p + (/^\s*\S+/.exec(b.slice(p))?.[0].length ?? 0));
      case '\x1b[H': case '\x1bOH': case '\x1b[1~': case '\x01': return this.set(b, 0);
      case '\x1b[F': case '\x1bOF': case '\x1b[4~': case '\x05': return this.set(b);
      case '\x15': return this.set(b.slice(p), 0);
      case '\x0b': return this.set(b.slice(0, p));
      case '\x17': { const left = b.slice(0, p).replace(/\S+\s*$/, ''); return this.set(left + b.slice(p), left.length); }
      case '\x0c': this.erase(); this.clear(); return this.redraw();
      case '\x04': if (!b && !this.reader) { this.buf = 'exit'; this.enter(); } return;
      case '\x12': if (!this.reader) { this.search = ''; this.redraw(); } return;
      case '\x1b[A': case '\x1bOA': return this.recall(1);
      case '\x1b[B': case '\x1bOB': return this.recall(-1);
      case '\t': if (!this.reader) this.tab(); return;
    }
    if (k < ' ' || k.startsWith('\x1b')) return;
    this.set(b.slice(0, p) + k + b.slice(p), p + k.length);
  }
  private recall(step: number) {
    const h = this.desk.game.w.history;
    if (this.reader) return;
    const to = Math.min(h.length - 1, this.hist + step);
    if (to < -1 || to === this.hist) return;
    if (this.hist === -1) this.draft = this.buf;
    this.hist = to;
    this.set(to === -1 ? this.draft : h[h.length - 1 - to]!);
  }
  private searchKey(k: string): boolean {
    if (k === '\x12' || k === '\x7f' || (k >= ' ' && !k.startsWith('\x1b'))) {
      const q = k === '\x7f' ? this.search!.slice(0, -1) : k === '\x12' ? this.search! : this.search! + k, h = this.desk.game.w.history;
      let from = h.length - 1;
      if (k === '\x12' && this.buf) from = h.lastIndexOf(this.buf) - 1;
      this.search = q;
      const hit = q ? h.slice(0, from + 1).reverse().find((l) => l.includes(q)) : undefined;
      this.set(hit ?? (k === '\x12' ? this.buf : ''));
      return true;
    }
    this.search = null;
    this.redraw();
    return false;
  }
  private tab() {
    const { from, options } = this.shell.complete(this.buf.slice(0, this.pos));
    if (!options.length) return;
    const word = this.buf.slice(from, this.pos);
    let common = options[0]!;
    for (const o of options) while (!o.startsWith(common)) common = common.slice(0, -1);
    if (options.length === 1 && !/[ /]$/.test(common)) common += ' ';
    if (common.length > word.length) { this.set(this.buf.slice(0, from) + common + this.buf.slice(this.pos), from + common.length); return; }
    if (options.length < 2) return;
    const { buf, pos } = this;
    this.finishLine();
    this.term.write(dim(options.slice(0, 60).map((o) => o.trim()).join('  ')) + '\r\n');
    this.set(buf, pos);
  }
  private enter() {
    const line = this.buf, r = this.reader;
    this.finishLine();
    if (r) { this.reader = null; r.done(line); return; }
    const { w } = this.desk.game;
    if (line.trim() && w.history[w.history.length - 1] !== line) w.history = [...w.history, line].slice(-500);
    void this.shell.run(line).catch((e) => { console.error(e); this.write(red('internal error, see the browser console') + '\n'); }).then(() => {
      if (!this.term.element) return;
      this.prompt();
      this.drain();
    });
  }
}

export function TerminalApp({ desk, focused, winId }: { desk: Desktop; focused: boolean; winId: number }) {
  const host = useRef<HTMLDivElement>(null), session = useRef<TerminalSession | null>(null);
  const [edit, setEdit] = useState<Edit | null>(null);
  useEffect(() => {
    const s = (session.current = new TerminalSession(desk, setEdit));
    s.mount(host.current!);
    const watch = new ResizeObserver(() => s.resize());
    watch.observe(host.current!);
    const off = desk.game.subscribe((sig) => {
      // Notifications go to the terminal used last, so several windows do not all repeat them.
      const lastUsed = desk.wins.filter((w) => w.app === 'terminal').sort((a, b) => b.z - a.z)[0];
      if (sig.kind === 'toast' && lastUsed?.id === winId) s.notify(sig.level, sig.text);
    });
    return () => { off(); watch.disconnect(); s.dispose(); };
  }, []);
  const theme = desk.game.w.theme;
  useEffect(() => session.current?.theme(theme), [theme]);
  useEffect(() => { if (focused && !edit) session.current?.term.focus(); }, [focused, edit]);
  return (
    <div class="term" style={{ background: (THEME_DATA[theme] ?? THEME_DATA.dark!).bg }}>
      <div class="term-host" ref={host} />
      {edit && <Nano edit={edit} theme={theme} />}
    </div>
  );
}

function Nano({ edit, theme }: { edit: Edit; theme: string }) {
  const ref = useRef<HTMLTextAreaElement>(null), t = THEME_DATA[theme] ?? THEME_DATA.dark!;
  useEffect(() => { ref.current!.focus(); ref.current!.setSelectionRange(0, 0); }, []);
  return (
    <div class="nano" style={{ background: t.bg, color: t.fg }}>
      <div class="nano-bar">nano: {edit.name}</div>
      <textarea
        ref={ref} spellcheck={false} defaultValue={edit.text} aria-label={`Editing ${edit.name}`}
        onKeyDown={(e) => {
          if (!e.ctrlKey) return;
          if (e.code === 'KeyS' || e.code === 'KeyO') { e.preventDefault(); edit.done(ref.current!.value); }
          if (e.code === 'KeyX') { e.preventDefault(); edit.done(null); }
        }}
      />
      <div class="nano-bar">
        <button onClick={() => edit.done(ref.current!.value)}>^S Save and close</button>
        <button onClick={() => edit.done(null)}>^X Leave without saving</button>
      </div>
    </div>
  );
}
