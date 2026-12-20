import { render } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { Game } from './game/game';
import { clearWorld, loadWorld, saveWorld } from './platform/storage';
import { DesktopView } from './ui/desktop';
import { wakeAudio } from './ui/sound';
import './ui/style.css';
import { Desktop } from './ui/windows';
import { newWorld } from './world/generate';
import type { World } from './world/types';

/** Drives the simulation and autosaves. Returns a function that stops both. */
function run(game: Game): () => void {
  let last = performance.now(), dirty = true;
  const off = game.subscribe(() => { dirty = true; });
  const tick = setInterval(() => {
    const now = performance.now();
    // Background tabs are throttled, so never let one late tick skip more than a second.
    game.tick(Math.min(1, (now - last) / 1000));
    last = now;
  }, 100);
  const save = () => {
    if (game.w.over) void clearWorld();
    else if (dirty || game.conns.size) void saveWorld(game.w);
    dirty = false;
  };
  const saver = setInterval(save, 2000);
  window.addEventListener('pagehide', save);
  return () => { off(); clearInterval(tick); clearInterval(saver); window.removeEventListener('pagehide', save); };
}

function App() {
  const [saved, setSaved] = useState<World | null | undefined>(undefined), [desk, setDesk] = useState<Desktop | null>(null), [sure, setSure] = useState(false);
  useEffect(() => { void loadWorld().then(setSaved); }, []);
  useEffect(() => (desk ? run(desk.game) : undefined), [desk]);
  const start = (w: World) => {
    wakeAudio();
    const d = new Desktop(new Game(w));
    if (import.meta.env.DEV) (window as unknown as { desk: Desktop }).desk = d;
    setDesk(d);
  };
  const fresh = () => { void clearWorld(); start(newWorld(Math.floor(Math.random() * 2 ** 31))); };
  if (desk) return <DesktopView key={desk.game.w.seed} desk={desk} onNewGame={fresh} />;
  if (saved === undefined) return null;
  return (
    <main class="boot">
      <h1>ROOT</h1>
      <p>Take jobs. Break in. Leave nothing behind.</p>
      <div class="row">
        {saved && <button class="primary" autofocus onClick={() => start(saved)}>Continue</button>}
        <button class={saved ? '' : 'primary'} autofocus={!saved} onClick={() => (saved && !sure ? setSure(true) : fresh())}>{sure ? 'Erase your save and start over?' : 'New game'}</button>
      </div>
      <p class="soft">One life per save. If you are caught, the save is gone. Everything here is fictional and simulated.</p>
    </main>
  );
}

render(<App />, document.getElementById('app')!);
