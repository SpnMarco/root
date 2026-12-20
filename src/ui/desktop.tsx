import { useEffect, useReducer, useRef, useState } from 'preact/hooks';
import { BALANCE } from '../data/balance';
import { stamp } from '../world/hosts';
import { Files, Jobs, Mail, Market, Monitor, NetworkMap, TraceMonitor, Vesper, Wallet } from './apps';
import { isMuted, sounds, toggleMute } from './sound';
import { TerminalApp } from './terminal';
import { APP_INFO, type AppId, type Desktop, type Win } from './windows';

const VIEWS = { mail: Mail, jobs: Jobs, map: NetworkMap, market: Market, wallet: Wallet, files: Files, monitor: Monitor, trace: TraceMonitor, vesper: Vesper };
const KEYS: Record<string, AppId> = { Enter: 'terminal', KeyM: 'mail', KeyJ: 'jobs', KeyN: 'map', KeyB: 'market' };

export function DesktopView({ desk, onNewGame }: { desk: Desktop; onNewGame: () => void }) {
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const area = useRef<HTMLDivElement>(null), { game } = desk, { w } = game;

  useEffect(() => {
    const measure = () => desk.resize(area.current!.clientWidth, area.current!.clientHeight);
    const offs = [desk.subscribe(() => redraw(0)), game.subscribe((s) => {
      if (s.kind === 'toast') { desk.toast(s.level, s.text); sounds[s.level](); }
      else redraw(0);
    })];
    // After subscribing, or the first windows would not be drawn until something else happens.
    measure();
    if (!desk.wins.length) desk.defaultLayout();
    const watch = new ResizeObserver(measure);
    watch.observe(area.current!);
    // The clock, trace bars and alert meters move without any event.
    const beat = setInterval(() => { if (game.conns.size || game.w.trace || game.w.raid !== null) redraw(0); }, 250);
    const pulse = setInterval(() => {
      const t = game.w.trace;
      if (!t) return;
      const total = t.stages.reduce((n, s) => n + s.seconds, 0), gone = t.stages.slice(0, t.index).reduce((n, s) => n + s.seconds, 0) + t.progress;
      sounds.pulse(gone / total);
    }, 1000);
    const key = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey) return;
      const app = KEYS[e.code];
      if (app) desk.open(app);
      else if (e.code === 'KeyQ') desk.close(desk.focused);
      else if (e.code === 'KeyT') desk.tile();
      else if (e.code === 'ArrowUp') desk.maximize(desk.focused);
      else if (e.code === 'ArrowDown') desk.minimize(desk.focused);
      else if (e.code === 'ArrowRight' || e.code === 'Backquote') desk.cycle(1);
      else if (e.code === 'ArrowLeft') desk.cycle(-1);
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener('keydown', key, true);
    return () => { offs.forEach((f) => f()); watch.disconnect(); clearInterval(beat); clearInterval(pulse); window.removeEventListener('keydown', key, true); };
  }, []);

  return (
    <div class={`desktop ${w.trace || w.raid !== null ? 'alert' : ''}`}>
      <Panel desk={desk} onNewGame={onNewGame} />
      <div class="area" ref={area}>
        <div class="wallpaper" aria-hidden="true">ROOT</div>
        {desk.wins.map((win) => <WindowView key={win.id} desk={desk} win={win} />)}
        <div class="toasts" role="status">{desk.toasts.map((t) => <div key={t.id} class={`toast ${t.level}`}>{t.text}</div>)}</div>
      </div>
      {w.over && (
        <div class="over" role="alertdialog" aria-label="Game over">
          <h1>Caught</h1><p>{w.over}</p>
          <p class="soft">Reputation {w.rep}. Final balance ${w.money.toLocaleString('en-US')}.</p>
          <button class="primary" onClick={onNewGame}>Start over with a new identity</button>
        </div>
      )}
    </div>
  );
}

