import { amber, blue, green, red } from '../shell/ansi';
import { CmdError, type Command, type Ctx } from '../shell/types';
import { basename, FsError, join } from '../world/fs';
import { loggedIps, stamp } from '../world/hosts';
import type { FsNode } from '../world/types';
import { parseFlags, str } from './flags';

const size = (n: FsNode) => (n.t === 'd' ? 4096 : n.mb ? n.mb * 1048576 : n.data.length);
const modeText = (n: FsNode) =>
  (n.t === 'd' ? 'd' : '-') + [6, 3, 0].map((s) => ['r', 'w', 'x'].map((c, i) => ((n.mode >> s) & (4 >> i) ? c : '-')).join('')).join('');
const lines = (s: string) => (s === '' ? [] : s.replace(/\n$/, '').split('\n'));
const unlines = (l: string[]) => (l.length ? l.join('\n') + '\n' : '');

/** Files named as arguments, or piped input when there are none. */
function inputs(c: Ctx, files: string[]): { name: string; text: string }[] {
  if (!files.length) {
    if (c.stdin === null) throw new CmdError(`missing file (usage: ${c.name} <file>)`);
    return [{ name: '-', text: c.stdin }];
  }
  return files.flatMap((f) => {
    try { return [{ name: f, text: c.fs.read(c.path(f)) }]; } catch (e) { if (!(e instanceof FsError)) throw e; c.err(`${c.name}: ${e.message}\n`); return []; }
  });
}
function regex(p: string, flags = ''): RegExp {
  try { return new RegExp(p, flags); } catch { throw new CmdError(`invalid pattern: ${p}`); }
}
/** Tell the tutorial and notes when a log edit removed the player's address from a host. */
export function checkCleaned(c: Ctx) {
  if (c.host.role !== 'target') return;
  const ips = loggedIps(c.host);
  if (![c.w.rigIp, ...c.w.relays].some((ip) => ips.has(ip))) { c.game.learn('clean'); c.game.event('clean', c.host.ip); }
}

