import { COMMANDS, findCommand } from '../commands';
import { BALANCE } from '../data/balance';
import type { Game } from '../game/game';
import { Fs, FsError, normalize } from '../world/fs';
import { homeOf } from '../world/hosts';
import { blue, green, red, strip } from './ansi';
import { parse, SyntaxErr, type Word } from './parser';
import { CmdError, Interrupted, type Ctx, type Frame, type ShellIO } from './types';

/** Commands a cron job or a script started by one may use. */
const BATCH_GROUPS = new Set(['files', 'system']);

export class Shell {
  frames: Frame[];
  env: Record<string, string> = {};
  status = 0;
  running: string | null = null;
  private cancel = new Set<(e: Error) => void>();
  private cancelled = false;
  private depth = 0;

  constructor(readonly game: Game, readonly io: ShellIO, frame?: Frame, readonly batch = false) {
    this.frames = [frame ?? { ip: game.w.rigIp, user: 'ghost', cwd: '/home/ghost' }];
    if (!batch) game.shells.add(this);
  }

  get frame(): Frame { return this.frames[this.frames.length - 1]!; }
  get busy() { return this.running !== null; }

  prompt(): string {
    const f = this.frame, h = this.game.w.hosts[f.ip];
    const home = h && homeOf(h, f.user);
    const cwd = home && (f.cwd === home || f.cwd.startsWith(home + '/')) ? '~' + f.cwd.slice(home.length) : f.cwd;
    const who = `${f.user}@${h?.hostname ?? f.ip}`;
    return `${f.conn ? red(who) : green(who)}:${blue(cwd)}${f.user === 'root' ? '#' : '$'} `;
  }

  push(f: Frame) { this.frames.push(f); }
  /** Leave the current frame, hanging up when no other frame uses its connection. */
  pop(): boolean {
    if (this.frames.length < 2) return false;
    const f = this.frames.pop()!;
    if (f.conn && !this.frames.some((x) => x.conn === f.conn)) this.game.hangup(f.conn);
    return true;
  }
  /** Connection dropped from the other side: fall back to the last frame that is still alive. */
  kick(reason: string) {
    if (!this.frames.some((f) => f.conn && !this.game.conns.has(f.conn))) return;
    while (this.frames.some((f) => f.conn && !this.game.conns.has(f.conn))) this.frames.pop();
    this.interrupt();
    this.io.write(`\n${red(reason)}\n`);
  }
  close() {
    this.interrupt();
    while (this.pop());
    this.game.shells.delete(this);
  }

  interrupt() {
    if (this.running) this.cancelled = true;
    for (const c of [...this.cancel]) c(new Interrupted());
  }
  /** Wrap a promise so Ctrl+C or a dropped connection rejects it. */
  cancellable<T>(p: Promise<T>): Promise<T> {
    if (this.cancelled) return Promise.reject(new Interrupted());
    return new Promise<T>((res, rej) => {
      const done = () => this.cancel.delete(rej);
      this.cancel.add(rej);
      p.then((v) => { done(); res(v); }, (e) => { done(); rej(e); });
    });
  }

  async run(line: string): Promise<void> {
    if (this.running !== null) return;
    this.running = line;
    this.cancelled = false;
    try {
      await this.exec(line);
    } catch (e) {
      if (e instanceof Interrupted) this.status = 130;
      else if (e instanceof SyntaxErr) { this.io.write(red(`bash: ${e.message}`) + '\n'); this.status = 2; }
      else throw e;
    } finally {
      this.running = null;
      this.cancelled = false;
    }
    if (!this.batch) this.game.changed();
  }

  /** Run a line in the current frame. Also used by scripts, which nest. */
  async exec(line: string, out?: (s: string) => void): Promise<void> {
    if (++this.depth > 8) { this.depth--; throw new SyntaxErr('script nesting too deep'); }
    try {
      for (const step of parse(line)) {
        if (step.join === '&&' && this.status !== 0) continue;
        if (step.join === '||' && this.status === 0) continue;
        let input: string | null = null;
        for (let i = 0; i < step.pipe.length; i++) {
          if (this.cancelled) throw new Interrupted();
          const last = i === step.pipe.length - 1, simple = step.pipe[i]!;
          const frame = this.frame, fs = this.fsFor(frame);
          let buf = '', sink = (s: string) => { buf += s; };
          let direct = last, errSink = (s: string) => this.io.write(s), target: { path: string; append: boolean } | null = null;
          try {
            for (const r of simple.redirects) {
              const path = normalize(this.expand(r.target, frame, fs).join(' '), frame.cwd);
              if (r.op === '<') input = fs.read(path);
              else if (r.op === '2>') errSink = () => {};
              else { target = { path, append: r.op === '>>' }; direct = false; if (!target.append || !fs.exists(path)) fs.write(path, '', target.append); }
            }
          } catch (e) {
            if (!(e instanceof FsError)) throw e;
            errSink(`bash: ${e.message}\n`);
            this.status = 1;
            input = '';
            continue;
          }
          if (direct) sink = out ?? ((s) => this.io.write(s));
          const argv = simple.words.flatMap((w) => this.expand(w, frame, fs));
          this.status = await this.invoke(this.alias(argv), input, sink, errSink, frame);
          if (target) {
            try { fs.write(target.path, strip(buf), true); } catch (e) { errSink(`bash: ${(e as Error).message}\n`); this.status = 1; }
          }
          input = strip(buf);
        }
      }
    } finally { this.depth--; }
  }

