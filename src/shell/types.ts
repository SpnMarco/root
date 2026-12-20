import type { Conn, Game } from '../game/game';
import type { Fs } from '../world/fs';
import type { Host, World } from '../world/types';
import type { Shell } from './shell';

/** One level of `ssh`, `su` or exploit nesting. */
export interface Frame {
  ip: string;
  user: string;
  cwd: string;
  /** Present on remote frames. Frames on the same login share it. */
  conn?: Conn;
}

/** What a terminal window (or a test) provides to the shell. */
export interface ShellIO {
  write(text: string): void;
  /** Reads a line for prompts such as passwords. Rejects when interrupted. */
  readLine(prompt: string, hidden: boolean): Promise<string>;
  /** Full-screen editor. Resolves to null when the player quits without saving. */
  edit(name: string, text: string): Promise<string | null>;
  clear(): void;
  openApp(app: string): void;
}

export interface Ctx {
  name: string;
  args: string[];
  stdin: string | null;
  out(text: string): void;
  err(text: string): void;
  frame: Frame;
  host: Host;
  user: string;
  home: string;
  fs: Fs;
  sh: Shell;
  game: Game;
  w: World;
  path(p: string): string;
  sleep(seconds: number): Promise<void>;
  ask(prompt: string, hidden?: boolean): Promise<string>;
}

export interface Command {
  name: string;
  group: 'files' | 'system' | 'network' | 'attack' | 'rig';
  usage: string;
  summary: string;
  man?: string;
  /** Sub-commands, offered by tab completion. */
  subs?: string[];
  /** Takes a RAM slot while it runs. */
  heavy?: boolean;
  run(c: Ctx): void | number | Promise<void | number>;
}

export class CmdError extends Error {}
export class Interrupted extends Error {}
