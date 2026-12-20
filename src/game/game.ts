import { BALANCE } from '../data/balance';
import { marketItem, STARTER_RELAY } from '../data/market';
import { TECHNIQUES } from '../data/techniques';
import { THEMES } from '../data/themes';
import { BREACH_PASSWORDS } from '../data/words';
import { Shell } from '../shell/shell';
import { CmdError, type Frame, type ShellIO } from '../shell/types';
import { seedFile } from '../world/fs';
import { log, rootFs } from '../world/hosts';
import { makeRelay, resetRig } from '../world/generate';
import { Rng } from '../world/rng';
import type { Host, World } from '../world/types';
import type { Action, Result } from './actions';
import { bonuses, dropHosts, fillBoard, leadsHome, logsWiped, trail, unmet } from './jobs';
import { advanceTutorial, tutorialJob, type GameEvent } from './tutorial';

/** A live connection. `hops` are the addresses between the rig and the target, rig side first. */
export interface Conn { ip: string; hops: string[] }
export type Signal =
  | { kind: 'changed' }
  | { kind: 'toast'; level: 'info' | 'good' | 'warn' | 'bad'; text: string }
  | { kind: 'mail' }
  | { kind: 'trace' };

const silent: ShellIO = { write() {}, readLine: () => Promise.reject(new CmdError('no terminal')), edit: async () => null, clear() {}, openApp() {} };


export class Game {
  conns = new Set<Conn>();
  shells = new Set<Shell>();
  slotsUsed = 0;
  private clock = 0;
  private cronAt = 0;
  private timers: { at: number; go: () => void }[] = [];
  private listeners = new Set<(s: Signal) => void>();
  readonly rng: Rng;

  constructor(readonly w: World) {
    this.rng = new Rng(w);
    w.trace = null;
    if (!w.mail.length) {
      this.mail('vesper', 'First contract', [
        'You said you wanted in. So here is a small one to see if you have the hands for it.', '',
        'A bookshop, Larkspur Books, has a client list somebody will pay for. Their server is old and their staff is careless. I will talk you through it in the side window.', '',
        `The contract is number ${w.jobs[0]?.id ?? 1} on the job board. Type: jobs`, '',
        'Already know your way around? Type "jobs abandon 1" and the rest of the board opens up.', '', '- vesper'].join('\n'));
    }
  }

  // ---- signals ----
  subscribe(fn: (s: Signal) => void) { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; }
  private signal(s: Signal) { for (const l of [...this.listeners]) l(s); }
  changed() { this.signal({ kind: 'changed' }); }
  toast(level: 'info' | 'good' | 'warn' | 'bad', text: string) { this.signal({ kind: 'toast', level, text }); }
  mail(from: string, subject: string, body: string) {
    const id = this.w.mail.reduce((m, x) => Math.max(m, x.id), 0) + 1;
    this.w.mail.push({ id, from, subject, body, time: this.w.time, read: false });
    this.signal({ kind: 'mail' });
    this.toast('info', `New mail from ${from}: ${subject}`);
  }
  event(name: GameEvent['name'], ip?: string) {
    if (advanceTutorial(this.w, { name, ip })) this.changed();
  }
  learn(id: string) {
    if (this.w.notes.includes(id)) return;
    this.w.notes.push(id);
    this.toast('info', `Added to notes: ${TECHNIQUES[id]!.title}`);
  }

