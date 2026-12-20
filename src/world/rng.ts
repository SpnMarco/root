/** Seeded generator (mulberry32). State lives in the save, so every world is reproducible. */
export class Rng {
  constructor(private s: { rng: number }) {}
  next(): number {
    let t = (this.s.rng = (this.s.rng + 0x6d2b79f5) | 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  int(min: number, max: number) { return min + Math.floor(this.next() * (max - min + 1)); }
  pick<T>(a: readonly T[]): T { return a[this.int(0, a.length - 1)]!; }
  hex(n: number) { return Array.from({ length: n }, () => this.int(0, 15).toString(16)).join(''); }
  ip() { return `${this.pick([23, 45, 62, 79, 103, 146, 194, 203])}.${this.int(10, 240)}.${this.int(2, 250)}.${this.int(10, 250)}`; }
}

/** In-game password hash. Not cryptography: it only has to look right and be checkable. */
export function hashPassword(pw: string, salt: string): string {
  let a = 0x811c9dc5, b = 0x1b873593;
  for (const ch of salt + pw + salt) {
    a = Math.imul(a ^ ch.charCodeAt(0), 0x01000193);
    b = Math.imul(b ^ a, 0x85ebca6b) ^ (b >>> 13);
  }
  return `$6$${salt}$${(a >>> 0).toString(16).padStart(8, '0')}${(b >>> 0).toString(16).padStart(8, '0')}`;
}
export function checkHash(pw: string, hash: string): boolean {
  const salt = hash.split('$')[2];
  return !!salt && hashPassword(pw, salt) === hash;
}