  private alias(argv: string[]): string[] {
    const a = this.game.w.aliases;
    if (!argv[0] || !Object.prototype.hasOwnProperty.call(a, argv[0])) return argv;
    return [...a[argv[0]]!.split(/\s+/), ...argv.slice(1)];
  }

  /** Run one command with an explicit frame (sudo passes a root one). */
  async invoke(argv: string[], stdin: string | null, out: (s: string) => void, err: (s: string) => void, frame: Frame): Promise<number> {
    const assign = /^([A-Za-z_]\w*)=(.*)$/s.exec(argv[0] ?? '');
    if (assign && argv.length === 1) { this.env[assign[1]!] = assign[2]!; return 0; }
    let name = argv[0] ?? '', args = argv.slice(1);
    if (!name) return 0;
    const { game } = this, w = game.w, host = w.hosts[frame.ip]!, fs = this.fsFor(frame);
    // Absolute tool paths (/usr/bin/cat) and scripts (./x.sh) both contain a slash.
    if (name.includes('/')) {
      const p = normalize(name, frame.cwd);
      if (/^\/(usr\/)?s?bin\//.test(p)) name = p.split('/').pop()!;
      else {
        try { if (!fs.can(fs.file(p), 1)) throw new FsError(`${name}: Permission denied (try chmod +x)`); } catch (e) { err(`bash: ${(e as Error).message}\n`); return 126; }
        args = [p, ...args];
        name = 'sh';
      }
    }
    const cmd = findCommand(name);
    if (!cmd || (this.batch && !BATCH_GROUPS.has(cmd.group))) {
      const near = cmd ? undefined : suggest(name);
      err(`${name}: command not found${near ? `. Did you mean ${green(near)}?` : ''}\n`);
      return 127;
    }
    if (args.includes('--help')) { out(`usage: ${cmd.usage}\n${cmd.summary}\n`); return 0; }
    if (cmd.heavy && game.slotsUsed >= BALANCE.ramSlots[w.hw.ram]!) {
      err(`${name}: not enough RAM, ${game.slotsUsed} tools are already running (see hw)\n`);
      return 1;
    }
    const ctx: Ctx = {
      name, args, stdin, out, err, frame, host, user: frame.user, home: homeOf(host, frame.user) ?? '/', fs, sh: this, game, w,
      path: (p) => normalize(p, frame.cwd),
      sleep: (s) => this.cancellable(game.after(s)),
      ask: (p, hidden = false) => this.batch ? Promise.reject(new CmdError('no terminal attached')) : this.cancellable(this.io.readLine(p, hidden)),
    };
    if (cmd.heavy) game.slotsUsed++;
    try {
      return (await cmd.run(ctx)) ?? 0;
    } catch (e) {
      if (e instanceof CmdError || e instanceof FsError) { err(`${name}: ${e.message}\n`); return 1; }
      throw e;
    } finally {
      if (cmd.heavy) game.slotsUsed--;
    }
  }

  fsFor(f: Frame): Fs { return new Fs(this.game.w.hosts[f.ip]!, f.user, this.game.w.time); }

  private expand(word: Word, frame: Frame, fs: Fs): string[] {
    let plain = '', pattern = '', globbed = false;
    const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    word.forEach((seg, i) => {
      let t = seg.text;
      if (seg.quote !== "'") {
        t = t.replace(/\$(\?|\w+|\{\w+\})/g, (_, v: string) => this.variable(v.replace(/[{}]/g, ''), frame));
      }
      if (i === 0 && !seg.quote) t = t.replace(/^~(?=\/|$)/, homeOf(this.game.w.hosts[frame.ip]!, frame.user) ?? '/');
      plain += t;
      if (!seg.quote && /[*?]/.test(t)) {
        globbed = true;
        pattern += t.split(/([*?])/).map((p) => (p === '*' ? '[^/]*' : p === '?' ? '[^/]' : esc(p))).join('');
      } else pattern += esc(t);
    });
    if (!globbed) return [plain];
    const hits = this.glob(pattern, plain.startsWith('/'), frame, fs);
    return hits.length ? hits : [plain];
  }
  private glob(pattern: string, absolute: boolean, frame: Frame, fs: Fs): string[] {
    let found = [''];
    // Safe to split: the only slashes inside the pattern are in the [^/] classes.
    const parts = pattern.replace(/\[\^\/\]/g, '\u0001').split('/').filter(Boolean).map((p) => p.replace(/\u0001/g, '[^/]'));
    for (const p of parts) {
      const re = new RegExp(`^${p}$`), next: string[] = [];
      for (const base of found) {
        const at = absolute ? `/${base}` : normalize(base || '.', frame.cwd);
        if (/^(\\\.){1,2}$/.test(p)) { next.push(base ? `${base}/${p.replace(/\\/g, '')}` : p.replace(/\\/g, '')); continue; }
        if (!fs.isDir(at)) continue;
        try { for (const [k] of fs.list(at)) if (re.test(k) && (!k.startsWith('.') || p.startsWith('\\.'))) next.push(base ? `${base}/${k}` : k); } catch { /* unreadable */ }
      }
      found = next;
    }
    return found.map((f) => (absolute ? `/${f}` : f));
  }
  private variable(v: string, f: Frame): string {
    if (v === '?') return String(this.status);
    if (v === 'USER') return f.user;
    if (v === 'HOME') return homeOf(this.game.w.hosts[f.ip]!, f.user) ?? '/';
    if (v === 'PWD') return f.cwd;
    if (v === 'HOSTNAME') return this.game.w.hosts[f.ip]!.hostname;
    return Object.prototype.hasOwnProperty.call(this.env, v) ? this.env[v]! : '';
  }

  /** Tab completion for the text left of the cursor. */
  complete(line: string): { from: number; options: string[] } {
    const from = Math.max(line.lastIndexOf(' '), line.lastIndexOf('|'), line.lastIndexOf('>'), line.lastIndexOf(';'), line.lastIndexOf('&')) + 1;
    const word = line.slice(from), before = line.slice(0, from).split(/[|;&]/).pop()!.trim().replace(/^sudo\s+/, '');
    const starts = (xs: string[]) => [...new Set(xs)].filter((x) => x.startsWith(word)).sort();
    if ((!before || before === 'sudo') && !word.includes('/')) {
      return { from, options: starts([...COMMANDS.map((c) => c.name), ...Object.keys(this.game.w.aliases)]).map((x) => x + ' ') };
    }
    const argv = before.split(/\s+/), cmd = findCommand(argv[0]!);
    if (cmd?.subs && argv.length === 1) return { from, options: starts(cmd.subs).map((x) => x + ' ') };
    if (cmd && ['man', 'help'].includes(cmd.name)) return { from, options: starts(COMMANDS.map((c) => c.name)) };
    const opts: string[] = [];
    if (cmd && (cmd.group === 'network' || cmd.group === 'attack' || cmd.name === 'bounce')) {
      const at = word.lastIndexOf('@') + 1;
      for (const ip of [...Object.keys(this.game.w.known), ...this.game.w.relays]) {
        for (const n of [ip, this.game.w.hosts[ip]?.domain ?? '']) if (n && n.startsWith(word.slice(at))) opts.push(word.slice(0, at) + n);
      }
    }
    const f = this.frame, fs = this.fsFor(f), cut = word.lastIndexOf('/') + 1;
    const shown = word.slice(0, cut), base = shown.replace(/^~(?=\/)/, homeOf(this.game.w.hosts[f.ip]!, f.user) ?? '/');
    try {
      for (const [k, n] of fs.list(normalize(base || '.', f.cwd))) {
        if (k.startsWith(word.slice(cut)) && (!k.startsWith('.') || word[cut] === '.')) opts.push(shown + k + (n.t === 'd' ? '/' : ''));
      }
    } catch { /* not a readable directory */ }
    return { from, options: [...new Set(opts)].sort() };
  }
}

/** Closest command name, for "did you mean". */
export function suggest(name: string): string | undefined {
  let best: string | undefined, score = 3;
  for (const { name: c } of COMMANDS) {
    const d = distance(name, c);
    if (d < score && d < c.length) { score = d; best = c; }
  }
  return best;
}
function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length]!;
}