  // ---- time ----
  /** Resolves after simulated seconds. Only tick() moves this clock, so tests run instantly. */
  after(seconds: number): Promise<void> {
    return new Promise((go) => this.timers.push({ at: this.clock + seconds, go }));
  }
  tick(dt: number) {
    const { w } = this;
    if (w.over) return;
    this.clock += dt;
    const due = this.timers.filter((t) => t.at <= this.clock);
    this.timers = this.timers.filter((t) => t.at > this.clock);
    for (const t of due.sort((a, b) => a.at - b.at)) t.go();

    const busy = new Set([...this.conns].map((c) => c.ip));
    for (const h of Object.values(w.hosts)) if (h.alert > 0 && !busy.has(h.ip)) h.alert = Math.max(0, h.alert - BALANCE.alertDecayPerSec * dt);
    if (this.conns.size) w.time += dt * BALANCE.timeScale;
    if (this.clock - this.cronAt >= BALANCE.cronSeconds) { this.cronAt = this.clock; for (const ip of busy) this.cron(w.hosts[ip]); }
    this.tickTrace(dt);
    if (w.raid !== null) {
      w.raid -= dt;
      if (w.raid <= 0) this.lose('They came through the door at 4 in the morning. Your drives were intact, and so was the evidence.');
    }
  }
  private cron(h: Host | undefined) {
    if (!h || h.role !== 'target') return;
    let tab = '';
    try { tab = rootFs(h).read('/etc/crontab'); } catch { return; }
    for (const line of tab.split('\n')) {
      const m = /^(?:\S+\s+){5}(\S+)\s+(\S.*)$/.exec(line);
      if (!m || line.startsWith('#')) continue;
      const sh = new Shell(this, silent, { ip: h.ip, user: m[1]!, cwd: '/' }, true);
      void sh.run(m[2]!);
    }
  }

  // ---- network ----
  resolve(name: string, fromIp: string): string {
    const { hosts, rigIp } = this.w;
    if (name === 'localhost' || name === '127.0.0.1') return fromIp;
    if (hosts[name]) return name;
    const from = hosts[fromIp]!;
    const hit = Object.values(hosts).find((h) => h.domain === name || (h.hostname === name && (h.net === from.net || h.role !== 'target' || fromIp === rigIp && h.public)));
    if (hit) return hit.ip;
    if (/^\d+\.\d+\.\d+\.\d+$/.test(name)) return name;
    throw new CmdError(`could not resolve host: ${name}`);
  }
  /** The host at this address, if packets from `fromIp` can reach it. */
  reach(ip: string, fromIp: string): Host | undefined {
    const h = this.w.hosts[ip], from = this.w.hosts[fromIp]!;
    return h && (h.public || h.net === from.net) ? h : undefined;
  }
  /** The address a target sees. */
  sourceIp(f: Frame): string {
    return f.ip === this.w.rigIp ? this.w.bounce[this.w.bounce.length - 1] ?? this.w.rigIp : f.ip;
  }
  connect(ip: string, from: Frame): Conn {
    const { w } = this;
    const hops = from.ip === w.rigIp ? [...w.bounce] : from.conn ? [...from.conn.hops, from.ip] : [from.ip];
    if (from.ip === w.rigIp && !w.relays.includes(ip)) {
      w.bounce.forEach((r, i) => {
        const line = `fwd from ${w.bounce[i - 1] ?? w.rigIp} to ${w.bounce[i + 1] ?? ip}`, relay = w.hosts[r]!;
        // One line per route is enough evidence, and keeps the log readable.
        if (!rootFs(relay).exists('/var/log/relay.log') || !rootFs(relay).read('/var/log/relay.log').includes(line + '\n')) log(relay, 'relay.log', line, w.time);
      });
    }
    const c: Conn = { ip, hops: hops.filter((h) => h !== ip) };
    this.conns.add(c);
    const h = w.hosts[ip]!;
    if (h.alert >= BALANCE.alertMax) this.startTrace(h);
    return c;
  }
  hangup(c: Conn) {
    if (!this.conns.delete(c)) return;
    const t = this.w.trace;
    if (t && ![...this.conns].some((x) => x.ip === t.ip)) {
      this.w.trace = null;
      this.w.hosts[t.ip]!.alert = BALANCE.alertAfterEscape;
      this.toast('good', 'Connection dropped. The trace went cold. Let things cool down before you go back.');
      this.learn('escape');
    }
    if (![...this.conns].some((x) => x.ip === c.ip)) this.event('logout', c.ip);
    this.changed();
  }
  /** Run a tool that holds a connection only while it works. */
  async during<T>(ip: string, from: Frame, fn: () => Promise<T>): Promise<T> {
    const c = this.connect(ip, from);
    try { return await fn(); } finally { this.hangup(c); }
  }
  /** Suspicious activity. Enough of it starts a trace. */
  noise(h: Host, amount: number, source: string, why: string) {
    if (h.role !== 'target') return;
    h.alert += amount * (BALANCE.noiseBySecurity[h.security] ?? 1);
    if (h.security >= 2 && amount >= 5) log(h, 'ids.log', `ids: ${why} from ${source}`, this.w.time);
    if (h.alert >= BALANCE.alertMax) this.startTrace(h);
  }

