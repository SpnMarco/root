import { Game } from '../src/game/game';
import { Shell } from '../src/shell/shell';
import { strip } from '../src/shell/ansi';
import { newWorld } from '../src/world/generate';
import type { World } from '../src/world/types';

/** A headless player: types commands, answers prompts, and fast-forwards the clock. */
export class Player {
  game: Game;
  sh: Shell;
  output = '';
  answers: string[] = [];
  editor: (text: string) => string | null = () => null;

  constructor(world: World | number = 1) {
    this.game = new Game(typeof world === 'number' ? newWorld(world) : world);
    this.sh = new Shell(this.game, {
      write: (s) => { this.output += s; },
      readLine: async () => this.answers.shift() ?? '',
      edit: async (_, text) => this.editor(text),
      clear: () => {},
      openApp: () => {},
    });
  }
  get w() { return this.game.w; }

  /** Run one line to completion and return what it printed. */
  async type(line: string, ...answers: string[]): Promise<string> {
    this.output = '';
    this.answers = answers;
    let done = false;
    const p = this.sh.run(line).finally(() => { done = true; });
    for (let i = 0; !done && i < 20000; i++) { await settle(); if (!done) this.game.tick(0.25); }
    if (!done) throw new Error(`command never finished: ${line}`);
    await p;
    return strip(this.output);
  }
  async wait(seconds: number) {
    for (let t = 0; t < seconds; t += 0.25) { this.game.tick(0.25); await settle(); }
  }
}
/** Let pending promises run. setImmediate is far faster than setTimeout here. */
export const settle = () => new Promise<void>((r) => (globalThis as unknown as { setImmediate(f: () => void): void }).setImmediate(r));
