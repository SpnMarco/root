import { dir, Fs, seedDir, seedFile } from './fs';
import { checkHash, hashPassword, Rng } from './rng';
import type { Host, Service } from './types';

export const rootFs = (h: Host, now = 0) => new Fs(h, 'root', now);

export function makeHost(p: Pick<Host, 'ip' | 'hostname' | 'org' | 'role'> & Partial<Host>): Host {
  const h: Host = {
    net: p.ip, public: true, security: 1, kernel: '6.8.2', services: [], alert: 0, alarmed: false, fs: dir(), ...p,
  };
  seedDir(h, '/tmp', 'root', 0o777);
  seedDir(h, '/home');
  seedDir(h, '/root', 'root', 0o700);
  seedFile(h, '/etc/hostname', h.hostname + '\n');
  seedFile(h, '/etc/hosts', `127.0.0.1\tlocalhost\n${h.ip}\t${h.hostname}\n`);
  seedFile(h, '/etc/passwd', 'root:x:0:0:root:/root:/bin/bash\n');
  seedFile(h, '/etc/shadow', '', { mode: 0o600 });
  seedFile(h, '/etc/sudoers', 'root ALL=(ALL:ALL) ALL\n', { mode: 0o600 });
  seedFile(h, '/var/log/auth.log', '');
  return h;
}

/** Accounts live in /etc/passwd and /etc/shadow, so editing those files really changes who can log in. */
export function addUser(h: Host, rng: Rng, name: string, password: string | null, home = `/home/${name}`) {
  const fs = rootFs(h);
  if (name !== 'root') {
    const uid = 1000 + fs.read('/etc/passwd').split('\n').length - 2;
    fs.write('/etc/passwd', `${name}:x:${uid}:${uid}::${home}:/bin/bash\n`, true);
    if (!fs.exists(home)) seedDir(h, home, name);
  }
  fs.write('/etc/shadow', `${name}:${password === null ? '*' : hashPassword(password, rng.hex(8))}:21000:0:99999:7:::\n`, true);
}

const text = (h: Host, path: string) => { try { return rootFs(h).read(path); } catch { return ''; } };

export function homeOf(h: Host, user: string): string | undefined {
  return text(h, '/etc/passwd').split('\n').find((l) => l.split(':')[0] === user)?.split(':')[5];
}
export function checkPassword(h: Host, user: string, pw: string): boolean {
  if (!homeOf(h, user)) return false;
  const hash = text(h, '/etc/shadow').split('\n').find((l) => l.split(':')[0] === user)?.split(':')[1];
  return !!hash && checkHash(pw, hash);
}

export interface SudoRule { nopasswd: boolean; commands: string[] }
export function sudoRules(h: Host, user: string): SudoRule[] {
  return text(h, '/etc/sudoers').split('\n').flatMap((l) => {
    const m = /^(\S+)\s+ALL\s*=\s*(?:\([^)]*\))?\s*(NOPASSWD:)?\s*(\S.*)$/.exec(l.trim());
    return m && m[1] === user ? [{ nopasswd: !!m[2], commands: m[3]!.split(',').map((c) => c.trim()) }] : [];
  });
}

export const keyId = (pem: string) => /keyid:([0-9a-f]+)/.exec(pem)?.[1];
export const makeKey = (id: string) => `-----BEGIN OPENSSH PRIVATE KEY-----\nkeyid:${id}\n-----END OPENSSH PRIVATE KEY-----\n`;
export function keyOpens(h: Host, user: string, pem: string): boolean {
  const id = keyId(pem), home = homeOf(h, user);
  return !!id && !!home && text(h, `${home}/.ssh/authorized_keys`).split('\n').some((l) => l.split(/\s+/)[1] === id);
}

export const service = (h: Host, name: string): Service | undefined => h.services.find((s) => s.name === name);

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const two = (n: number) => String(n).padStart(2, '0');
/** World time is seconds since this in-game moment. */
const EPOCH = Date.UTC(2031, 2, 3, 20, 0, 0);
export function stamp(time: number): string {
  const d = new Date(EPOCH + time * 1000);
  return `${MONTHS[d.getUTCMonth()]} ${two(d.getUTCDate())} ${two(d.getUTCHours())}:${two(d.getUTCMinutes())}:${two(d.getUTCSeconds())}`;
}

export function log(h: Host, file: string, line: string, time: number) {
  const path = `/var/log/${file}`, entry = `${stamp(time)} ${h.hostname} ${line}\n`, fs = rootFs(h, time);
  if (fs.exists(path)) fs.write(path, entry, true);
  else seedFile(h, path, entry, { mtime: time });
}

/** IPs mentioned anywhere in a host's logs. This is the evidence investigators follow. */
export function loggedIps(h: Host): Set<string> {
  const out = new Set<string>(), fs = rootFs(h);
  if (!fs.exists('/var/log')) return out;
  for (const [, n] of fs.walk('/var/log')) {
    if (n.t === 'f') for (const m of n.data.matchAll(/\d+\.\d+\.\d+\.\d+/g)) out.add(m[0]);
  }
  return out;
}