  // ---- trace and consequences ----
  private startTrace(h: Host) {
    if (this.w.trace) return;
    const c = [...this.conns].find((x) => x.ip === h.ip);
    if (!c) return;
    h.alarmed = true;
    const seconds = (ip: string) => this.w.hosts[ip]?.traceSeconds ?? BALANCE.tracePivotHop;
    this.w.trace = {
      ip: h.ip, index: 0, progress: 0,
      stages: [{ ip: h.ip, seconds: BALANCE.traceTarget[h.security] ?? 45 }, ...[...c.hops].reverse().map((ip) => ({ ip, seconds: seconds(ip) }))],
    };
    this.signal({ kind: 'trace' });
    this.toast('bad', `TRACE STARTED by ${h.hostname}. Type exit to disconnect, or hurry.`);
    this.changed();
  }
  private tickTrace(dt: number) {
    const t = this.w.trace;
    if (!t) return;
    t.progress += dt;
    const stage = t.stages[t.index]!;
    if (t.progress < stage.seconds) return;
    t.progress -= stage.seconds;
    t.index++;
    const next = t.stages[t.index];
    if (next) { this.toast('bad', `TRACE reached ${this.w.hosts[next.ip]?.hostname ?? next.ip}. ${t.stages.length - t.index} hop${t.stages.length - t.index === 1 ? '' : 's'} left.`); return; }
    this.w.trace = null;
    this.w.hosts[t.ip]!.alert = BALANCE.alertAfterEscape;
    this.dropAll('Connection terminated by remote host. They have your address.');
    this.mail('NetWire', 'Police name address in breach', `Investigators say a live trace led them to ${this.w.rigIp}. "We are working on a warrant," said a spokesperson.\n\nTheir trace reached your rig while you were connected. Another mistake like this and they will come for you.`);
    this.addHeat(BALANCE.heat.traced);
  }
  private dropAll(reason: string) {
    this.conns.clear();
    for (const s of this.shells) { s.kick(reason); s.interrupt(); }
  }
  addHeat(n: number) {
    const { w } = this;
    w.heat = Math.max(0, Math.round(w.heat + n));
    if (w.heat >= BALANCE.heat.raidAt && w.raid === null) {
      w.raid = BALANCE.raidSeconds;
      this.mail('unknown', 'THEY ARE COMING', `A warrant was signed for your address. You have about ${BALANCE.raidSeconds} seconds.\n\nIf you own a self-destruct unit, this is what it is for: selfdestruct --confirm`);
      this.signal({ kind: 'trace' });
      this.toast('bad', `RAID IMMINENT: ${BALANCE.raidSeconds} seconds. Run selfdestruct --confirm if you have the unit.`);
    }
    this.changed();
  }
  private lose(reason: string) {
    this.w.over = reason;
    this.w.raid = null;
    this.w.trace = null;
    this.dropAll('Session closed.');
    this.changed();
  }
  pay(amount: number, note: string) {
    this.w.money += amount;
    this.w.ledger.push({ time: this.w.time, amount, note });
  }

