import { BALANCE } from '../data/balance';
import { STARTER_RELAY, STARTER_SOFTWARE, type RelaySpec } from '../data/market';
import { BREACH_PASSWORDS, COMMON_PASSWORDS, COMPANIES, FIRST_NAMES, LAST_NAMES } from '../data/words';
import { seedDir, seedFile } from './fs';
import { addUser, makeHost, makeKey, rootFs, stamp } from './hosts';
import { Rng } from './rng';
import type { Host, Job, Objective, World } from './types';

export const SAVE_VERSION = 1;
export const RIG_KEY = 'a17e90c4d2b8';

export function makeRelay(rng: Rng, spec: RelaySpec): Host {
  const h = makeHost({
    ip: spec.ip, hostname: spec.hostname, org: 'Rented relay', role: 'relay', traceSeconds: spec.traceSeconds,
    services: [{ port: 22, name: 'ssh', product: 'OpenSSH', version: '9.7' }],
  });
  addUser(h, rng, 'root', null);
  addUser(h, rng, 'ghost', null);
  seedFile(h, '/home/ghost/.ssh/authorized_keys', `ssh-ed25519 ${RIG_KEY} ghost@rig\n`, { owner: 'ghost' });
  rootFs(h).write('/etc/sudoers', 'ghost ALL=(ALL) NOPASSWD: ALL\n', true);
  seedFile(h, '/var/log/relay.log', '');
  return h;
}

export function makeRig(rng: Rng, ip: string): Host {
  const h = makeHost({ ip, hostname: 'rig', org: 'You', role: 'rig' });
  addUser(h, rng, 'root', null);
  addUser(h, rng, 'ghost', 'ghost');
  rootFs(h).write('/etc/sudoers', 'ghost ALL=(ALL) NOPASSWD: ALL\n', true);
  seedDir(h, '/home/ghost/loot', 'ghost');
  seedFile(h, '/home/ghost/.ssh/id_rsa', makeKey(RIG_KEY), { owner: 'ghost', mode: 0o600 });
  seedFile(h, '/home/ghost/readme.txt', 'Type `hint` when you are stuck and `help` for every command.\nFiles you steal land in ~/loot.\n', { owner: 'ghost' });
  seedFile(h, '/usr/share/wordlists/common.txt', COMMON_PASSWORDS.join('\n') + '\n');
  return h;
}

export function newWorld(seed: number): World {
  const w: World = {
    version: SAVE_VERSION, seed, rng: seed | 0, time: 0, nextId: 1, rigIp: '', hosts: {},
    money: BALANCE.startMoney, ledger: [{ time: 0, amount: BALANCE.startMoney, note: 'Savings' }], rep: 0, heat: 0,
    hw: { cpu: 1, gpu: 1, ram: 1, net: 1 }, software: [...STARTER_SOFTWARE], relays: [STARTER_RELAY.ip], bounce: [],
    known: {}, jobs: [], mail: [], notes: [], history: [], aliases: { ll: 'ls -la' }, theme: 'dark',
    trace: null, raid: null, tutorial: 0, over: null,
  };
  const rng = new Rng(w);
  w.rigIp = rng.ip();
  w.hosts[w.rigIp] = makeRig(rng, w.rigIp);
  w.hosts[STARTER_RELAY.ip] = makeRelay(rng, STARTER_RELAY);
  w.jobs.push(tutorialJob(w));
  return w;
}

export type Entry = 'weakpass' | 'leak' | 'RDB-1042' | 'RDB-1187' | 'RDB-1260';
export type Priv = 'cron' | 'creds' | 'sudocat' | 'kernel';
export interface JobSpec {
  difficulty: number;
  type: Objective['type'];
  entry: Entry;
  priv: Priv;
  company?: { name: string; industry: string };
  staff?: string;
  staffPassword?: string;
  doc?: string;
  /** Force whether the target file needs root to read. */
  locked?: boolean;
}

const ENTRIES: Record<number, Entry[]> = {
  1: ['weakpass', 'leak', 'RDB-1042'],
  2: ['weakpass', 'leak', 'RDB-1042', 'RDB-1187', 'RDB-1260'],
  3: ['leak', 'RDB-1042', 'RDB-1187', 'RDB-1260'],
};
const PRIVS: Record<number, Priv[]> = { 1: ['cron', 'creds', 'sudocat'], 2: ['cron', 'creds', 'sudocat', 'kernel'], 3: ['cron', 'creds', 'kernel'] };
const TYPES: Objective['type'][] = ['steal', 'alter', 'wipe', 'deface'];

