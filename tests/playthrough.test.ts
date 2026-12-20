import { describe, expect, it } from 'vitest';
import { BALANCE } from '../src/data/balance';
import { buildJob, type Entry, type Priv } from '../src/world/generate';
import { unmet } from '../src/game/jobs';
import { TUTORIAL, tutorialJob } from '../src/game/tutorial';
import type { Job, Objective } from '../src/world/types';
import { Player, settle } from './harness';

/** Skip the tutorial so the board opens. */
async function veteran(seed: number, software: string[] = []) {
  const p = new Player(seed);
  await p.type('jobs abandon 1');
  p.w.software.push(...software);
  await p.type(`bounce add ${p.w.relays[0]}`);
  return p;
}

/** Solve a contract the way a player would: only typed commands and what they print. */
async function solve(p: Player, job: Job, entry: Entry, priv: Priv) {
  const site = job.entryIp, relay = p.w.relays[0]!;
  await p.type(`jobs accept ${job.id}`);
  const staff = /<li>(\w+) \w+, office/.exec(await p.type(`curl ${site}/staff.html`))![1]!.toLowerCase();
  let pw = '';
  if (entry === 'weakpass') pw = /password: (\S+)/.exec(await p.type(`hydra -l ${staff} -P common.txt ssh://${site}`))![1]!;
  if (entry === 'leak') {
    expect(await p.type(`curl ${site}/robots.txt`)).toContain('/backup/');
    const f = /href="([^"]+)"/.exec(await p.type(`curl ${site}/backup/`))![1];
    pw = /ssh_pass = (\S+)/.exec(await p.type(`curl ${site}/backup/${f}`))![1]!;
  }
  if (pw) await p.type(`ssh ${staff}@${site}`, pw);
  else {
    expect(await p.type(`nmap -sV ${site}`)).toMatch(/FileNest|Halcyon|PressKit/);
    for (let i = 0; i < 12 && p.sh.frames.length < 2; i++) {
      await p.type(`exploit ${entry} ${site}`);
      p.w.hosts[site]!.alert = 0; // Luck is not what this test is about.
    }
  }
  expect(p.sh.frames.length).toBe(2);
  const me = (await p.type('whoami')).trim();

  if (priv === 'cron') {
    expect(await p.type('cat /etc/crontab')).toContain('/opt/scripts/backup.sh');
    await p.type(`echo "echo '${me} ALL=(ALL) NOPASSWD: ALL' >> /etc/sudoers" >> /opt/scripts/backup.sh`);
    await p.wait(BALANCE.cronSeconds + 1);
    await p.type('sudo -i');
  } else if (priv === 'sudocat') {
    expect(await p.type('sudo -l')).toContain('cat');
    await p.type('sudo cat /etc/shadow > /tmp/s');
    const root = /(\S+)\s+\(root\)/.exec(await p.type('john /tmp/s'))![1]!;
    await p.type('su root', root);
  } else if (priv === 'creds') {
    const cfg = await p.type('cat /opt/app/config.ini');
    await p.type(`su ${/user = (\S+)/.exec(cfg)![1]}`, /password = (\S+)/.exec(cfg)![1]!);
    await p.type('sudo -i', /password = (\S+)/.exec(cfg)![1]!);
  } else {
    expect(await p.type('uname -a')).toContain('5.4.');
    for (let i = 0; i < 12 && (await p.type('whoami')) !== 'root\n'; i++) { await p.type('exploit RDB-1407'); p.w.hosts[site]!.alert = 0; }
  }
  expect(await p.type('whoami')).toBe('root\n');

  if (job.hosts.length > 1) {
    const ip = /^(10\.\S+)/m.exec(await p.type('cat /etc/hosts'))![1]!;
    await p.type(`ssh ops@${ip}`);
    await p.type('sudo -i');
    expect(await p.type('hostname')).toContain('files01');
  }
  expect(unmet(p.w, job)).not.toBeNull();
  const o = job.objective;
  if (o.type === 'steal') await p.type(`download ${o.path}`);
  if (o.type === 'alter') await p.type(`sed -i '/^${o.row},/s/[^,]*$/${o.value}/' ${o.path}`);
  if (o.type === 'wipe') {
    const copies = (await p.type(`find / -name "${o.paths[0]!.split('/').pop()}"`)).trim().split('\n');
    expect(copies.length).toBe(2);
    await p.type(`rm ${copies.join(' ')}`);
  }
  if (o.type === 'deface') await p.type(`echo "<h1>${o.text}</h1>" > ${o.path}`);
  await p.type(`sed -i '/${relay}/d' /var/log/*.log`);
  while (p.sh.frames.length > 1) {
    if (p.sh.frame.user === 'root' && p.sh.frame.ip === site) await p.type(`sed -i '/${relay}/d' /var/log/*.log`);
    await p.type('exit');
  }
}