  // ---- player actions ----
  dispatch(a: Action): Result {
    if (this.w.over) return { ok: false, text: 'The game is over.' };
    const r = this.act(a);
    this.changed();
    return r;
  }
  private act(a: Action): Result {
    const { w } = this, ok = (text: string) => ({ ok: true, text }), no = (text: string) => ({ ok: false, text });
    switch (a.type) {
      case 'jobs.accept': case 'jobs.complete': case 'jobs.abandon': {
        const job = w.jobs.find((j) => j.id === a.id);
        if (!job || job.status === 'done' || job.status === 'failed') return no(`no open contract with id ${a.id}`);
        if (a.type === 'jobs.accept') {
          if (job.status === 'active') return no('you already accepted this contract');
          job.status = 'active';
          w.known[job.entryIp] ??= {};
          this.event('accept');
          return ok(`Accepted #${job.id}: ${job.title}. Target: ${w.hosts[job.entryIp]!.domain} (${job.entryIp})`);
        }
        if (a.type === 'jobs.abandon') {
          if (job.status === 'open' && !job.tutorial) return no('you have not accepted that contract');
          if (job.status === 'active' && !job.tutorial) w.rep = Math.max(0, w.rep - 1);
          job.status = 'failed';
          this.fill();
          return ok(`Dropped #${job.id}.${job.tutorial ? ' The board is open: type jobs.' : ''}`);
        }
        if (job.status !== 'active') return no('accept the contract first');
        const missing = unmet(w, job);
        if (missing) return no(`not done yet: ${missing}`);
        const extra = bonuses(w, job);
        job.status = 'done';
        this.pay(job.pay, job.title);
        for (const b of extra) this.pay(b.amount, `Bonus: ${b.label}`);
        w.rep += job.difficulty;
        const total = extra.reduce((n, b) => n + b.amount, job.pay);
        this.event('complete');
        if (job.tutorial) {
          this.mail('vesper', 'Not bad', 'You have the hands for it. The public board is open to you now, so type jobs and pick your own work. Spend the money on gear: market.\n\nTwo rules. If a trace starts, get out. And sleep between jobs, investigators read logs while you rest and your heat cools down.\n\nI have something of my own to look into. Talk soon.\n\n- vesper');
        }
        this.fill();
        return ok(`Paid $${total}${extra.length ? ` (including bonus: ${extra.map((b) => b.label).join(', ')})` : ''}. Reputation +${job.difficulty}.`);
      }
      case 'mail.read': case 'mail.delete': {
        const m = w.mail.find((x) => x.id === a.id);
        if (!m) return no(`no message ${a.id}`);
        if (a.type === 'mail.delete') { w.mail = w.mail.filter((x) => x !== m); return ok('Deleted.'); }
        m.read = true;
        this.event('mail');
        return ok(m.body);
      }
      case 'market.buy': return this.buy(a.item);
      case 'bounce.clear': w.bounce = []; return ok('Route cleared. You now connect directly from your own address.');
      case 'bounce.add': case 'bounce.rm': case 'bounce.burn': {
        const ip = w.relays.find((r) => r === a.ip || w.hosts[r]!.hostname === a.ip);
        if (!ip) return no(`${a.ip} is not a relay you rent (see bounce list)`);
        if (a.type === 'bounce.add') {
          if (w.bounce.includes(ip)) return no('already in the route');
          w.bounce.push(ip);
          this.event('bounce');
          return ok(`Route: rig -> ${w.bounce.map((r) => w.hosts[r]!.hostname).join(' -> ')} -> target`);
        }
        if (a.type === 'bounce.rm') { w.bounce = w.bounce.filter((r) => r !== ip); return ok(`Removed ${w.hosts[ip]!.hostname} from the route.`); }
        return this.burn(ip);
      }
      case 'sleep': return this.sleep();
      case 'theme':
        if (!THEMES.includes(a.name)) return no(`unknown theme. Pick one of: ${THEMES.join(', ')}`);
        w.theme = a.name;
        return ok(`Theme set to ${a.name}.`);
      case 'selfdestruct': return this.selfDestruct();
    }
  }
  private fill() { fillBoard(this.w, () => this.rng.next()); }