function Panel({ desk, onNewGame }: { desk: Desktop; onNewGame: () => void }) {
  const { w } = desk.game, [menu, setMenu] = useState(false), [sure, setSure] = useState(false), [, flip] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) { setSure(false); return; }
    const away = (e: Event) => { if (!box.current?.contains(e.target as Node)) setMenu(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenu(false); };
    window.addEventListener('pointerdown', away);
    window.addEventListener('keydown', esc);
    return () => { window.removeEventListener('pointerdown', away); window.removeEventListener('keydown', esc); };
  }, [menu]);
  const unread = w.mail.filter((m) => !m.read).length;
  return (
    <header class="panel">
      <div class="menu-box" ref={box}>
        <button class="start" aria-expanded={menu} onClick={() => setMenu(!menu)}>Applications</button>
        {menu && (
          <div class="menu">
            {(Object.keys(APP_INFO) as AppId[]).map((a) => (
              <button key={a} onClick={() => { desk.open(a); setMenu(false); }}><i>{APP_INFO[a].icon}</i>{APP_INFO[a].title}<kbd>{APP_INFO[a].key}</kbd></button>
            ))}
            <hr />
            <button onClick={() => { desk.tile(); setMenu(false); }}><i>+</i>Tile windows<kbd>Alt+T</kbd></button>
            <button onClick={() => { toggleMute(); flip((n) => n + 1); }}><i>♪</i>Sound: {isMuted() ? 'off' : 'on'}</button>
            <button class="danger" onClick={() => (sure ? onNewGame() : setSure(true))}><i>x</i>{sure ? 'Erase this save for good?' : 'New game'}</button>
          </div>
        )}
      </div>
      <nav class="quick" aria-label="Apps">
        {(['mail', 'jobs', 'map', 'market'] as AppId[]).map((a) => <button key={a} onClick={() => desk.open(a)}>{APP_INFO[a].title}{a === 'mail' && unread > 0 && <em>{unread}</em>}</button>)}
      </nav>
      <nav class="tasks" aria-label="Open windows">
        {desk.wins.map((x) => <button key={x.id} class={`${x.id === desk.focused ? 'on' : ''} ${x.min ? 'min' : ''}`} title={APP_INFO[x.app].title} aria-label={APP_INFO[x.app].title} onClick={() => (x.id === desk.focused ? desk.minimize(x.id) : desk.focus(x.id))}>{APP_INFO[x.app].icon}</button>)}
      </nav>
      <div class="tray">
        {w.trace && <button class="tracing" onClick={() => desk.open('trace')}>TRACE {Math.ceil(w.trace.stages.slice(w.trace.index).reduce((n, s) => n + s.seconds, 0) - w.trace.progress)} s</button>}
        {w.raid !== null && <button class="tracing" onClick={() => desk.open('trace')}>RAID {Math.ceil(w.raid)} s</button>}
        <button onClick={() => desk.open('map')} class={w.bounce.length ? '' : 'exposed'} title="Connection route">{w.bounce.length ? `${w.bounce.length} hop${w.bounce.length > 1 ? 's' : ''}` : 'Direct'}</button>
        <button onClick={() => desk.open('monitor')} class={w.heat >= 50 ? 'exposed' : ''} title={`Raid at ${BALANCE.heat.raidAt}`}>Heat {w.heat}</button>
        <button onClick={() => desk.open('wallet')}>${w.money.toLocaleString('en-US')}</button>
        <time>{stamp(w.time).slice(0, -3)}</time>
      </div>
    </header>
  );
}

function WindowView({ desk, win }: { desk: Desktop; win: Win }) {
  const focused = desk.focused === win.id, info = APP_INFO[win.app];
  const drag = (e: PointerEvent, kind: 'move' | 'size') => {
    if (e.button !== 0 || win.max || (e.target as HTMLElement).closest('button')) return;
    const el = e.currentTarget as HTMLElement, sx = e.clientX, sy = e.clientY, { x, y, w, h } = win;
    el.setPointerCapture(e.pointerId);
    const move = (m: PointerEvent) => desk.move(win.id, kind === 'move' ? { x: x + m.clientX - sx, y: y + m.clientY - sy } : { w: w + m.clientX - sx, h: h + m.clientY - sy });
    const up = () => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  };
  const box = win.max ? { left: 0, top: 0, width: '100%', height: '100%' } : { left: `${win.x}px`, top: `${win.y}px`, width: `${win.w}px`, height: `${win.h}px` }; // Preact 11 does not add px itself.
  const View = win.app === 'terminal' ? null : VIEWS[win.app];
  return (
    <section class={`window ${focused ? 'focused' : ''}`} aria-label={info.title} style={{ ...box, zIndex: String(win.z), display: win.min ? 'none' : 'flex' }} onPointerDown={() => { if (!focused) desk.focus(win.id); }}>
      <div class="title" onPointerDown={(e) => drag(e, 'move')} onDblClick={() => desk.maximize(win.id)}>
        <span>{info.title}</span>
        <button aria-label="Minimize" onClick={() => desk.minimize(win.id)}>–</button>
        <button aria-label="Maximize" onClick={() => desk.maximize(win.id)}>□</button>
        <button aria-label="Close" onClick={() => desk.close(win.id)}>×</button>
      </div>
      {View ? <View desk={desk} /> : <TerminalApp desk={desk} focused={focused} winId={win.id} />}
      {!win.max && <div class="grip" onPointerDown={(e) => drag(e, 'size')} />}
    </section>
  );
}
