import { BALANCE } from '../data/balance';
import { MARKET } from '../data/market';
import { TECHNIQUES } from '../data/techniques';
import type { Action } from '../game/actions';
import { THEMES } from '../data/themes';
import { bonuses, unmet } from '../game/jobs';
import { TUTORIAL, tutorialJob } from '../game/tutorial';
import { amber, bold, cyan, dim, green, red, table, wrapText } from '../shell/ansi';
import { CmdError, type Command, type Ctx } from '../shell/types';
import { stamp } from '../world/hosts';

export const APPS = ['terminal', 'mail', 'jobs', 'map', 'market', 'wallet', 'files', 'monitor', 'trace', 'vesper'];

function act(c: Ctx, a: Action) {
  const r = c.game.dispatch(a);
  if (!r.ok) throw new CmdError(r.text);
  c.out(wrapText(r.text) + '\n');
}
const number = (s: string | undefined) => {
  const n = Number(s);
  if (!s || !Number.isInteger(n)) throw new CmdError('give the number from the list');
  return n;
};
const days = (c: Ctx, t: number) => `${Math.max(0, Math.ceil((t - c.w.time) / 86400))} days`;
const badSub = (c: Ctx, usage: string) => new CmdError(`unknown sub-command ${c.args[0]}. Usage: ${usage}`);

