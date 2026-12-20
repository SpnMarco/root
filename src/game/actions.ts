/**
 * The player actions the GUI and the terminal share. Both build one of these and hand it to
 * Game.dispatch, so a button and its command can never disagree.
 */
export type Action =
  | { type: 'jobs.accept' | 'jobs.complete' | 'jobs.abandon'; id: number }
  | { type: 'mail.read' | 'mail.delete'; id: number }
  | { type: 'market.buy'; item: string }
  | { type: 'bounce.add' | 'bounce.rm' | 'bounce.burn'; ip: string }
  | { type: 'bounce.clear' }
  | { type: 'sleep' }
  | { type: 'theme'; name: string }
  | { type: 'selfdestruct' };

export interface Result { ok: boolean; text: string }

/** The terminal equivalent, shown in the GUI status line. */
export function commandFor(a: Action): string {
  switch (a.type) {
    case 'jobs.accept': case 'jobs.complete': case 'jobs.abandon': case 'mail.read': case 'mail.delete':
      return `${a.type.replace('.', ' ')} ${a.id}`;
    case 'market.buy': return `market buy ${a.item}`;
    case 'bounce.add': case 'bounce.rm': case 'bounce.burn': return `${a.type.replace('.', ' ')} ${a.ip}`;
    case 'bounce.clear': return 'bounce clear';
    case 'sleep': return 'sleep';
    case 'theme': return `theme ${a.name}`;
    case 'selfdestruct': return 'selfdestruct --confirm';
  }
}
