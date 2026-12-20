import type { Job, World } from '../world/types';

export interface GameEvent {
  name: 'mail' | 'accept' | 'bounce' | 'scan' | 'web' | 'password' | 'login' | 'sudoers' | 'root' | 'download' | 'clean' | 'logout' | 'complete';
  ip?: string;
}
interface Step { on: GameEvent['name']; title: string; text: (j: Job, w: World) => string }

const exit = (w: World) => w.bounce[w.bounce.length - 1] ?? w.rigIp;
const file = (j: Job) => (j.objective.type === 'steal' ? j.objective.path : '');

/** Vesper's first contract. Each step waits for the event named in `on`. Commands are in `backticks`. */
export const TUTORIAL: Step[] = [
  { on: 'mail', title: 'Read your mail', text: () => 'Hey, it is vesper. I got you a first contract. Everything on this machine is a command. Type `mail read 1` and press Enter, or open Mail from the top panel.' },
  { on: 'accept', title: 'Take the contract', text: (j) => `The job board is called \`jobs\`. Look at the contract with \`jobs show ${j.id}\`, then take it with \`jobs accept ${j.id}\`.` },
  { on: 'bounce', title: 'Hide your address', text: (_, w) => `Never connect straight from home. You rent one relay, so route through it: \`bounce add ${w.relays[0]}\`. Now their logs show the relay and not you.` },
  { on: 'scan', title: 'Scan the target', text: (j) => `See what they expose: \`nmap -sV ${domain(j)}\`. Open ports are doors. Scans are noisy, so do not repeat them for fun. Press Tab to complete names.` },
  { on: 'web', title: 'Read their website', text: (j) => `Port 80 is a website. Read the source of their staff page: \`curl ${domain(j)}/staff.html\`. Look for usernames, and for comments people forgot to remove.` },
  { on: 'password', title: 'Guess the password', text: (j) => `The admin says mira uses a dictionary word. Let hydra try a list of them: \`hydra -l mira -P /usr/share/wordlists/common.txt ssh://${domain(j)}\`. Arrow up recalls old commands.` },
  { on: 'login', title: 'Log in', text: (j) => `That is your way in: \`ssh mira@${domain(j)}\`, then type the password hydra found. It stays hidden while you type. The prompt turns red when you are on someone else's machine.` },
  { on: 'sudoers', title: 'Find a way to root', text: (j) => `The file is ${file(j)}, but only root can read it. Look at \`cat /etc/crontab\`: root runs a script every minute, and \`ls -l /opt/scripts\` shows anyone can edit it. So add your own line: \`echo "usermod -aG sudo mira" >> /opt/scripts/backup.sh\`, then wait a few seconds.` },
  { on: 'root', title: 'Become root', text: () => 'Cron just ran your line as root, and mira is now an administrator. Become root with `sudo -i`, using the same password.' },
  { on: 'download', title: 'Take the file', text: (j) => `You own the box. Copy the file home: \`download ${file(j)}\`. It lands in ~/loot on your rig.` },
  { on: 'clean', title: 'Clean the logs', text: (_, w) => `Your relay's address is all over their logs. Delete every line that mentions it: \`sed -i '/${exit(w)}/d' /var/log/*.log\`. Deleting whole logs works too, but it looks suspicious.` },
  { on: 'logout', title: 'Get out', text: () => 'Leave with `exit`, once for root and once for mira. If a trace ever starts, this is also how you kill it. Fast.' },
  { on: 'complete', title: 'Get paid', text: (j) => `Report back: \`jobs complete ${j.id}\`. Leaving no trail earns a bonus.` },
];

const domain = (j: Job) => `${j.org.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.corp`;

export function tutorialJob(w: World): Job | undefined { return w.jobs.find((j) => j.tutorial && (j.status === 'open' || j.status === 'active')); }

export function advanceTutorial(w: World, e: GameEvent): boolean {
  const job = tutorialJob(w);
  if (!job && e.name !== 'complete') return false;
  if (e.ip && job && !job.hosts.includes(e.ip)) return false;
  // Doing a later step first is fine: the player clearly did not need the earlier hints.
  const at = TUTORIAL.findIndex((s, i) => i >= w.tutorial && s.on === e.name);
  if (at < 0) return false;
  // Every tool hangs up when it finishes, so hanging up only counts once the work is done.
  if (e.name === 'logout' && at !== w.tutorial) return false;
  w.tutorial = at + 1;
  return true;
}