export const rig: Command[] = [
  {
    name: 'hint', group: 'rig', usage: 'hint', summary: 'Suggest a next step for what you are doing now.',
    run(c) {
      const { w } = c, j = tutorialJob(w), step = TUTORIAL[w.tutorial];
      const say = (s: string) => c.out(wrapText(s).replace(/`([^`]+)`/g, (_, x: string) => cyan(x)) + '\n');
      if (w.raid !== null) return say(w.software.includes('selfdestruct') ? 'Run `selfdestruct --confirm` now.' : 'They are coming and you have no self-destruct unit. If you can afford one, `market buy selfdestruct`.');
      if (w.trace) return say('You are being traced. `exit` until you are back on your rig, or `bounce burn <ip>` to buy time.');
      if (j && step) return say(step.text(j, w));
      const job = w.jobs.find((x) => x.status === 'active');
      if (!job) return say('You have no contract. Read the board with `jobs` and take one with `jobs accept <id>`.');
      const k = w.known[job.entryIp] ?? {}, name = w.hosts[job.entryIp]!.domain, at = w.hosts[c.frame.ip]!;
      if (!unmet(w, job)) return say(bonuses(w, job).some((b) => b.label === 'no trail left') ? `Objective done and no trail left. Get out and run \`jobs complete ${job.id}\`.` : `Objective done. Clean your relay address out of /var/log if you can, then run \`jobs complete ${job.id}\`.`);
      if (!w.bounce.length) return say('You are about to connect from your own address. Set a route with `bounce add <relay>`. `bounce` lists the ones you rent.');
      if (!k.ports) return say(`Start with \`nmap -sV ${name}\` and \`curl ${name}/staff.html\`.`);
      if (!k.shell) return say(`Client intel: ${job.intel} Compare versions with \`searchsploit\`, read \`curl ${name}/robots.txt\`, and look for names on the staff page.`);
      if (at.role !== 'target') return say(`You have been inside ${name} before. Go back the same way.`);
      if (!k.root && c.user !== 'root') return say('You are in as a normal user. Try `sudo -l`, `cat /etc/crontab`, `find / -perm -o+w -type f`, `grep -ri pass /opt` and `uname -a`.');
      if (job.hosts.length > 1 && at.ip === job.entryIp) return say('The target is deeper inside. Look at `cat /etc/hosts` and `ls -la /root/.ssh`, then `ssh` onward from here.');
      return say(`You hold the machine. The client said: ${job.brief} \`find / -name "*.csv"\` finds files by name.`);
    },
  },
  {
    name: 'jobs', group: 'rig', usage: 'jobs [list | show <id> | accept <id> | complete <id> | abandon <id>]', summary: 'The job board.', subs: ['list', 'show', 'accept', 'complete', 'abandon'],
    man: 'Harder contracts appear as your reputation grows. Bonuses are paid when you leave no trace of your addresses in their logs, and when no trace was ever started.\n\nAbandoning a contract you accepted costs reputation.',
    run(c) {
      const [sub = 'list', id] = c.args, { w } = c;
      if (sub === 'list') {
        const list = w.jobs.filter((j) => j.status === 'open' || j.status === 'active');
        if (!list.length) { c.out('Nothing on the board.\n'); return; }
        c.out(table([['ID', 'LEVEL', 'PAY', 'DUE', 'STATUS', 'CONTRACT'], ...list.map((j) => [cyan(j.id), '*'.repeat(j.difficulty), green(`$${j.pay}`), days(c, j.deadline), j.status === 'active' ? amber('accepted') : 'open', j.title])]));
        c.out(dim('jobs show <id> for details\n'));
      } else if (sub === 'show') {
        const j = w.jobs.find((x) => x.id === number(id) && (x.status === 'open' || x.status === 'active'));
        if (!j) throw new CmdError(`no contract ${id}`);
        c.out(`${bold(j.title)}\n${table([['Client', j.client], ['Target', `${w.hosts[j.entryIp]!.domain} (${j.entryIp})`], ['Pay', `$${j.pay}`], ['Due in', days(c, j.deadline)], ['Level', '*'.repeat(j.difficulty)]])}\n${wrapText(j.brief)}\n${dim(`Intel: ${j.intel}`)}\nBonus: +${BALANCE.cleanBonus * 100}% for leaving no trail, +${BALANCE.quietBonus * 100}% if no trace starts.\n`);
      } else if (sub === 'accept' || sub === 'complete' || sub === 'abandon') act(c, { type: `jobs.${sub}`, id: number(id) });
      else throw badSub(c, this.usage);
    },
  },
  {
    name: 'mail', group: 'rig', usage: 'mail [list | read <id> | delete <id>]', summary: 'Read your messages.', subs: ['list', 'read', 'delete'],
    run(c) {
      const [sub = 'list', id] = c.args;
      if (sub === 'list') {
        if (!c.w.mail.length) { c.out('No mail.\n'); return; }
        c.out(table(c.w.mail.map((m) => [cyan(m.id), m.read ? ' ' : amber('new'), m.from, m.subject, dim(stamp(m.time).slice(0, -3))])));
      } else if (sub === 'read') {
        const m = c.w.mail.find((x) => x.id === number(id));
        if (m) c.out(`${bold(m.subject)}\n${dim(`from ${m.from}`)}\n\n`);
        act(c, { type: 'mail.read', id: number(id) });
      } else if (sub === 'delete') act(c, { type: 'mail.delete', id: number(id) });
      else throw badSub(c, this.usage);
    },
  },
  {
    name: 'market', group: 'rig', usage: 'market [list | buy <item>]', summary: 'Buy tools, exploits, relays and hardware.', subs: ['list', 'buy'],
    run(c) {
      const [sub = 'list', item] = c.args;
      if (sub === 'list') {
        for (const kind of ['software', 'exploit', 'relay', 'hardware'] as const) {
          c.out(bold(kind.toUpperCase()) + '\n');
          c.out(table(MARKET.filter((m) => m.kind === kind).map((m) => ['  ' + cyan(m.id), c.game.owns(m.id) ? green('owned') : c.w.money >= m.price ? `$${m.price}` : red(`$${m.price}`), m.desc])));
        }
        c.out(`You have ${green(`$${c.w.money}`)}. Buy with: market buy <item>\n`);
      } else if (sub === 'buy') { if (!item) throw new CmdError('buy what?'); act(c, { type: 'market.buy', item }); } else throw badSub(c, this.usage);
    },
  },
  {
    name: 'wallet', group: 'rig', usage: 'wallet', summary: 'Balance and recent transactions.',
    run(c) {
      c.out(`Balance ${green(`$${c.w.money}`)}\n`);
      c.out(table(c.w.ledger.slice(-12).map((l) => [dim(stamp(l.time).slice(0, -3)), l.amount < 0 ? red(`-$${-l.amount}`) : green(`+$${l.amount}`), l.note])));
    },
  },
  {
    name: 'hw', group: 'rig', usage: 'hw', summary: 'Show your hardware, tools, reputation and heat.',
    run(c) {
      const { w } = c, level = (n: number) => '#'.repeat(n) + dim('-'.repeat(4 - n));
      c.out(table([
        ['CPU', level(w.hw.cpu), `tools run ${BALANCE.hwSpeed[w.hw.cpu]}x`], ['GPU', level(w.hw.gpu), `cracking ${BALANCE.hwSpeed[w.hw.gpu]}x`],
        ['RAM', level(w.hw.ram), `${c.game.slotsUsed} of ${BALANCE.ramSlots[w.hw.ram]} tool slots used`], ['Uplink', level(w.hw.net), `${(BALANCE.megabytesPerSec * BALANCE.hwSpeed[w.hw.net]!).toFixed(1)} MB/s`],
        ['Tools', '', w.software.join(', ')], ['Reputation', '', w.rep], ['Heat', '', `${w.heat} of ${BALANCE.heat.raidAt}`],
      ]));
    },
  },
  {
    name: 'bounce', group: 'rig', usage: 'bounce [list | add <ip> | rm <ip> | clear | burn <ip>]', summary: 'Route your connections through relays.', subs: ['list', 'add', 'rm', 'clear', 'burn'],
    man: 'Targets only see the last relay in your route, and a trace has to walk back through every one. Order matters little, length matters a lot.\n\nRelays keep logs too. Investigators who reach one will read /var/log/relay.log, so log in (ssh <relay ip>) and clean it after a messy job.\n\nburn destroys a relay for good. During a trace that forces it to start over.',
    run(c) {
      const [sub = 'list', ip] = c.args, { w } = c;
      if (sub === 'list') {
        c.out(table([['RELAY', 'ADDRESS', 'ADDS', 'IN ROUTE'], ...w.relays.map((r) => [w.hosts[r]!.hostname, cyan(r), `${w.hosts[r]!.traceSeconds} s`, w.bounce.includes(r) ? green(`hop ${w.bounce.indexOf(r) + 1}`) : '-'])]));
        c.out(`Route: rig -> ${w.bounce.map((r) => w.hosts[r]!.hostname + ' -> ').join('')}target${w.bounce.length ? '' : red('  (direct, your own address is exposed)')}\n`);
      } else if (sub === 'clear') act(c, { type: 'bounce.clear' });
      else if (sub === 'add' || sub === 'rm' || sub === 'burn') { if (!ip) throw new CmdError('which relay? (see bounce list)'); act(c, { type: `bounce.${sub}`, ip }); } else throw badSub(c, this.usage);
    },
  },
  {
    name: 'map', group: 'rig', usage: 'map', summary: 'List the hosts you know about.',
    run(c) {
      const { w } = c, rows = Object.entries(w.known).filter(([ip]) => w.hosts[ip]);
      if (!rows.length) { c.out('You know no hosts yet. Accept a contract or scan something.\n'); return; }
      c.out(table([['ADDRESS', 'NAME', 'OWNER', 'PORTS', 'ACCESS'], ...rows.map(([ip, k]) => [cyan(ip), w.hosts[ip]!.domain ?? w.hosts[ip]!.hostname, w.hosts[ip]!.org, k.ports?.join(',') ?? '?', k.root ? red('root') : k.shell ? amber('user') : '-'])]));
    },
  },
  {
    name: 'trace', group: 'rig', usage: 'trace', summary: 'Show the active trace, if there is one.',
    run(c) {
      const t = c.w.trace;
      if (!t) { c.out(green('No active trace.\n')); return; }
      const left = t.stages.slice(t.index).reduce((n, s) => n + s.seconds, 0) - t.progress;
      c.out(red(`TRACE ${t.stages.map((s, i) => (i < t.index ? `[${c.w.hosts[s.ip]?.hostname ?? s.ip}]` : c.w.hosts[s.ip]?.hostname ?? s.ip)).join(' <- ')} <- rig   ${Math.ceil(left)} s left\n`));
    },
  },
  {
    name: 'notes', group: 'rig', usage: 'notes', summary: 'What you have learned so far.',
    run(c) {
      if (!c.w.notes.length) { c.out('Empty. Techniques are written down the first time you use them.\n'); return; }
      for (const n of c.w.notes) c.out(`${bold(TECHNIQUES[n]!.title)}\n  ${TECHNIQUES[n]!.text}\n`);
    },
  },
  {
    name: 'sleep', group: 'rig', usage: 'sleep', summary: `Rest for ${BALANCE.sleepHours} hours. Heat cools, investigators work.`,
    man: 'Time only passes while you are connected or asleep. During the night investigators read the logs of every place you hit, so clean up before you go to bed.',
    run: (c) => act(c, { type: 'sleep' }),
  },
  { name: 'open', group: 'rig', usage: `open <${APPS.join('|')}>`, summary: 'Open a desktop app.', subs: APPS, run(c) { if (!APPS.includes(c.args[0] ?? '')) throw new CmdError(`usage: ${this.usage}`); c.sh.io.openApp(c.args[0]!); } },
  { name: 'theme', group: 'rig', usage: `theme <${THEMES.join('|')}>`, summary: 'Change the terminal colours.', subs: THEMES, run: (c) => act(c, { type: 'theme', name: c.args[0] ?? '' }) },
  {
    name: 'selfdestruct', group: 'rig', usage: 'selfdestruct --confirm', summary: 'Wipe your rig. You keep your reputation, notes and a little cash.',
    run(c) { if (c.args[0] !== '--confirm') throw new CmdError('this destroys your hardware, tools and files. Run selfdestruct --confirm if you mean it'); act(c, { type: 'selfdestruct' }); },
  },
];