export const files: Command[] = [
  {
    name: 'ls', group: 'files', usage: 'ls [-la] [path...]', summary: 'List files.',
    man: '-l shows permissions, owner and size. -a includes hidden dot-files, which often hold the good stuff.\n\nPermissions read in three groups: owner, group, everyone. "-rwxrwxrwx" on a root script means anybody can change what root runs.',
    run(c) {
      const { flags, rest } = parseFlags(c.args, 'lahR1t');
      const targets = rest.length ? rest : ['.'];
      let status = 0;
      for (const t of targets) {
        try {
          const items = c.fs.list(c.path(t)).filter(([n]) => flags.a || !n.startsWith('.') || targets.length > 1 || !c.fs.isDir(c.path(t)));
          if (targets.length > 1 && c.fs.isDir(c.path(t))) c.out(`${t}:\n`);
          const paint = ([n, x]: [string, FsNode]) => (x.t === 'd' ? blue(n) : x.mode & 0o111 ? green(n) : n);
          if (flags.l) for (const it of items) c.out(`${modeText(it[1])} ${it[1].owner.padEnd(8)} ${String(size(it[1])).padStart(9)} ${it[1].t === 'f' ? stamp(it[1].mtime).slice(0, -3) : '            '} ${paint(it)}\n`);
          else if (items.length) c.out(items.map(paint).join('  ') + '\n');
        } catch (e) { if (!(e instanceof FsError)) throw e; c.err(`ls: ${e.message}\n`); status = 1; }
      }
      return status;
    },
  },
  {
    name: 'cd', group: 'files', usage: 'cd [dir]', summary: 'Change directory.',
    run(c) {
      const p = c.path(c.args[0] ?? c.home), n = c.fs.stat(p);
      if (n.t !== 'd') throw new CmdError(`${p}: Not a directory`);
      if (!c.fs.can(n, 1)) throw new CmdError(`${p}: Permission denied`);
      c.frame.cwd = p;
    },
  },
  { name: 'pwd', group: 'files', usage: 'pwd', summary: 'Print the current directory.', run: (c) => c.out(c.frame.cwd + '\n') },
  {
    name: 'cat', group: 'files', usage: 'cat <file...>', summary: 'Print files.',
    run(c) { const got = inputs(c, c.args); for (const f of got) c.out(f.text && !f.text.endsWith('\n') ? f.text + '\n' : f.text); return got.length ? 0 : 1; },
  },
  {
    name: 'head', group: 'files', usage: 'head [-n N] <file>', summary: 'First lines of a file.',
    run(c) { const { flags, rest } = parseFlags(c.args, '', 'n'); for (const f of inputs(c, rest)) c.out(unlines(lines(f.text).slice(0, Number(str(flags.n) ?? 10)))); },
  },
  {
    name: 'tail', group: 'files', usage: 'tail [-n N] <file>', summary: 'Last lines of a file. Handy for logs.',
    run(c) { const { flags, rest } = parseFlags(c.args, '', 'n'); for (const f of inputs(c, rest)) c.out(unlines(lines(f.text).slice(-Number(str(flags.n) ?? 10)))); },
  },
  {
    name: 'grep', group: 'files', usage: 'grep [-ivnr] <pattern> [file...]', summary: 'Print lines that match a pattern.',
    man: '-i ignores case, -v inverts the match, -n numbers lines, -r searches a directory.\n\nExample: grep -r password /opt',
    run(c) {
      const { flags, rest } = parseFlags(c.args, 'ivnrE');
      if (!rest[0]) throw new CmdError('missing pattern');
      const re = regex(rest[0], flags.i ? 'i' : '');
      let names = rest.slice(1);
      if (flags.r) names = (names.length ? names : ['.']).flatMap((d) => [...c.fs.walk(c.path(d))].filter(([, n]) => n.t === 'f' && c.fs.can(n, 4)).map(([p]) => p));
      let hit = false;
      for (const f of flags.r && !names.length ? [] : inputs(c, names)) {
        lines(f.text).forEach((l, i) => {
          if (re.test(l) === !!flags.v) return;
          hit = true;
          const shown = flags.v ? l : l.replace(re, (m) => (m ? red(m) : m));
          c.out(`${names.length > 1 || flags.r ? blue(f.name) + ':' : ''}${flags.n ? green(i + 1) + ':' : ''}${shown}\n`);
        });
      }
      return hit ? 0 : 1;
    },
  },
  {
    name: 'find', group: 'files', usage: 'find [path] [-name pattern] [-type f|d] [-perm -o+w]', summary: 'Search for files.',
    man: 'Examples:\n  find / -name "*.csv"\n  find / -perm -o+w -type f     files anyone can write to',
    run(c) {
      const at = c.args[0] && !c.args[0].startsWith('-') ? c.args[0] : '.', opt: Record<string, string> = {};
      const a = c.args.slice(at === c.args[0] ? 1 : 0);
      for (let i = 0; i < a.length; i += 2) {
        if (!['-name', '-type', '-perm', '-user'].includes(a[i]!) || !a[i + 1]) throw new CmdError(`cannot use ${a[i]} (try --help)`);
        opt[a[i]!] = a[i + 1]!;
      }
      const re = opt['-name'] && regex(`^${opt['-name'].replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')}$`);
      for (const [p, n] of c.fs.walk(c.path(at))) {
        if (re && !re.test(basename(p))) continue;
        if (opt['-type'] && n.t !== opt['-type']) continue;
        if (opt['-user'] && n.owner !== opt['-user']) continue;
        if (opt['-perm'] && !(n.mode & 2)) continue;
        c.out(p + '\n');
      }
    },
  },
  {
    name: 'echo', group: 'files', usage: 'echo [text...]', summary: 'Print text. Use > to write a file and >> to add to one.',
    run(c) { const n = c.args[0] === '-n'; c.out(c.args.slice(n ? 1 : 0).join(' ') + (n ? '' : '\n')); },
  },
  {
    name: 'tee', group: 'files', usage: 'tee [-a] <file>', summary: 'Write piped input to a file and the screen.',
    run(c) { const { flags, rest } = parseFlags(c.args, 'a'); for (const f of rest) c.fs.write(c.path(f), c.stdin ?? '', !!flags.a); c.out(c.stdin ?? ''); checkCleaned(c); },
  },
  {
    name: 'cp', group: 'files', usage: 'cp [-r] <from> <to>', summary: 'Copy files.',
    run(c) { const { flags, rest } = parseFlags(c.args, 'rap'); transfer(c, rest, (s, d) => { if (c.fs.isDir(s) && !flags.r && !flags.a) throw new CmdError(`${s} is a directory (use -r)`); if (d.startsWith(s + '/') || d === s) throw new CmdError('cannot copy a path onto itself'); c.fs.place(d, c.fs.clone(s)); }); },
  },
  {
    name: 'mv', group: 'files', usage: 'mv <from> <to>', summary: 'Move or rename files.',
    run(c) { transfer(c, parseFlags(c.args, 'f').rest, (s, d) => { if (d.startsWith(s + '/') || d === s) throw new CmdError('cannot move a path into itself'); const n = c.fs.clone(s); c.fs.remove(s, true); c.fs.place(d, n); }); },
  },
  {
    name: 'rm', group: 'files', usage: 'rm [-rf] <path...>', summary: 'Delete files.', run: (c) => remove(c),
  },
  {
    name: 'shred', group: 'files', usage: 'shred [-u] <file...>', summary: 'Overwrite files so they cannot be recovered. -u also deletes them.',
    run(c) {
      const { flags, rest } = parseFlags(c.args, 'uzf');
      if (!rest.length) throw new CmdError('missing file');
      for (const f of rest) { c.fs.file(c.path(f)); c.fs.write(c.path(f), ''); if (flags.u) c.fs.remove(c.path(f)); }
      checkCleaned(c);
    },
  },
  { name: 'mkdir', group: 'files', usage: 'mkdir [-p] <dir...>', summary: 'Make directories.', run(c) { const { flags, rest } = parseFlags(c.args, 'p'); for (const d of rest) c.fs.mkdir(c.path(d), !!flags.p); } },
  { name: 'touch', group: 'files', usage: 'touch <file...>', summary: 'Create an empty file or update its timestamp.', run(c) { for (const f of parseFlags(c.args, '').rest) c.fs.write(c.path(f), '', true); } },
  {
    name: 'chmod', group: 'files', usage: 'chmod <mode> <file...>', summary: 'Change permissions, such as 644 or o+r.',
    run(c) { if (c.args.length < 2) throw new CmdError('usage: chmod <mode> <file...>'); for (const f of c.args.slice(1)) c.fs.chmod(c.path(f), c.args[0]!); },
  },
  {
    name: 'sed', group: 'files', usage: "sed [-i] 's/old/new/g' <file...>", summary: 'Edit text by rule. -i changes the file itself.',
    man: "Two forms cover nearly everything:\n  sed -i 's/F$/A/' grades.csv            replace text\n  sed -i '/4471/s/failed/passed/' db.csv  replace only on lines matching 4471\n  sed -i '/10.0.0.5/d' auth.log          delete matching lines",
    run(c) {
      const { flags, rest } = parseFlags(c.args, 'inE');
      const script = rest.shift();
      if (!script) throw new CmdError('missing script');
      const edit = sedScript(script);
      for (const f of inputs(c, rest)) {
        const text = unlines(lines(f.text).flatMap(edit));
        if (flags.i && f.name !== '-') c.fs.write(c.path(f.name), text);
        else c.out(text);
      }
      if (flags.i) checkCleaned(c);
    },
  },
  {
    name: 'nano', group: 'files', usage: 'nano <file>', summary: 'Edit a file. Ctrl+S saves, Ctrl+X leaves.',
    async run(c) {
      if (!c.args[0]) throw new CmdError('missing file');
      const p = c.path(c.args[0]), old = c.fs.find(p) ? c.fs.read(p) : '';
      const text = await c.sh.cancellable(c.sh.io.edit(p, old));
      if (text === null) return;
      c.fs.write(p, text && !text.endsWith('\n') ? text + '\n' : text);
      checkCleaned(c);
    },
  },
  { name: 'wc', group: 'files', usage: 'wc [-l] <file>', summary: 'Count lines, words and characters.', run(c) { const { flags, rest } = parseFlags(c.args, 'l'); for (const f of inputs(c, rest)) { const l = lines(f.text).length; c.out(flags.l ? `${l}\n` : `${l} ${f.text.split(/\s+/).filter(Boolean).length} ${f.text.length} ${f.name}\n`); } } },
  { name: 'sort', group: 'files', usage: 'sort [-ru] <file>', summary: 'Sort lines.', run(c) { const { flags, rest } = parseFlags(c.args, 'run'); let l = inputs(c, rest).flatMap((f) => lines(f.text)).sort(); if (flags.u) l = [...new Set(l)]; if (flags.r) l.reverse(); c.out(unlines(l)); } },
];

