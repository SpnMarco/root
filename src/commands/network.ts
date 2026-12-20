import { BALANCE } from '../data/balance';
import { amber, bold, cyan, dim, green, table } from '../shell/ansi';
import { CmdError, type Command, type Ctx } from '../shell/types';
import { basename, Fs, join, normalize } from '../world/fs';
import { checkPassword, homeOf, keyOpens, log, service } from '../world/hosts';
import type { Host } from '../world/types';
import { parseFlags, str } from './flags';
import { gotRoot } from './system';

const speed = (c: Ctx, part: 'cpu' | 'net') => BALANCE.hwSpeed[c.w.hw[part]]!;

export function target(c: Ctx, name: string | undefined): Host {
  if (!name) throw new CmdError(`missing target (usage: ${c.name} ...)`);
  const ip = c.game.resolve(name, c.frame.ip), h = c.game.reach(ip, c.frame.ip);
  if (!h) throw new CmdError(/^10\./.test(ip) ? `${ip}: no route to host (internal address, reachable only from inside that network)` : `${ip}: host is down`);
  return h;
}

/** Open a remote session and land in it. */
export function land(c: Ctx, h: Host, user: string, conn = c.game.connect(h.ip, c.frame)) {
  c.sh.push({ ip: h.ip, user, cwd: homeOf(h, user) ?? '/', conn });
  (c.w.known[h.ip] ??= {}).shell = true;
  if (h.role === 'target') {
    if (!h.public) c.game.learn('pivot');
    c.game.event('login', h.ip);
    gotRoot({ host: h, game: c.game, w: c.w }, user);
  }
}

async function bar(c: Ctx, label: string, seconds: number) {
  const steps = 10;
  for (let i = 1; i <= steps; i++) {
    await c.sleep(seconds / steps);
    c.err(`\r${label} [${'#'.repeat(i * 2)}${'.'.repeat(20 - i * 2)}] ${i * 10}%`);
  }
  c.err('\n');
}

async function transfer(c: Ctx, src: Fs, from: string, dst: Fs, to: string) {
  const node = src.clone(from);
  if (node.t === 'd') throw new CmdError(`${from}: is a directory, copy files one at a time`);
  const mb = node.mb ?? 0.1;
  await bar(c, `${basename(from)} ${mb} MB`, mb / (BALANCE.megabytesPerSec * speed(c, 'net')));
  dst.place(dst.isDir(to) ? join(to, basename(from)) : to, { ...node, owner: dst.user });
}

/** Log in with keys first, then up to three passwords. Returns false when refused. */
async function authenticate(c: Ctx, h: Host, user: string, keyFile?: string): Promise<boolean> {
  if (!service(h, 'ssh')) throw new CmdError(`connect to ${h.ip} port 22: Connection refused`);
  const src = c.game.sourceIp(c.frame), keys: string[] = [];
  if (keyFile) keys.push(c.fs.read(c.path(keyFile)));
  else if (c.fs.exists(join(c.home, '.ssh/id_rsa'))) { try { keys.push(c.fs.read(join(c.home, '.ssh/id_rsa'))); } catch { /* not ours */ } }
  if (keys.some((k) => keyOpens(h, user, k))) {
    log(h, 'auth.log', `sshd: Accepted publickey for ${user} from ${src}`, c.w.time);
    if (h.role === 'target') c.game.learn('key');
    return true;
  }
  for (let i = 0; i < 3; i++) {
    const pw = await c.ask(`${user}@${h.hostname}'s password: `, true);
    await c.sleep(0.6);
    if (user !== 'root' && checkPassword(h, user, pw)) {
      log(h, 'auth.log', `sshd: Accepted password for ${user} from ${src}`, c.w.time);
      return true;
    }
    log(h, 'auth.log', `sshd: Failed password for ${user} from ${src}`, c.w.time);
    c.game.noise(h, BALANCE.noise.failedLogin, src, 'failed login');
    c.err('Permission denied, please try again.\n');
  }
  return false;
}

