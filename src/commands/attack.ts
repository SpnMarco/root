import { BALANCE } from '../data/balance';
import { affects, EXPLOITS, findExploit } from '../data/exploits';
import { amber, cyan, dim, green, red, table } from '../shell/ansi';
import { CmdError, type Command, type Ctx } from '../shell/types';
import { Fs } from '../world/fs';
import { checkPassword, log, loggedIps, rootFs, service } from '../world/hosts';
import { checkHash } from '../world/rng';
import { checkCleaned } from './files';
import { parseFlags, str } from './flags';
import { land, target } from './network';
import { gotRoot } from './system';

const RIG_LISTS = '/usr/share/wordlists';

/** Read a file here, or on the rig, because your tools always run from home. */
function readAnywhere(c: Ctx, p: string): string {
  if (c.fs.exists(c.path(p))) return c.fs.read(c.path(p));
  const rig = new Fs(c.w.hosts[c.w.rigIp]!, 'ghost');
  return rig.read(p.startsWith('/') ? p : `${RIG_LISTS}/${p}`);
}
const words = (s: string) => s.split('\n').map((l) => l.trim()).filter(Boolean);

export const attack: Command[] = [
  {
    name: 'hydra', group: 'attack', heavy: true, usage: 'hydra -l <user> -P <wordlist> ssh://<host>', summary: 'Try a list of passwords against a live login.',
    man: 'Example:\n  hydra -l alice -P /usr/share/wordlists/common.txt ssh://site.corp\n\nEvery wrong guess is written to their logs and raises the alert, so this only suits weak passwords and short lists. If you have hashes, crack them offline with john instead.\n\nWordlists live in /usr/share/wordlists.',
    async run(c) {
      const { flags, rest } = parseFlags(c.args, 'fVv', 'lPt');
      const user = str(flags.l), list = str(flags.P), name = rest.find((r) => r !== 'ssh')?.replace(/^ssh:\/\//, '').replace(/\/$/, '');
      if (!user || !list || !name) throw new CmdError('usage: hydra -l <user> -P <wordlist> ssh://<host>');
      const h = target(c, name), ws = words(readAnywhere(c, list)), src = c.game.sourceIp(c.frame);
      if (!service(h, 'ssh')) throw new CmdError(`no ssh service on ${h.ip}`);
      c.out(dim(`Attacking ssh://${h.ip} as ${user} with ${ws.length} passwords\n`));
      return c.game.during(h.ip, c.frame, async () => {
        const rate = BALANCE.hydraPerSec * BALANCE.hwSpeed[c.w.hw.cpu]!;
        let logged = 0;
        for (let i = 0; i < ws.length; i++) {
          await c.sleep(1 / rate);
          if (user !== 'root' && checkPassword(h, user, ws[i]!)) {
            log(h, 'auth.log', `sshd: Accepted password for ${user} from ${src}`, c.w.time);
            c.err('\r' + ' '.repeat(50) + '\r');
            c.out(`[22][ssh] host: ${h.ip}  login: ${green(user)}  password: ${green(ws[i]!)}\n`);
            c.game.learn('brute');
            c.game.event('password', h.ip);
            return 0;
          }
          if (logged++ < 8) log(h, 'auth.log', `sshd: Failed password for ${user} from ${src}`, c.w.time);
          c.game.noise(h, BALANCE.noise.hydraAttempt, src, 'password guessing');
          if (i % 4 === 0) c.err(`\r[${i + 1}/${ws.length}] trying ${ws[i]!.padEnd(16)} alert ${Math.min(100, Math.round(h.alert))}%   `);
        }
        c.err('\r' + ' '.repeat(50) + '\r');
        c.out('No valid password found.\n');
        return 1;
      });
    },
  },
  {
    name: 'john', group: 'attack', heavy: true, usage: 'john [--wordlist=<file>] <hashfile>', summary: 'Crack password hashes offline. Silent.',
    man: 'Feed it a copy of /etc/shadow. Cracking happens on your own hardware, so nobody notices, and a better GPU makes it faster.\n\n  john --wordlist=/usr/share/wordlists/breach-2030.txt ~/loot/shadow\n\nWithout --wordlist it tries every list you own.',
    async run(c) {
      const { flags, rest } = parseFlags(c.args, '');
      if (!rest[0]) throw new CmdError('missing hash file');
      const left = new Map(readAnywhere(c, rest[0]).split('\n').map((l) => l.split(':')).filter((p) => p[1]?.startsWith('$6$')).map((p) => [p[0]!, p[1]!]));
      if (!left.size) throw new CmdError('no password hashes loaded');
      const given = str(flags.wordlist), rig = rootFs(c.w.hosts[c.w.rigIp]!);
      const lists = given ? [given] : rig.list(RIG_LISTS).map(([n]) => `${RIG_LISTS}/${n}`).reverse();
      const ws = [...new Set(lists.flatMap((l) => words(readAnywhere(c, l))))];
      c.out(dim(`Loaded ${left.size} hash${left.size === 1 ? '' : 'es'}, ${ws.length} candidate passwords\n`));
      const rate = BALANCE.johnPerSec * BALANCE.hwSpeed[c.w.hw.gpu]!;
      let found = 0;
      for (let i = 0; i < ws.length && left.size; i++) {
        await c.sleep(1 / rate);
        if (i % 10 === 0) c.err(`\r${Math.round((i / ws.length) * 100)}% ${ws[i]!.padEnd(18)}`);
        for (const [u, hash] of left) {
          if (!checkHash(ws[i]!, hash)) continue;
          left.delete(u);
          found++;
          c.err('\r' + ' '.repeat(30) + '\r');
          c.out(`${green(ws[i]!)}  (${u})\n`);
        }
      }
      c.err('\r' + ' '.repeat(30) + '\r');
      c.out(`${found} cracked, ${left.size} left\n`);
      if (found) c.game.learn('crack');
      return found ? 0 : 1;
    },
  },
  {
    name: 'searchsploit', group: 'attack', usage: 'searchsploit <product> [version]', summary: 'Search the vulnerability database.',
    man: 'Example: searchsploit FileNest\nsearchsploit with no words lists everything.',
    run(c) {
      const q = c.args.filter((a) => !/^\d/.test(a)).join(' ').toLowerCase(), v = c.args.find((a) => /^\d/.test(a));
      const hits = EXPLOITS.filter((e) => `${e.product} ${e.title} ${e.id}`.toLowerCase().includes(q) && (!v || affects(e, e.product, v)));
      if (!hits.length) { c.out('No results.\n'); return 1; }
      c.out(table([['ID', 'AFFECTS', 'TYPE', 'RELIABILITY', 'OWNED', 'TITLE'], ...hits.map((e) => [cyan(e.id), `${e.product} ${e.min}-${e.max}`, e.kind, `${e.reliability * 100}%`, c.w.software.includes(e.id) ? green('yes') : red('no'), e.title])]));
    },
  },
  {
    name: 'exploit', group: 'attack', heavy: true, usage: 'exploit <id> <host>   (local ones: exploit <id>)', summary: 'Run an exploit you own.',
    man: 'Remote exploits take a target and give you a shell as the service account. Local ones are run from a shell you already have and give you root.\n\nA failed attempt is loud. Buy exploits with market, and match versions with searchsploit first.',
    async run(c) {
      const e = findExploit(c.args[0] ?? '');
      if (!e) throw new CmdError(c.args[0] ? `unknown exploit ${c.args[0]} (see searchsploit)` : 'usage: exploit <id> <host>');
      if (!c.w.software.includes(e.id)) throw new CmdError(`you do not own ${e.id} (market buy ${e.id})`);
      const local = e.kind === 'local';
      if (local && c.frame.ip === c.w.rigIp) throw new CmdError('this is a local exploit, run it from a shell on the target');
      const h = local ? c.host : target(c, c.args[1]), src = c.game.sourceIp(c.frame);
      const svc = local ? { product: 'Kestrel kernel', version: h.kernel } : h.services.find((s) => s.product === e.product);
      const conn = local ? c.frame.conn! : c.game.connect(h.ip, c.frame);
      let landed = false;
      try {
        c.out(dim(`[*] ${e.title}\n[*] Sending payload to ${h.ip}...\n`));
        await c.sleep(BALANCE.exploitSeconds / BALANCE.hwSpeed[c.w.hw.cpu]!);
        if (!svc || !affects(e, svc.product, svc.version)) {
          c.game.noise(h, BALANCE.noise.exploitFail, src, 'malformed request');
          c.out(red(svc ? `[-] ${svc.product} ${svc.version} is not vulnerable.\n` : `[-] ${e.product} is not running there.\n`));
          return 1;
        }
        if (!local) log(h, 'auth.log', `${svc.product}: unexpected input from ${src}`, c.w.time);
        if (c.game.rng.next() > e.reliability) {
          c.game.noise(h, BALANCE.noise.exploitFail, src, 'service crash');
          c.out(amber('[-] The service crashed and restarted. You can try again.\n'));
          return 1;
        }
        c.game.noise(h, BALANCE.noise.exploit, src, 'anomalous traffic');
        landed = true;
      } finally { if (!landed && !local) c.game.hangup(conn); }
      c.out(green(`[+] Shell opened as ${e.lands}\n`));
      c.game.learn('exploit');
      if (local) { c.sh.push({ ip: h.ip, user: 'root', cwd: c.frame.cwd, conn }); gotRoot({ host: h, game: c.game, w: c.w }, 'root'); }
      else land(c, h, e.lands, conn);
    },
  },
  {
    name: 'logclean', group: 'attack', usage: 'logclean [ip]', summary: 'Strip an IP from every log on this machine (market tool).',
    run(c) {
      if (!c.w.software.includes('logclean')) throw new CmdError('not installed (market buy logclean)');
      if (c.user !== 'root') throw new CmdError('Permission denied (you must be root)');
      const ips = c.args.length ? c.args : [c.w.rigIp, ...c.w.relays].filter((ip) => loggedIps(c.host).has(ip));
      let n = 0;
      for (const [p, f] of c.fs.walk('/var/log')) {
        if (f.t !== 'f') continue;
        const keep = f.data.split('\n').filter((l) => !ips.some((ip) => l.includes(ip)));
        n += f.data.split('\n').length - keep.length;
        c.fs.write(p, keep.join('\n'));
      }
      c.out(`Removed ${n} line${n === 1 ? '' : 's'}.\n`);
      checkCleaned(c);
    },
  },
];
