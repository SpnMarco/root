import { CmdError } from '../shell/types';

export interface Flags { flags: Record<string, string | true>; rest: string[] }

/**
 * Splits arguments into flags and positionals. `values` lists flags that take a value (-p 22, -p22).
 * `words` lists multi-letter single-dash flags such as -sV, which must not be split into -s -V.
 */
export function parseFlags(args: string[], allowed: string, values = '', words: string[] = []): Flags {
  const flags: Flags['flags'] = {}, rest: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (a === '--') { rest.push(...args.slice(i + 1)); break; }
    if (a.startsWith('--')) {
      const [k, v] = a.slice(2).split(/=(.*)/s);
      flags[k!] = v ?? true;
      continue;
    }
    if (!a.startsWith('-') || a === '-') { rest.push(a); continue; }
    if (words.includes(a.slice(1))) { flags[a.slice(1)] = true; continue; }
    for (let j = 1; j < a.length; j++) {
      const ch = a[j]!;
      if (values.includes(ch)) {
        const v = a.slice(j + 1) || args[++i];
        if (v === undefined) throw new CmdError(`option -${ch} needs a value`);
        flags[ch] = v;
        break;
      }
      if (!allowed.includes(ch)) throw new CmdError(`unknown option -${ch} (try --help)`);
      flags[ch] = true;
    }
  }
  return { flags, rest };
}
export const str = (v: string | true | undefined): string | undefined => (typeof v === 'string' ? v : undefined);