function transfer(c: Ctx, rest: string[], fn: (src: string, dst: string) => void) {
  if (rest.length < 2) throw new CmdError(`usage: ${c.name} <from> <to>`);
  const dst = c.path(rest[rest.length - 1]!), many = rest.length > 2;
  if (many && !c.fs.isDir(dst)) throw new CmdError(`${dst}: Not a directory`);
  for (const s of rest.slice(0, -1)) fn(c.path(s), c.fs.isDir(dst) ? join(dst, basename(s)) : dst);
}
function remove(c: Ctx) {
  const { flags, rest } = parseFlags(c.args, 'rfRv');
  if (!rest.length) throw new CmdError('missing path');
  let status = 0;
  for (const f of rest) {
    try { c.fs.remove(c.path(f), !!(flags.r || flags.R)); } catch (e) { if (!(e instanceof FsError)) throw e; if (flags.f && /No such/.test(e.message)) continue; c.err(`rm: ${amber(e.message)}\n`); status = 1; }
  }
  checkCleaned(c);
  return status;
}
function sedScript(s: string): (l: string) => string[] {
  // An optional /address/ limits the command to matching lines.
  const addr = /^\/((?:\\.|[^/])+)\//.exec(s), cmd = addr ? s.slice(addr[0].length) : s;
  const on = addr ? regex(addr[1]!) : null;
  if (cmd === 'd' && on) return (l) => (on.test(l) ? [] : [l]);
  const sep = cmd[1];
  if (cmd[0] === 's' && sep) {
    const parts: string[] = [''];
    for (let i = 2; i < cmd.length; i++) {
      if (cmd[i] === '\\' && cmd[i + 1] === sep) { parts[parts.length - 1] += sep; i++; }
      else if (cmd[i] === sep) parts.push('');
      else parts[parts.length - 1] += cmd[i];
    }
    if (parts.length === 3) {
      const re = regex(parts[0]!, (parts[2]!.includes('g') ? 'g' : '') + (parts[2]!.includes('i') ? 'i' : ''));
      const to = parts[1]!.replace(/\$/g, '$$$$').replace(/\\(\d)/g, '$$$1').replace(/&/g, '$$&');
      return (l) => [on && !on.test(l) ? l : l.replace(re, to)];
    }
  }
  throw new CmdError(`cannot parse '${s}'. Use 's/old/new/' or '/pattern/d'`);
}