  private buy(id: string): Result {
    const { w } = this, item = marketItem(id), no = (text: string) => ({ ok: false, text });
    if (!item) return no(`nothing called ${id} on the market`);
    if (this.owns(item.id)) return no('you already own that or something better');
    if (w.money < item.price) return no(`that costs $${item.price} and you have $${w.money}`);
    this.pay(-item.price, item.name);
    if (item.part) w.hw[item.part] = item.level!;
    else if (item.relay) { w.hosts[item.relay.ip] = makeRelay(this.rng, item.relay); w.relays.push(item.relay.ip); }
    else w.software.push(item.id);
    if (item.id === 'wordlist-big') seedFile(w.hosts[w.rigIp]!, '/usr/share/wordlists/breach-2030.txt', BREACH_PASSWORDS.join('\n') + '\n');
    this.fill();
    return { ok: true, text: `Bought ${item.name} for $${item.price}. $${w.money} left.` };
  }
  owns(id: string): boolean {
    const item = marketItem(id), { w } = this;
    if (!item) return false;
    if (item.part) return w.hw[item.part] >= item.level!;
    return item.relay ? w.relays.includes(item.relay.ip) : w.software.includes(item.id);
  }
  private burn(ip: string): Result {
    const { w } = this, name = w.hosts[ip]!.hostname, t = w.trace;
    const helps = !!t && t.stages.findIndex((s) => s.ip === ip) >= t.index;
    if ([...this.conns].some((c) => c.ip === ip)) return { ok: false, text: 'you are logged in there, exit first' };
    w.relays = w.relays.filter((r) => r !== ip);
    w.bounce = w.bounce.filter((r) => r !== ip);
    for (const c of this.conns) c.hops = c.hops.filter((h) => h !== ip);
    delete w.hosts[ip];
    if (t && helps) { t.stages = t.stages.filter((s) => s.ip !== ip); t.index = 0; t.progress = 0; }
    return { ok: true, text: `${name} is gone for good${helps ? ', and the trace has to start over' : ''}.` };
  }
  private sleep(): Result {
    const { w } = this;
    if (this.conns.size) return { ok: false, text: 'not while you are connected somewhere' };
    if (w.raid !== null) return { ok: false, text: 'they are at your door' };
    w.time += BALANCE.sleepHours * 3600;
    for (const h of Object.values(w.hosts)) h.alert = 0;
    this.addHeat(-BALANCE.heat.decayPerSleep);
    const news: string[] = [];
    for (const job of [...w.jobs]) {
      if (job.status === 'active' && job.deadline < w.time) {
        job.status = 'failed';
        w.rep = Math.max(0, w.rep - 1);
        this.mail(job.client, 'Too late', `"${job.title}" was due already. I gave it to someone else.`);
      }
      if (job.status === 'done' || job.status === 'failed') {
        const found = trail(w, job), home = leadsHome(w, job);
        if (home) news.push(`${job.org}: investigators followed the logs to ${w.rigIp}, your address. Heat +${BALANCE.heat.trailToRig}.`);
        else if (found.length) news.push(`${job.org}: the logs point to ${found.join(', ')}, and the trail ends there. Heat +${BALANCE.heat.trailToRelay}.`);
        else if (logsWiped(w, job)) news.push(`${job.org}: someone deleted whole log files, which made them look harder. Heat +${BALANCE.heat.wipedLogs}.`);
        this.addHeat(home ? BALANCE.heat.trailToRig : found.length ? BALANCE.heat.trailToRelay : logsWiped(w, job) ? BALANCE.heat.wipedLogs : 0);
      }
      if (job.status !== 'active' && (job.status !== 'open' || job.deadline < w.time)) { dropHosts(w, job); w.jobs = w.jobs.filter((j) => j !== job); }
    }
    if (news.length) this.mail('NetWire', 'Breach roundup', news.join('\n\n'));
    this.fill();
    return { ok: true, text: `You sleep for ${BALANCE.sleepHours} hours. Heat is ${w.heat}.` };
  }
  private selfDestruct(): Result {
    const { w } = this;
    if (!w.software.includes('selfdestruct')) return { ok: false, text: 'no self-destruct unit installed (market buy selfdestruct)' };
    this.dropAll('Rig wiped.');
    w.trace = null;
    for (const ip of w.relays) delete w.hosts[ip];
    for (const j of w.jobs) dropHosts(w, j);
    w.jobs = [];
    w.hw = { cpu: 1, gpu: 1, ram: 1, net: 1 };
    w.software = ['RDB-1042'];
    w.relays = [STARTER_RELAY.ip];
    w.bounce = [];
    w.hosts[STARTER_RELAY.ip] = makeRelay(this.rng, STARTER_RELAY);
    const lost = Math.round(w.money * (1 - BALANCE.selfDestructKeepsWallet));
    this.pay(-lost, 'Lost with the old rig');
    resetRig(w);
    for (const s of this.shells) { s.interrupt(); s.frames = [{ ip: w.rigIp, user: 'ghost', cwd: '/home/ghost' }]; }
    w.raid = null;
    w.heat = 10;
    this.fill();
    return { ok: true, text: 'Thermite does its work. You start over on a second-hand laptop with a new address. They found nothing.' };
  }
  tutorialActive() { return !!tutorialJob(this.w); }
}
