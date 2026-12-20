import { amber, bold, cyan, dim, green, table } from '../shell/ansi';
import { CmdError, type Command, type Frame } from '../shell/types';
import { checkPassword, homeOf, log, stamp, sudoRules } from '../world/hosts';
import { BALANCE } from '../data/balance';
import { COMMANDS, findCommand } from './index';

const GROUPS: [Command['group'], string][] = [['rig', 'Your rig'], ['network', 'Network'], ['attack', 'Attack'], ['files', 'Files'], ['system', 'System']];

export const system: Command[] = [
  {
    name: 'help', group: 'system', usage: 'help [command]', summary: 'List every command.',
    run(c) {
      if (c.args[0]) return c.sh.invoke(['man', c.args[0]], null, c.out, c.err, c.frame);
      for (const [g, title] of GROUPS) {
        c.out(bold(title) + '\n');
        c.out(table(COMMANDS.filter((x) => x.group === g).map((x) => ['  ' + cyan(x.name), x.summary])));
      }
      c.out(dim('man <command> explains one in detail. Pipes, >, >>, &&, *, Tab and Ctrl+R all work.\n'));
    },
  },
  {
    name: 'man', group: 'system', usage: 'man <command>', summary: 'Read the manual for a command.',
    run(c) {
      const cmd = findCommand(c.args[0] ?? '');
      if (!cmd) throw new CmdError(c.args[0] ? `no manual entry for ${c.args[0]}` : 'which manual page do you want?');
      c.out(`${bold(cmd.name)}: ${cmd.summary}\n\n${bold('USAGE')}\n  ${cmd.usage}\n${cmd.man ? `\n${cmd.man}\n` : ''}`);
    },
  },
  { name: 'clear', group: 'system', usage: 'clear', summary: 'Clear the screen.', run: (c) => c.sh.io.clear() },
  { name: 'whoami', group: 'system', usage: 'whoami', summary: 'Print your user name on this machine.', run: (c) => c.out(c.user + '\n') },
  { name: 'id', group: 'system', usage: 'id', summary: 'Print user and sudo membership.', run: (c) => c.out(`user=${c.user}${c.user === 'root' ? ' uid=0' : ''}${sudoRules(c.host, c.user).length ? ' groups=sudo' : ''}\n`) },
  { name: 'hostname', group: 'system', usage: 'hostname [-I]', summary: 'Print the machine name, or its address with -I.', run: (c) => c.out((c.args[0] === '-I' ? c.host.ip : c.host.hostname) + '\n') },
  { name: 'uname', group: 'system', usage: 'uname [-a]', summary: 'Print the kernel version. Old kernels have old bugs.', run: (c) => c.out(`Kestrel${c.args.length ? ` ${c.host.hostname} kernel ${c.host.kernel} x86_64` : ''}\n`) },
  { name: 'date', group: 'system', usage: 'date', summary: 'Print the in-game time.', run: (c) => c.out(stamp(c.w.time) + ' 2031\n') },
  { name: 'true', group: 'system', usage: 'true', summary: 'Do nothing, successfully.', run: () => 0 },
  {
    name: 'ps', group: 'system', usage: 'ps', summary: 'List running processes and terminals.',
    run(c) {
      const rows: (string | number)[][] = [['USER', 'PID', 'COMMAND'], ['root', 1, '/sbin/init']];
      c.host.services.forEach((s, i) => rows.push([s.name === 'ssh' ? 'root' : 'www-data', 400 + i * 17, `${s.product} ${s.version}`]));
      if (c.host.role === 'target') rows.push(['root', 733, '/usr/sbin/cron -f']);
      if (c.host.ip === c.w.rigIp) [...c.game.shells].forEach((s, i) => rows.push(['ghost', 1200 + i, s.running ?? 'bash']));
      c.out(table(rows));
    },
  },
  {
    name: 'history', group: 'system', usage: 'history [-c]', summary: 'Show or clear the commands you typed.',
    run(c) { if (c.args[0] === '-c') { c.w.history = []; return; } c.w.history.slice(-50).forEach((h, i) => c.out(`${String(i + 1).padStart(4)}  ${h}\n`)); },
  },
  {
    name: 'alias', group: 'system', usage: "alias [name='command']", summary: 'Make a shortcut for a longer command.',
    man: "Example: alias bye='exit'\nAliases are saved with your game. Remove one with unalias.",
    run(c) {
      if (!c.args[0]) { for (const [k, v] of Object.entries(c.w.aliases)) c.out(`alias ${k}='${v}'\n`); return; }
      const m = /^([\w-]+)=(.+)$/s.exec(c.args.join(' '));
      if (!m || m[1] === '__proto__') throw new CmdError("usage: alias name='command'");
      if (/[|;&<>]/.test(m[2]!)) throw new CmdError('an alias can hold one command, use a script for more');
      c.w.aliases[m[1]!] = m[2]!;
    },
  },
  { name: 'unalias', group: 'system', usage: 'unalias <name>', summary: 'Remove an alias.', run(c) { delete c.w.aliases[c.args[0] ?? '']; } },
  {
    name: 'sh', group: 'system', usage: 'sh <script>', summary: 'Run a file of commands, line by line.',
    async run(c) {
      if (!c.args[0]) throw new CmdError('missing script');
      for (const line of c.fs.read(c.path(c.args[0])).split('\n')) if (line.trim()) await c.sh.exec(line, c.out);
      return c.sh.status;
    },
  },
  {
    name: 'crontab', group: 'system', usage: 'crontab -l', summary: 'Show scheduled jobs on this machine.',
    run: (c) => c.out(c.fs.read('/etc/crontab')),
  },
  {
    name: 'usermod', group: 'system', usage: 'usermod -aG sudo <user>', summary: 'Give a user administrator rights. Root only.',
    run(c) {
      if (c.user !== 'root') throw new CmdError('Permission denied (you must be root)');
      const u = c.args[2];
      if (c.args[0] !== '-aG' || c.args[1] !== 'sudo' || !u) throw new CmdError('usage: usermod -aG sudo <user>');
      if (!homeOf(c.host, u)) throw new CmdError(`user '${u}' does not exist`);
      if (!sudoRules(c.host, u).some((r) => r.commands.includes('ALL'))) c.fs.write('/etc/sudoers', `${u} ALL=(ALL) ALL\n`, true);
      c.game.event('sudoers', c.host.ip);
    },
  },
  {
    name: 'su', group: 'system', usage: 'su [user]', summary: 'Become another user on this machine, root by default.',
    async run(c) {
      const u = c.args.find((a) => a !== '-') ?? 'root', home = homeOf(c.host, u);
      if (!home) throw new CmdError(`user ${u} does not exist`);
      if (c.user !== 'root') {
        const pw = await c.ask('Password: ', true);
        if (!checkPassword(c.host, u, pw)) {
          log(c.host, 'auth.log', `su: FAILED for ${u} by ${c.user}`, c.w.time);
          c.game.noise(c.host, BALANCE.noise.sudoFail, c.host.ip, 'failed su');
          await c.sleep(1);
          throw new CmdError('Authentication failure');
        }
      }
      enter(c.sh, c.frame, u, home);
      gotRoot(c, u);
    },
  },
  {
    name: 'sudo', group: 'system', usage: 'sudo <command> | sudo -i | sudo -l', summary: 'Run a command as root, if /etc/sudoers allows it.',
    man: 'sudo -l lists what you may run. NOPASSWD entries need no password, and even a harmless looking one can be enough: being allowed to run "cat" as root means you can read /etc/shadow.\n\nsudo -i opens a root shell. Note that in "sudo echo x > file" the redirect is still done as you. Use "echo x | sudo tee file" for that.',
    async run(c) {
      const rules = sudoRules(c.host, c.user);
      if (!c.args.length) throw new CmdError('usage: sudo <command>, sudo -i or sudo -l');
      if (c.args[0] === '-l') {
        c.out(rules.length ? `User ${c.user} may run the following on ${c.host.hostname}:\n` + rules.map((r) => `    (root) ${r.nopasswd ? amber('NOPASSWD: ') : ''}${r.commands.join(', ')}\n`).join('') : `Sorry, user ${c.user} may not run sudo on ${c.host.hostname}.\n`);
        return;
      }
      const shell = c.args[0] === '-i' || c.args[0] === '-s', name = shell ? 'bash' : c.args[0]!.split('/').pop()!;
      const rule = c.user === 'root' ? { nopasswd: true, commands: ['ALL'] }
        : [...rules].sort((a, b) => Number(b.nopasswd) - Number(a.nopasswd)).find((r) => r.commands.some((x) => x === 'ALL' || x.split('/').pop() === name));
      if (!rule) {
        c.game.noise(c.host, BALANCE.noise.sudoFail, c.host.ip, 'sudo violation');
        throw new CmdError(`${c.user} may not run ${name} as root. This incident will be reported.`);
      }
      if (!rule.nopasswd) {
        const pw = await c.ask(`[sudo] password for ${c.user}: `, true);
        if (!checkPassword(c.host, c.user, pw)) {
          c.game.noise(c.host, BALANCE.noise.sudoFail, c.host.ip, 'sudo failures');
          throw new CmdError('incorrect password');
        }
      }
      log(c.host, 'auth.log', `sudo: ${c.user} : COMMAND=${c.args.join(' ')}`, c.w.time);
      if (shell || (name === 'su' && c.args.length <= 2)) { enter(c.sh, c.frame, 'root', '/root'); gotRoot(c, 'root'); return; }
      return c.sh.invoke(c.args, c.stdin, c.out, c.err, { ...c.frame, user: 'root' });
    },
  },
  {
    name: 'exit', group: 'system', usage: 'exit', summary: 'Leave the current session. Hangs up when it is the last one on a host.',
    run(c) { if (!c.sh.pop()) c.out(dim('This is your own rig. There is nowhere to exit to.\n')); else c.out(green('logout') + '\n'); },
  },
];

function enter(sh: { push(f: Frame): void }, from: Frame, user: string, home: string) {
  sh.push({ ip: from.ip, user, cwd: home, conn: from.conn });
}
export function gotRoot(c: { host: { ip: string; role: string }; game: { learn(s: string): void; event(n: 'root', ip: string): void }; w: { known: Record<string, { root?: boolean }> } }, user: string) {
  if (user !== 'root' || c.host.role !== 'target') return;
  (c.w.known[c.host.ip] ??= {}).root = true;
  c.game.learn('root');
  c.game.event('root', c.host.ip);
}