/** Pick a random job. With `doable`, only pick something the player already owns the tools for. */
export function randomJob(w: World, difficulty: number, doable: boolean): Job {
  const rng = new Rng(w);
  const owns = (id: string) => !id.startsWith('RDB') || w.software.includes(id);
  const entries = ENTRIES[difficulty]!.filter((e) => !doable || owns(e));
  const privs = PRIVS[difficulty]!.filter((p) => !doable || p !== 'kernel' || owns('RDB-1407'));
  const busy = new Set(w.jobs.map((j) => j.org));
  const free = COMPANIES.filter((c) => !busy.has(c.name));
  return buildJob(w, {
    difficulty, type: rng.pick(TYPES), entry: rng.pick(entries), priv: rng.pick(privs), company: rng.pick(free.length ? free : COMPANIES),
  });
}

function tutorialJob(w: World): Job {
  const job = buildJob(w, {
    difficulty: 1, type: 'steal', entry: 'weakpass', priv: 'cron', locked: true,
    company: { name: 'Larkspur Books', industry: 'retail' }, staff: 'mira', staffPassword: 'sunshine', doc: 'client-list.csv',
  });
  job.tutorial = true;
  job.client = 'vesper';
  job.pay = 300;
  job.deadline = 30 * 86400;
  return job;
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-');

export function buildJob(w: World, spec: JobSpec): Job {
  const rng = new Rng(w);
  const { difficulty, entry, priv, type } = spec;
  const company = spec.company ?? rng.pick(COMPANIES);
  const short = slug(company.name).split('-')[0]!, domain = `${slug(company.name)}.corp`;
  const names = [...FIRST_NAMES].filter((n) => n !== spec.staff);
  const take = () => names.splice(rng.int(0, names.length - 1), 1)[0]!;
  const staff = spec.staff ?? take(), admin = take(), other = take();
  const common = () => rng.pick(COMMON_PASSWORDS.slice(5)), strong = () => `${rng.pick(LAST_NAMES)}-${rng.hex(6)}`;

  const net = `${short}-net-${rng.hex(4)}`;
  let ip = rng.ip();
  while (w.hosts[ip]) ip = rng.ip();
  const web = makeHost({
    ip, hostname: `${short}-web01`, domain, org: company.name, net, role: 'target', security: difficulty,
    kernel: priv === 'kernel' ? `5.4.${rng.int(0, 9)}` : '6.8.2',
  });
  w.hosts[ip] = web;

  // Services
  web.services.push({ port: 22, name: 'ssh', product: 'OpenSSH', version: '9.6' });
  web.services.push(entry === 'RDB-1187'
    ? { port: 80, name: 'http', product: 'Halcyon httpd', version: `2.${rng.int(0, 2)}.${rng.int(0, 9)}` }
    : { port: 80, name: 'http', product: 'Halcyon httpd', version: `3.1.${rng.int(0, 9)}` });
  if (entry === 'RDB-1042') web.services.unshift({ port: 21, name: 'ftp', product: 'FileNest FTP', version: `1.${rng.int(0, 3)}.${rng.int(0, 9)}` });
  if (entry === 'RDB-1260') web.services.push({ port: 8080, name: 'http-cms', product: 'PressKit CMS', version: `4.${rng.int(0, 1)}.${rng.int(0, 9)}` });
  if (difficulty > 1) web.services.push({ port: 3306, name: 'mysql', product: 'TallyDB', version: '8.2.1' });

  // Accounts
  const staffPw = spec.staffPassword ?? (entry === 'weakpass' ? common() : strong());
  const adminPw = strong();
  const rootPw = priv === 'sudocat' ? (w.software.includes('wordlist-big') && difficulty > 1 ? rng.pick(BREACH_PASSWORDS) : common()) : null;
  addUser(web, rng, 'root', rootPw);
  addUser(web, rng, staff, staffPw);
  addUser(web, rng, admin, adminPw);
  const lands = entry === 'RDB-1042' ? 'ftp' : entry.startsWith('RDB') ? 'www-data' : staff;
  if (lands !== staff) addUser(web, rng, lands, null, lands === 'ftp' ? '/srv/ftp' : '/var/www');
  const rfs = rootFs(web);
  rfs.write('/etc/sudoers', `${admin} ALL=(ALL) ALL\n`, true);

  // Website
  const cap = (s: string) => s[0]!.toUpperCase() + s.slice(1);
  seedFile(web, '/var/www/html/index.html', [
    `<html><head><title>${company.name}</title></head><body>`,
    `<h1>${company.name}</h1>`, `<p>Trusted ${company.industry} services since ${rng.int(1978, 2019)}.</p>`,
    '<a href="/staff.html">Our team</a>', '</body></html>', ''].join('\n'));
  seedFile(web, '/var/www/html/staff.html', [
    '<h1>Our team</h1>',
    `<li>${cap(admin)} ${cap(rng.pick(LAST_NAMES))}, IT administrator, ${admin}@${domain}</li>`,
    `<li>${cap(staff)} ${cap(rng.pick(LAST_NAMES))}, office manager, ${staff}@${domain}</li>`,
    `<li>${cap(other)} ${cap(rng.pick(LAST_NAMES))}, sales, ${other}@${domain}</li>`,
    ...(entry === 'weakpass' ? [`<!-- ${admin}: remind ${staff} to pick a real password, it is still a dictionary word -->`] : []), ''].join('\n'));
  if (entry === 'leak') {
    seedFile(web, '/var/www/html/robots.txt', 'User-agent: *\nDisallow: /backup/\n');
    seedFile(web, '/var/www/html/backup/deploy.conf.old', `# old deploy settings, delete me\nhost = ${web.hostname}\nssh_user = ${staff}\nssh_pass = ${staffPw}\n`);
  }

  // Way up to root
  seedFile(web, '/etc/crontab', '# m h dom mon dow user command\n');
  if (priv === 'cron') {
    seedFile(web, '/opt/scripts/backup.sh', '#!/bin/sh\n# nightly housekeeping\ndate > /var/log/backup.stamp\n', { mode: 0o777 });
    rfs.write('/etc/crontab', '* * * * * root /opt/scripts/backup.sh\n', true);
  }
  if (priv === 'sudocat') rfs.write('/etc/sudoers', `${lands} ALL=(root) NOPASSWD: /usr/bin/cat\n`, true);
  if (priv === 'creds') {
    seedFile(web, '/opt/app/config.ini', `[database]\nhost = localhost\nuser = ${admin}\npassword = ${adminPw}\n; same as the ssh login, do not tell the auditors\n`);
    seedFile(web, `/home/${staff}/.bash_history`, `ls\ncd /opt/app\ncat config.ini\nsu ${admin}\nexit\n`, { owner: staff, mode: 0o600 });
  }

  // Ordinary clutter
  const junk = (h: Host, path: string, data: string, owner = 'root') => seedFile(h, path, data, { owner });
  junk(web, `/home/${staff}/todo.txt`, `- order toner\n- ask ${admin} about the printer\n- book dentist\n`, staff);
  junk(web, `/home/${admin}/notes.md`, `# servers\n${web.hostname} is the public box.\nLogs are in /var/log, I check them every morning.\n`, admin);

  // Internal file server for the hardest jobs
  let target = web;
  const hosts = [ip];
  if (difficulty >= 3) {
    const inner = `10.${rng.int(1, 250)}.${rng.int(1, 250)}.${rng.int(10, 200)}`;
    const files = makeHost({
      ip: inner, hostname: `${short}-files01`, org: company.name, net, public: false, role: 'target', security: 2,
      services: [{ port: 22, name: 'ssh', product: 'OpenSSH', version: '9.6' }, { port: 445, name: 'smb', product: 'Samba', version: '4.19.2' }],
    });
    const key = rng.hex(12);
    addUser(files, rng, 'root', null);
    addUser(files, rng, 'ops', null);
    seedFile(files, '/home/ops/.ssh/authorized_keys', `ssh-ed25519 ${key} root@${web.hostname}\n`, { owner: 'ops' });
    rootFs(files).write('/etc/sudoers', 'ops ALL=(ALL) NOPASSWD: ALL\n', true);
    seedFile(web, '/root/.ssh/id_rsa', makeKey(key), { mode: 0o600 });
    seedFile(web, '/root/sync.sh', `#!/bin/sh\n# pull reports from the file server\nscp ops@${files.hostname}:/srv/reports/latest.csv /tmp/\n`);
    rfs.write('/etc/hosts', `${inner}\t${files.hostname}\n`, true);
    w.hosts[inner] = files;
    hosts.push(inner);
    target = files;
  }

  // Objective
  const locked = spec.locked ?? (difficulty > 1 || rng.next() < 0.5);
  const id = w.nextId++;
  const token = rng.hex(10);
  let objective: Objective, title: string, brief: string;
  const doc = spec.doc ?? rng.pick(['client-list.csv', 'payroll-q4.csv', 'board-minutes.txt', 'merger-memo.txt', 'pricing-2031.csv']);
  const body = `${company.name} / CONFIDENTIAL\nref ${token}\n` + Array.from({ length: 6 }, () => `${rng.pick(FIRST_NAMES)},${rng.pick(LAST_NAMES)},${rng.int(1000, 99999)}`).join('\n') + '\n';
  const where = target === web ? `their server ${domain}` : `their internal file server, somewhere behind ${domain}`;
  if (type === 'steal') {
    const path = `/srv/data/${doc}`;
    seedFile(target, path, body, { mode: locked ? 0o600 : 0o644, mb: rng.int(4, 8 + difficulty * 6) });
    objective = { type, ip: target.ip, path, token };
    title = `Copy ${doc} from ${company.name}`;
    brief = `I need a copy of ${doc}. It is on ${where}. Get it onto your rig and report back.`;
  } else if (type === 'alter') {
    const [file, column, from, to, what] = rng.pick(([
      ['students.csv', 'grade', 'F', 'A', 'student'], ['accounts.csv', 'balance', '-4200', '0', 'account'], ['customers.csv', 'status', 'blacklisted', 'active', 'customer'],
    ] as const).filter(([f]) => (f === 'students.csv') === (company.industry === 'education')));
    const ids = Array.from({ length: 7 }, (_, i) => 4400 + i * 13 + rng.int(0, 9));
    const pick = rng.pick(ids), path = `/srv/db/${file}`;
    seedFile(target, path, `id,name,${column}\n` + ids.map((n) => `${n},${rng.pick(FIRST_NAMES)} ${rng.pick(LAST_NAMES)},${n === pick ? from : rng.pick([from, to])}`).join('\n') + '\n');
    objective = { type, ip: target.ip, path, row: String(pick), column, value: to };
    title = `Change ${what === 'account' ? 'an' : 'a'} ${what} record at ${company.name}`;
    brief = `There is a ${file} on ${where}. Set the ${column} of ${what} ${pick} to exactly "${to}".`;
  } else if (type === 'wipe') {
    const paths = [`/srv/data/${doc}`, `/var/backups/${doc}`];
    for (const p of paths) seedFile(target, p, body, { mode: 0o600 });
    objective = { type, ip: target.ip, paths };
    title = `Destroy ${doc} at ${company.name}`;
    brief = `${doc} must disappear from ${where}. Every copy. They keep backups, so look for those too.`;
  } else {
    const line = rng.pick(['We sold your data', 'Ask us about the spill', 'Our customers deserve better']);
    const path = target === web ? '/var/www/html/index.html' : '/srv/intranet/index.html';
    if (target !== web) seedFile(target, path, `<h1>${company.name} intranet</h1>\n<p>Nothing new today.</p>\n`);
    objective = { type, ip: target.ip, path, text: line };
    title = `Deface ${company.name}`;
    brief = `Put the words "${line}" on the ${target === web ? `front page of ${domain}` : `intranet page on ${where}`} (index.html).`;
  }

  for (const h of hosts) backgroundLogs(rng, w.hosts[h]!, staff, w.time);

  const [lo, hi] = BALANCE.pay[difficulty]!;
  const intel = {
    weakpass: 'Someone in the office uses a dictionary word as a password.',
    leak: 'Their web developer is careless with old files.',
    'RDB-1042': 'They still run an ancient FileNest FTP server.',
    'RDB-1187': 'Their Halcyon web server has not been patched in years.',
    'RDB-1260': 'Their PressKit site on port 8080 is out of date.',
  }[entry];
  const job: Job = {
    id, title, client: rng.pick(['anon-7731', 'greywolf', 'mr_finch', 'kestrel', 'ladyada', 'no-reply']), org: company.name, brief,
    intel: priv === 'kernel' ? `${intel} The kernel is old too.` : intel,
    difficulty, pay: Math.round(rng.int(lo, hi) / 10) * 10, entryIp: ip, hosts, objective,
    deadline: w.time + BALANCE.jobDays * 86400, status: 'open',
  };
  return job;
}

function backgroundLogs(rng: Rng, h: Host, user: string, now: number) {
  let t = now - 40000, auth = '', web = '';
  for (let i = 0; i < 5; i++) {
    t += rng.int(2000, 7000);
    auth += `${stamp(t)} ${h.hostname} sshd: Accepted password for ${user} from ${h.public ? rng.ip() : `10.0.0.${rng.int(2, 90)}`}\n`;
    web += `${stamp(t + 60)} ${h.hostname} ${rng.ip()} "GET ${rng.pick(['/', '/staff.html', '/favicon.ico'])}" 200\n`;
  }
  seedFile(h, '/var/log/auth.log', auth);
  if (h.services.some((s) => s.name === 'http')) seedFile(h, '/var/log/access.log', web);
}

/** A fresh, weaker rig after a self-destruct. */
export function resetRig(w: World) {
  const rng = new Rng(w);
  delete w.hosts[w.rigIp];
  w.rigIp = rng.ip();
  w.hosts[w.rigIp] = makeRig(rng, w.rigIp);
}
