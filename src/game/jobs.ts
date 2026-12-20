import { BALANCE } from '../data/balance';
import { rootFs, loggedIps } from '../world/hosts';
import { randomJob } from '../world/generate';
import type { Job, World } from '../world/types';

const read = (w: World, ip: string, path: string): string | null => {
  const h = w.hosts[ip];
  try { return h ? rootFs(h).read(path) : null; } catch { return null; }
};

/** Contracts are judged on world state, never on how the player got there. Returns what is missing. */
export function unmet(w: World, job: Job): string | null {
  const o = job.objective;
  if (o.type === 'steal') {
    for (const [, n] of rootFs(w.hosts[w.rigIp]!).walk('/home')) if (n.t === 'f' && n.data.includes(o.token)) return null;
    return 'the file is not on your rig yet';
  }
  if (o.type === 'alter') {
    const lines = (read(w, o.ip, o.path) ?? '').trim().split('\n');
    const col = lines[0]!.split(',').indexOf(o.column), row = lines.find((l) => l.split(',')[0] === o.row)?.split(',');
    if (!row || col < 0) return `record ${o.row} is gone, the client wanted it changed`;
    return row[col]?.trim() === o.value ? null : `the ${o.column} of ${o.row} is still "${row[col]}"`;
  }
  if (o.type === 'wipe') {
    const left = o.paths.filter((p) => read(w, o.ip, p) !== null).length;
    return left ? `${left === 1 ? 'a copy' : `${left} copies`} of the file still exist${left === 1 ? 's' : ''}` : null;
  }
  return (read(w, o.ip, o.path) ?? '').includes(o.text) ? null : 'the page does not show the message yet';
}

/** Every address that leads back to the player. */
const mine = (w: World) => [w.rigIp, ...w.relays];

export function trail(w: World, job: Job): string[] {
  const found = new Set<string>();
  for (const ip of job.hosts) {
    const h = w.hosts[ip];
    if (h) for (const x of loggedIps(h)) if (mine(w).includes(x)) found.add(x);
  }
  return [...found];
}

/** Missing or empty auth logs tell an investigator that somebody was here. */
export function logsWiped(w: World, job: Job): boolean {
  return job.hosts.some((ip) => w.hosts[ip] && !read(w, ip, '/var/log/auth.log')?.trim());
}

/** Follow the evidence relay by relay. True when it ends at the player's own rig. */
export function leadsHome(w: World, job: Job): boolean {
  const seen = new Set<string>(), queue = trail(w, job).map((ip) => ({ ip, next: job.hosts }));
  while (queue.length) {
    const { ip, next } = queue.pop()!;
    if (ip === w.rigIp) return true;
    if (seen.has(ip)) continue;
    seen.add(ip);
    for (const m of (read(w, ip, '/var/log/relay.log') ?? '').matchAll(/fwd from (\S+) to (\S+)/g)) {
      if (next.includes(m[2]!)) queue.push({ ip: m[1]!, next: [ip] });
    }
  }
  return false;
}

export function bonuses(w: World, job: Job): { label: string; amount: number }[] {
  const out: { label: string; amount: number }[] = [];
  if (!trail(w, job).length && !logsWiped(w, job)) out.push({ label: 'no trail left', amount: Math.round(job.pay * BALANCE.cleanBonus) });
  if (!job.hosts.some((ip) => w.hosts[ip]?.alarmed)) out.push({ label: 'no trace triggered', amount: Math.round(job.pay * BALANCE.quietBonus) });
  return out;
}

export const maxDifficulty = (w: World) => ([3, 2, 1].find((d) => w.rep >= BALANCE.repForDifficulty[d]!) ?? 1);

export function fillBoard(w: World, pick: () => number) {
  if (w.jobs.some((j) => j.tutorial && j.status !== 'done' && j.status !== 'failed')) return;
  const open = () => w.jobs.filter((j) => j.status === 'open').length;
  while (open() < BALANCE.boardSize) {
    const max = maxDifficulty(w), d = pick() < 0.6 ? max : 1 + Math.floor(pick() * max);
    // The first three slots never need a tool the player does not own.
    w.jobs.push(randomJob(w, d, open() < 3));
  }
}

export function dropHosts(w: World, job: Job) {
  for (const ip of job.hosts) { delete w.hosts[ip]; delete w.known[ip]; }
}
