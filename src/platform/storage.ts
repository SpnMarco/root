import { SAVE_VERSION } from '../world/generate';
import type { World } from '../world/types';

/** One IndexedDB slot. The desktop build will swap this file for one that writes to disk. */
const open = () => new Promise<IDBDatabase>((res, rej) => {
  const r = indexedDB.open('root-game', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('saves');
  r.onsuccess = () => res(r.result);
  r.onerror = () => rej(r.error);
});
async function store<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((res, rej) => {
      const r = fn(db.transaction('saves', mode).objectStore('saves'));
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
  } finally { db.close(); }
}

/** Upgrades an old save one version at a time. Add an entry whenever World changes shape. */
const MIGRATIONS: Record<number, (w: World) => void> = {};

export async function loadWorld(): Promise<World | null> {
  try {
    const raw = await store<string | undefined>('readonly', (s) => s.get('main'));
    if (!raw) return null;
    const w = JSON.parse(raw) as World;
    while (w.version < SAVE_VERSION) {
      const up = MIGRATIONS[w.version];
      if (!up) return null;
      up(w);
      w.version++;
    }
    return w.version === SAVE_VERSION ? w : null;
  } catch (e) {
    console.error('Could not load the save', e);
    return null;
  }
}
export const saveWorld = (w: World) => store('readwrite', (s) => s.put(JSON.stringify(w), 'main')).catch((e) => console.error('Could not save', e));
export const clearWorld = () => store('readwrite', (s) => s.delete('main')).catch((e) => console.error('Could not clear the save', e));
