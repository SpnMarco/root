import type { DirNode, FileNode, FsNode, Host } from './types';

export class FsError extends Error {}

const has = (d: DirNode, k: string) => Object.prototype.hasOwnProperty.call(d.kids, k);
const ENOENT = 'No such file or directory', EACCES = 'Permission denied';

export function normalize(path: string, cwd: string): string {
  const out: string[] = [];
  for (const p of (path.startsWith('/') ? path : `${cwd}/${path}`).split('/')) {
    if (!p || p === '.') continue;
    if (p === '..') out.pop();
    else out.push(p);
  }
  return '/' + out.join('/');
}
export const basename = (p: string) => p.split('/').filter(Boolean).pop() ?? '/';
export const dirname = (p: string) => '/' + p.split('/').filter(Boolean).slice(0, -1).join('/');
export const join = (d: string, n: string) => (d === '/' ? `/${n}` : `${d}/${n}`);
export const dir = (owner = 'root', mode = 0o755): DirNode => ({ t: 'd', owner, mode, kids: {} });

/** A user's view of one host's filesystem. Root skips permission checks. */
export class Fs {
  constructor(private host: Pick<Host, 'fs'>, readonly user: string, private now = 0) {}

  can(n: FsNode, bit: 4 | 2 | 1): boolean {
    if (this.user === 'root') return true;
    return (((n.owner === this.user ? n.mode >> 6 : n.mode) & 7) & bit) !== 0;
  }
  /** Returns undefined when the path does not exist; throws when it may not be looked at. */
  find(path: string): FsNode | undefined {
    let n: FsNode = this.host.fs;
    for (const p of path.split('/').filter(Boolean)) {
      if (n.t !== 'd') throw new FsError(`${path}: Not a directory`);
      if (!this.can(n, 1)) throw new FsError(`${path}: ${EACCES}`);
      if (!has(n, p)) return undefined;
      n = n.kids[p]!;
    }
    return n;
  }
  exists(path: string): boolean { try { return !!this.find(path); } catch { return false; } }
  isDir(path: string): boolean { try { return this.find(path)?.t === 'd'; } catch { return false; } }
  stat(path: string): FsNode {
    const n = this.find(path);
    if (!n) throw new FsError(`${path}: ${ENOENT}`);
    return n;
  }
  list(path: string): [string, FsNode][] {
    const n = this.stat(path);
    if (n.t !== 'd') return [[basename(path), n]];
    if (!this.can(n, 4)) throw new FsError(`${path}: ${EACCES}`);
    return Object.entries(n.kids).sort((a, b) => (a[0] < b[0] ? -1 : 1));
  }
  file(path: string): FileNode {
    const n = this.stat(path);
    if (n.t === 'd') throw new FsError(`${path}: Is a directory`);
    if (!this.can(n, 4)) throw new FsError(`${path}: ${EACCES}`);
    return n;
  }
  read(path: string): string { return this.file(path).data; }
  private parent(path: string): DirNode {
    const d = this.stat(dirname(path));
    if (d.t !== 'd') throw new FsError(`${path}: Not a directory`);
    if (!this.can(d, 2)) throw new FsError(`${path}: ${EACCES}`);
    return d;
  }
  private put(path: string, node: FsNode) {
    const name = basename(path);
    if (name === '/' || name === '__proto__') throw new FsError(`${path}: Invalid file name`);
    this.parent(path).kids[name] = node;
  }
  write(path: string, data: string, append = false) {
    if (path === '/dev/null') return;
    const n = this.find(path);
    if (!n) return this.put(path, { t: 'f', owner: this.user, mode: 0o644, data, mtime: this.now });
    if (n.t === 'd') throw new FsError(`${path}: Is a directory`);
    if (!this.can(n, 2)) throw new FsError(`${path}: ${EACCES}`);
    n.data = append ? n.data + data : data;
    n.mtime = this.now;
  }
  mkdir(path: string, parents = false) {
    if (parents && path !== '/' && !this.find(dirname(path))) this.mkdir(dirname(path), true);
    const n = this.find(path);
    if (n) { if (parents && n.t === 'd') return; throw new FsError(`${path}: File exists`); }
    this.put(path, dir(this.user));
  }
  remove(path: string, recursive = false) {
    const n = this.stat(path);
    if (path === '/') throw new FsError('refusing to remove /');
    if (n.t === 'd' && !recursive) throw new FsError(`${path}: Is a directory`);
    delete this.parent(path).kids[basename(path)];
  }
  /** Copy a readable node, giving ownership to the current user. */
  clone(path: string): FsNode {
    const n = this.stat(path);
    if (n.t === 'f') return { ...this.file(path), owner: this.user, mode: n.mode | 0o600, mtime: this.now };
    const out = dir(this.user, n.mode | 0o700);
    for (const [k] of this.list(path)) out.kids[k] = this.clone(join(path, k));
    return out;
  }
  place(path: string, node: FsNode) {
    const old = this.find(path);
    if (old?.t === 'f' && node.t === 'f') {
      this.write(path, node.data);
      if (node.mb) old.mb = node.mb; else delete old.mb;
    } else this.put(path, node);
  }
  chmod(path: string, mode: string) {
    const n = this.stat(path);
    if (this.user !== 'root' && n.owner !== this.user) throw new FsError(`${path}: Operation not permitted`);
    if (/^[0-7]{3,4}$/.test(mode)) { n.mode = parseInt(mode.slice(-3), 8); return; }
    const m = /^([ugoa]*)([+-])([rwx]+)$/.exec(mode);
    if (!m) throw new FsError(`invalid mode: ${mode}`);
    const who = m[1] || 'a';
    let bits = 0;
    for (const ch of m[3]!) {
      const b = { r: 4, w: 2, x: 1 }[ch]!;
      if (/[ua]/.test(who)) bits |= b << 6;
      if (/[ga]/.test(who)) bits |= b << 3;
      if (/[oa]/.test(who)) bits |= b;
    }
    n.mode = m[2] === '+' ? n.mode | bits : n.mode & ~bits;
  }
  /** Depth-first walk that silently skips directories this user cannot open. */
  *walk(path: string): Generator<[string, FsNode]> {
    const n = this.stat(path);
    yield [path, n];
    if (n.t !== 'd' || !this.can(n, 4) || !this.can(n, 1)) return;
    for (const k of Object.keys(n.kids).sort()) yield* this.walk(join(path, k));
  }
}

/** Lay down a file while generating a world, creating parent directories. */
export function seedFile(host: Pick<Host, 'fs'>, path: string, data: string, opt: { owner?: string; mode?: number; mb?: number; mtime?: number } = {}) {
  let d = host.fs;
  for (const p of path.split('/').filter(Boolean).slice(0, -1)) d = (d.kids[p] ??= dir()) as DirNode;
  d.kids[basename(path)] = { t: 'f', owner: opt.owner ?? 'root', mode: opt.mode ?? 0o644, data, mtime: opt.mtime ?? 0, ...(opt.mb ? { mb: opt.mb } : {}) };
}
export function seedDir(host: Pick<Host, 'fs'>, path: string, owner = 'root', mode = 0o755) {
  let d = host.fs;
  for (const p of path.split('/').filter(Boolean)) d = (d.kids[p] ??= dir()) as DirNode;
  d.owner = owner;
  d.mode = mode;
}