describe('tutorial', () => {
  it('can be finished by typing exactly what vesper says', async () => {
    const p = new Player(7);
    const job = tutorialJob(p.w)!, start = p.w.money;
    for (let guard = 0; tutorialJob(p.w) && guard < 20; guard++) {
      const at = p.w.tutorial, text = TUTORIAL[at]!.text(job, p.w);
      for (const [, cmd] of text.matchAll(/`([^`]+)`/g)) {
        if (cmd === 'jobs') continue;
        await p.type(cmd!, 'sunshine');
        if (TUTORIAL[at]!.on === 'logout') await p.type('exit');
      }
      await p.wait(TUTORIAL[at]!.on === 'sudoers' ? BALANCE.cronSeconds + 1 : 0);
      expect(p.w.tutorial, `stuck at: ${TUTORIAL[at]!.title}\n${p.output}`).toBeGreaterThan(at);
    }
    expect(job.status).toBe('done');
    expect(p.w.trace).toBeNull();
    // Base pay plus both bonuses: following the advice must be a clean, quiet job.
    expect(p.w.money - start).toBe(Math.round(300 * (1 + BALANCE.cleanBonus + BALANCE.quietBonus)));
    expect(p.w.jobs.filter((j) => j.status === 'open').length).toBe(BALANCE.boardSize);
  });
});

describe('every generated contract can be solved', () => {
  const types: Objective['type'][] = ['steal', 'alter', 'wipe', 'deface'];
  const entries: Entry[] = ['weakpass', 'leak', 'RDB-1042', 'RDB-1187', 'RDB-1260'];
  const privs: Priv[] = ['cron', 'creds', 'sudocat', 'kernel'];
  let seed = 100;
  for (const difficulty of [1, 2, 3]) for (const entry of entries) for (const priv of privs) {
    const type = types[seed % 4]!, s = seed++;
    it(`level ${difficulty} ${type} via ${entry} then ${priv}`, async () => {
      const p = await veteran(s, ['RDB-1187', 'RDB-1260', 'RDB-1407', ...(s % 2 ? ['wordlist-big'] : [])]);
      if (s % 2) { const { BREACH_PASSWORDS } = await import('../src/data/words'); const { seedFile } = await import('../src/world/fs'); seedFile(p.w.hosts[p.w.rigIp]!, '/usr/share/wordlists/breach.txt', BREACH_PASSWORDS.join('\n')); }
      const job = buildJob(p.w, { difficulty, type, entry, priv });
      p.w.jobs.push(job);
      await solve(p, job, entry, priv);
      expect(await p.type(`jobs complete ${job.id}`)).toContain('no trail left');
      await p.type('sleep');
      expect(p.w.heat).toBe(0);
    });
  }
});

describe('risk', () => {
  async function tripped(seed: number) {
    const p = await veteran(seed);
    const job = p.w.jobs.find((j) => j.status === 'open')!;
    await p.type(`jobs accept ${job.id}`);
    p.w.hosts[job.entryIp]!.alert = 99;
    return { p, job };
  }
  it('starts a trace on noise and drops it on disconnect', async () => {
    const { p, job } = await tripped(3);
    const run = p.type(`hydra -l nobody -P common.txt ssh://${job.entryIp}`);
    while (!p.w.trace) await settle();
    p.sh.interrupt();
    await run;
    expect(p.w.trace).toBeNull();
    expect(p.w.hosts[job.entryIp]!.alert).toBeGreaterThan(100);
    expect(p.w.notes).toContain('escape');
  });
  it('a finished trace kicks you out, and a second one brings a raid that ends the game', async () => {
    const { p, job } = await tripped(4);
    for (let i = 0; i < 2; i++) {
      p.sh.push({ ip: job.entryIp, user: 'root', cwd: '/', conn: p.game.connect(job.entryIp, p.sh.frame) });
      p.w.hosts[job.entryIp]!.alert = 99;
      await p.type('sudo -u'); // Anything: root sudo makes no noise.
      p.game.noise(p.w.hosts[job.entryIp]!, 5, 'x', 'test');
      expect(p.w.trace).not.toBeNull();
      await p.wait(60 + 30 + 1);
      expect(p.w.trace).toBeNull();
      expect(p.sh.frames.length).toBe(1);
    }
    expect(p.w.heat).toBe(120);
    expect(p.w.raid).not.toBeNull();
    await p.wait(BALANCE.raidSeconds + 1);
    expect(p.w.over).toBeTruthy();
  });
  it('a self-destruct unit survives the raid', async () => {
    const p = await veteran(5, ['selfdestruct']);
    p.w.rep = 6;
    p.game.addHeat(100);
    expect(p.w.raid).not.toBeNull();
    expect(await p.type('selfdestruct --confirm')).toContain('start over');
    await p.wait(BALANCE.raidSeconds + 1);
    expect(p.w.over).toBeNull();
    expect(p.w.rep).toBe(6);
    expect(await p.type('ls')).toContain('loot');
  });
  it('investigators follow dirty logs home overnight', async () => {
    const p = await veteran(6);
    const job = p.w.jobs.find((j) => j.status === 'open')!;
    await p.type(`jobs accept ${job.id}`);
    await p.type(`curl ${job.entryIp}`);
    await p.type(`jobs abandon ${job.id}`);
    await p.type('sleep');
    expect(p.w.heat).toBe(BALANCE.heat.trailToRig);
    expect(p.w.mail.at(-1)!.body).toContain(p.w.rigIp);
  });
  it('burning a relay restarts the trace', async () => {
    const { p, job } = await tripped(8);
    p.sh.push({ ip: job.entryIp, user: 'root', cwd: '/', conn: p.game.connect(job.entryIp, p.sh.frame) });
    p.game.noise(p.w.hosts[job.entryIp]!, 5, 'x', 'test');
    await p.wait(40);
    expect(await p.type(`bounce burn ${p.w.relays[0]}`)).toContain('start over');
    expect(p.w.trace!.progress).toBeLessThan(1);
    expect(p.w.trace!.stages.length).toBe(1);
  });
});

describe('world', () => {
  it('is reproducible from its seed and survives a save round trip', async () => {
    const a = await veteran(42), b = await veteran(42);
    expect(JSON.stringify(a.w)).toBe(JSON.stringify(b.w));
    const c = new Player(JSON.parse(JSON.stringify(a.w)));
    expect(await c.type('jobs')).toBe(await a.type('jobs'));
  });
  it('always offers work the player has the tools for', async () => {
    for (let s = 0; s < 40; s++) {
      const p = await veteran(1000 + s);
      const open = p.w.jobs.filter((j) => j.status === 'open');
      expect(open.length).toBe(BALANCE.boardSize);
      expect(open.every((j) => unmet(p.w, j) !== null)).toBe(true);
    }
  });
  it('sells gear', async () => {
    const p = await veteran(9);
    p.w.money = 5000;
    await p.type('market buy wordlist-big');
    expect(await p.type('ls /usr/share/wordlists')).toContain('breach-2030.txt');
    expect(await p.type('market buy cpu-2')).toContain('Bought');
    expect(await p.type('market buy cpu-2')).toContain('already own');
    await p.type('market buy relay-ru');
    expect(await p.type('ssh 91.213.8.40')).toContain('relay-ru-04');
    expect(await p.type('sudo cat /etc/hostname')).toContain('relay-ru-04');
  });
});