export const network: Command[] = [
  {
    name: 'ping', group: 'network', usage: 'ping <host>', summary: 'Check whether a host answers.',
    async run(c) {
      const h = target(c, c.args[0]);
      for (let i = 1; i <= 3; i++) { await c.sleep(0.4); c.out(`64 bytes from ${h.ip}: icmp_seq=${i} ttl=${64 - c.w.bounce.length} time=${18 + c.w.bounce.length * 41 + i} ms\n`); }
    },
  },
  {
    name: 'whois', group: 'network', usage: 'whois <domain|ip>', summary: 'Look up who owns an address. Silent.',
    async run(c) {
      const h = target(c, c.args[0]);
      await c.sleep(0.8);
      c.out(table([['Organization:', h.org], ['Address:', h.ip], ...(h.domain ? [['Domain:', h.domain], ['Mail format:', `firstname@${h.domain}`]] : [])]));
    },
  },
  {
    name: 'dig', group: 'network', usage: 'dig <domain>', summary: 'Resolve a domain name. Silent.',
    async run(c) { const h = target(c, c.args[0]); await c.sleep(0.3); c.out(`${h.domain ?? h.hostname}.\t300\tIN\tA\t${cyan(h.ip)}\n`); },
  },
  {
    name: 'traceroute', group: 'network', usage: 'traceroute <host>', summary: 'Show the hops between you and a host.',
    async run(c) {
      const h = target(c, c.args[0]);
      const hops = [...(c.frame.ip === c.w.rigIp ? c.w.bounce : []), h.ip];
      for (const [i, ip] of hops.entries()) { await c.sleep(0.5); c.out(` ${i + 1}  ${ip}  ${c.w.hosts[ip]?.hostname ?? ''}  ${22 + i * 38} ms\n`); }
    },
  },
  {
    name: 'nmap', group: 'network', heavy: true, usage: 'nmap [-sV] [-sS] [-T0..5] [-p ports] <host | a.b.c.0/24>', summary: 'Scan a host for open ports.',
    man: 'A port is a door, and the service behind it is the lock.\n\n  -sV      also ask each service for its version (needed to pick an exploit)\n  -sS      half-open scan, much quieter (needs the stealth module)\n  -T0..5   timing. -T4 is fast and loud, -T1 is slow and quiet. Default is -T3\n  -p 22,80 only check these ports, which makes less noise\n\nScans raise the alert level of the target. At 100 a trace starts.',
    async run(c) {
      const { flags, rest } = parseFlags(c.args, 'A', 'Tp', ['sV', 'sS', 'sn', 'sT', 'Pn']);
      const t = BALANCE.scanTiming[Number(str(flags.T) ?? 3)];
      if (!t) throw new CmdError('timing must be -T0 to -T5');
      if (flags.sS && !c.w.software.includes('nmap-stealth')) throw new CmdError('-sS needs the stealth module (market buy nmap-stealth)');
      const range = /^(\d+\.\d+\.\d+)\.\d+\/24$/.exec(rest[0] ?? '');
      if (range) {
        const up = Object.values(c.w.hosts).filter((h) => h.ip.startsWith(range[1] + '.') && c.game.reach(h.ip, c.frame.ip));
        await c.sleep((BALANCE.scanSeconds * t.time) / speed(c, 'cpu'));
        for (const h of up) { c.w.known[h.ip] ??= {}; c.out(`Host ${cyan(h.ip)} (${h.hostname}) is up\n`); }
        c.out(`${up.length} host${up.length === 1 ? '' : 's'} up\n`);
        return;
      }
      const h = target(c, rest[0]), src = c.game.sourceIp(c.frame);
      const ports = str(flags.p)?.split(',').flatMap((p) => { const [a, b] = p.split('-').map(Number); return Array.from({ length: Math.max(1, Math.min(65536, (b || a!) - a! + 1)) }, (_, i) => a! + i); });
      if (ports?.some(Number.isNaN)) throw new CmdError('ports look like -p 22,80 or -p 1-1000');
      const versions = !!(flags.sV || flags.A);
      c.out(dim(`Starting nmap against ${h.domain ?? h.hostname} (${h.ip})\n`));
      await c.game.during(h.ip, c.frame, async () => {
        const focus = ports && ports.length < 20 ? 0.4 : 1;
        await c.sleep(((BALANCE.scanSeconds * t.time) / speed(c, 'cpu')) * focus * (versions ? 1.4 : 1));
        log(h, 'auth.log', `sshd: Connection closed by ${src} [preauth]`, c.w.time);
        c.game.noise(h, (BALANCE.noise.scan + (versions ? BALANCE.noise.versionScan : 0)) * t.noise * focus * (flags.sS ? BALANCE.stealthNoise : 1), src, 'port scan');
      });
      const open = h.services.filter((s) => !ports || ports.includes(s.port)).sort((a, b) => a.port - b.port);
      const k = (c.w.known[h.ip] ??= {});
      k.ports = [...new Set([...(k.ports ?? []), ...open.map((s) => s.port)])];
      k.versions ||= versions;
      c.out(table([['PORT', 'STATE', 'SERVICE', ...(versions ? ['VERSION'] : [])].map((x) => bold(x)), ...open.map((s) => [cyan(`${s.port}/tcp`), green('open'), s.name, ...(versions ? [`${s.product} ${s.version}`] : [])])]));
      if (!open.length) c.out('No open ports found.\n');
      if (h.alert > 60 && h.role === 'target') c.out(amber('Their intrusion detection is getting nervous.\n'));
      c.game.learn('scan');
      c.game.event('scan', h.ip);
    },
  },
  {
    name: 'curl', group: 'network', usage: 'curl [-I] <url>', summary: 'Fetch a web page. -I shows only the headers.',
    man: 'Web servers hand out more than they should. Always try:\n  curl site.corp              the front page\n  curl site.corp/robots.txt   paths they ask search engines to skip\n  curl -I site.corp           which server software they run',
    async run(c) {
      const { flags, rest } = parseFlags(c.args, 'IsLk', 'o');
      const m = /^(?:https?:\/\/)?([^/:]+)(?::(\d+))?(\/.*)?$/.exec(rest[0] ?? '');
      if (!m) throw new CmdError('usage: curl <url>');
      const h = target(c, m[1]), port = Number(m[2] ?? 80), svc = h.services.find((s) => s.port === port && s.name.startsWith('http'));
      if (!svc) throw new CmdError(`connect to ${h.ip} port ${port}: Connection refused`);
      const src = c.game.sourceIp(c.frame), url = normalize(m[3] ?? '/', '/'), fs = new Fs(h, 'www-data');
      let path = normalize('/var/www/html' + url, '/'), body: string | null = null;
      await c.game.during(h.ip, c.frame, async () => {
        await c.sleep(0.5);
        if (fs.isDir(path) && fs.exists(join(path, 'index.html'))) path = join(path, 'index.html');
        if (svc.name === 'http-cms') body = `<h1>${h.org} news</h1>\n<p>Powered by ${svc.product} ${svc.version}</p>\n`;
        else if (fs.isDir(path)) body = `<h1>Index of ${url}</h1>\n` + fs.list(path).map(([n]) => `<a href="${n}">${n}</a>\n`).join('');
        else if (fs.exists(path)) { try { body = fs.read(path); } catch { body = null; } }
        log(h, 'access.log', `${src} "GET ${url}" ${body === null ? 404 : 200}`, c.w.time);
        c.game.noise(h, BALANCE.noise.webRequest, src, 'web request');
      });
      c.w.known[h.ip] ??= {};
      c.game.learn('web');
      if (url.includes('staff')) c.game.event('web', h.ip);
      const text = body as string | null;
      if (flags.I) { c.out(`HTTP/1.1 ${text === null ? '404 Not Found' : '200 OK'}\nServer: ${svc.product} ${svc.version}\n`); return; }
      if (text === null) { c.out('<h1>404 Not Found</h1>\n'); return 22; }
      if (str(flags.o)) c.fs.write(c.path(str(flags.o)!), text); else c.out(text);
    },
  },
  {
    name: 'ssh', group: 'network', usage: 'ssh [-i keyfile] <user@host>', summary: 'Log in to a remote machine.',
    man: 'Opens a shell on the remote host. The prompt turns red and shows where you are. Type exit to come back.\n\nSSH tries your key (~/.ssh/id_rsa, or the one given with -i) before asking for a password. Root logins with a password are disabled on most servers, so log in as someone else and work your way up.',
    async run(c) {
      const { flags, rest } = parseFlags(c.args, '', 'ip');
      const [user, name] = (rest[0] ?? '').includes('@') ? rest[0]!.split('@') : [c.user, rest[0]];
      const h = target(c, name), conn = c.game.connect(h.ip, c.frame);
      let ok = false;
      try { await c.sleep(0.5); ok = await authenticate(c, h, user!, str(flags.i)); } finally { if (!ok) c.game.hangup(conn); }
      if (!ok) throw new CmdError(`${user}@${h.hostname}: Permission denied (publickey,password).`);
      land(c, h, user!, conn);
      c.out(`Welcome to ${bold(h.hostname)} (${h.org})\n`);
    },
  },
  {
    name: 'scp', group: 'network', usage: 'scp [-i keyfile] <user@host:path> <local>  (or the reverse)', summary: 'Copy a file over SSH.',
    async run(c) {
      const { flags, rest } = parseFlags(c.args, '', 'i');
      if (rest.length !== 2) throw new CmdError('usage: scp user@host:/path/file localpath');
      const remote = rest.findIndex((r) => /^[^/]+:/.test(r));
      if (remote < 0) throw new CmdError('one side must look like user@host:/path');
      const [, who, path] = /^([^:]+):(.*)$/.exec(rest[remote]!)!;
      const [user, name] = who!.includes('@') ? who!.split('@') : [c.user, who];
      const h = target(c, name), local = c.path(rest[1 - remote]!);
      await c.game.during(h.ip, c.frame, async () => {
        if (!(await authenticate(c, h, user!, str(flags.i)))) throw new CmdError('Permission denied');
        const rfs = new Fs(h, user!, c.w.time), rpath = normalize(path || '.', homeOf(h, user!) ?? '/');
        if (remote === 0) await transfer(c, rfs, rpath, c.fs, local); else await transfer(c, c.fs, local, rfs, rpath);
      });
      if (remote === 0) c.game.event('download', h.ip);
    },
  },
  {
    name: 'download', group: 'network', usage: 'download <file...>', summary: 'Copy files from this machine to ~/loot on your rig.',
    man: 'Uses the session you already have, so it needs no password and adds nothing to the logs. Big files take time, and time is what a trace needs. A faster uplink helps.',
    async run(c) {
      if (c.frame.ip === c.w.rigIp) throw new CmdError('you are on your own rig, log in somewhere first');
      if (!c.args.length) throw new CmdError('missing file');
      const rig = new Fs(c.w.hosts[c.w.rigIp]!, 'ghost', c.w.time);
      rig.mkdir('/home/ghost/loot', true);
      for (const f of c.args) await transfer(c, c.fs, c.path(f), rig, '/home/ghost/loot');
      c.out(green(`Saved to ~/loot on your rig\n`));
      c.game.event('download', c.host.ip);
    },
  },
  {
    name: 'upload', group: 'network', usage: 'upload <file on your rig> [destination]', summary: 'Copy a file from your rig to this machine.',
    async run(c) {
      if (c.frame.ip === c.w.rigIp) throw new CmdError('you are on your own rig, log in somewhere first');
      if (!c.args[0]) throw new CmdError('missing file');
      await transfer(c, new Fs(c.w.hosts[c.w.rigIp]!, 'ghost'), normalize(c.args[0].replace(/^~/, '/home/ghost'), '/home/ghost'), c.fs, c.path(c.args[1] ?? '.'));
    },
  },
];
