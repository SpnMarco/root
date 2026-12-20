import type { Command } from '../shell/types';
import { attack } from './attack';
import { files } from './files';
import { network } from './network';
import { rig } from './rig';
import { system } from './system';

export const COMMANDS: Command[] = [...rig, ...network, ...attack, ...files, ...system];

/** Other names people will reach for. */
const ALSO: Record<string, string> = { less: 'cat', more: 'cat', vi: 'nano', vim: 'nano', logout: 'exit', crack: 'john', bash: 'sh', scan: 'nmap', hosts: 'map', msfconsole: 'searchsploit' };
const byName = new Map(COMMANDS.map((c) => [c.name, c]));
export const findCommand = (name: string) => byName.get(name) ?? byName.get(ALSO[name] ?? '');
