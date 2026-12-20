import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import { BALANCE } from '../data/balance';
import { MARKET } from '../data/market';
import { TUTORIAL, tutorialJob } from '../game/tutorial';
import { Fs, join } from '../world/fs';
import { stamp } from '../world/hosts';
import type { AppId, Desktop } from './windows';

type Props = { desk: Desktop };
const money = (n: number) => `${n < 0 ? '-' : ''}$${Math.abs(n).toLocaleString('en-US')}`;
const when = (t: number) => stamp(t).slice(0, -3);

/** Every GUI app ends in a status line naming the command that does the same thing. */
function Frame({ desk, app, hint, children }: Props & { app: AppId; hint: string; children: ComponentChildren }) {
  const last = desk.last[app];
  return (
    <div class="app">
      <div class="app-body">{children}</div>
      <div class={`app-status ${last && !last.ok ? 'bad' : ''}`}><code>$ {last?.cmd ?? hint}</code><span>{last?.text}</span></div>
    </div>
  );
}

export function Jobs({ desk }: Props) {
  const { w } = desk.game, list = w.jobs.filter((j) => j.status === 'open' || j.status === 'active');
  const [sel, setSel] = useState(0);
  const j = list.find((x) => x.id === sel) ?? list.find((x) => x.status === 'active') ?? list[0];
  return (
    <Frame desk={desk} app="jobs" hint="jobs list">
      <div class="split">
        <ul class="list">
          {list.map((x) => (
            <li key={x.id}><button class={x === j ? 'on' : ''} onClick={() => { setSel(x.id); desk.show('jobs', `jobs show ${x.id}`); }}>
              <b>{x.title}</b><small>{money(x.pay)} · level {x.difficulty}{x.status === 'active' && <em> · accepted</em>}</small>
            </button></li>
          ))}
        </ul>
        {j ? (
          <div class="detail">
            <h2>{j.title}</h2>
            <dl><dt>Client</dt><dd>{j.client}</dd><dt>Target</dt><dd><code>{w.hosts[j.entryIp]?.domain}</code></dd><dt>Pay</dt><dd>{money(j.pay)}, up to {money(Math.round(j.pay * (1 + BALANCE.cleanBonus + BALANCE.quietBonus)))} with bonuses</dd><dt>Due</dt><dd>{when(j.deadline)}</dd></dl>
            <p>{j.brief}</p><p class="soft">Intel: {j.intel}</p>
            <div class="row">
              {j.status === 'open' && <button class="primary" onClick={() => desk.act('jobs', { type: 'jobs.accept', id: j.id })}>Accept</button>}
              {j.status === 'active' && <button class="primary" onClick={() => desk.act('jobs', { type: 'jobs.complete', id: j.id })}>Report complete</button>}
              {(j.status === 'active' || j.tutorial) && <button onClick={() => desk.act('jobs', { type: 'jobs.abandon', id: j.id })}>{j.tutorial ? 'Skip tutorial' : 'Abandon'}</button>}
            </div>
          </div>
        ) : <p class="empty">The board is empty. Sleep and check again.</p>}
      </div>
    </Frame>
  );
}

export function Mail({ desk }: Props) {
  const { w } = desk.game, list = [...w.mail].reverse(), [sel, setSel] = useState(0), m = list.find((x) => x.id === sel);
  return (
    <Frame desk={desk} app="mail" hint="mail list">
      <div class="split">
        <ul class="list">
          {list.map((x) => (
            <li key={x.id}><button class={`${x === m ? 'on' : ''} ${x.read ? '' : 'unread'}`} onClick={() => { setSel(x.id); desk.act('mail', { type: 'mail.read', id: x.id }); }}>
              <b>{x.subject}</b><small>{x.from} · {when(x.time)}</small>
            </button></li>
          ))}
        </ul>
        {m ? (
          <div class="detail"><h2>{m.subject}</h2><p class="soft">from {m.from}</p><div class="body">{m.body}</div>
            <div class="row"><button onClick={() => desk.act('mail', { type: 'mail.delete', id: m.id })}>Delete</button></div></div>
        ) : <p class="empty">{list.length ? 'Pick a message.' : 'No mail.'}</p>}
      </div>
    </Frame>
  );
}

export function Market({ desk }: Props) {
  const { game } = desk;
  return (
    <Frame desk={desk} app="market" hint="market list">
      {([['software', 'Tools'], ['exploit', 'Exploits'], ['relay', 'Relays'], ['hardware', 'Hardware']] as const).map(([kind, title]) => (
        <section key={kind}><h3>{title}</h3>
          {MARKET.filter((m) => m.kind === kind).map((m) => {
            const owned = game.owns(m.id);
            return (
              <div class="item" key={m.id}><div><b>{m.name}</b><small>{m.desc}</small></div>
                <button disabled={owned || game.w.money < m.price} onClick={() => desk.act('market', { type: 'market.buy', item: m.id })} aria-label={`Buy ${m.name}`}>{owned ? 'Owned' : money(m.price)}</button></div>
            );
          })}
        </section>
      ))}
    </Frame>
  );
}

export function Wallet({ desk }: Props) {
  const { w } = desk.game;
  return (
    <Frame desk={desk} app="wallet" hint="wallet">
      <p class="big">{money(w.money)}</p>
      <table><tbody>{[...w.ledger].reverse().slice(0, 40).map((l, i) => <tr key={i}><td class="soft">{when(l.time)}</td><td>{l.note}</td><td class={l.amount < 0 ? 'neg num' : 'pos num'}>{money(l.amount)}</td></tr>)}</tbody></table>
    </Frame>
  );
}

export function Files({ desk }: Props) {
  const { w } = desk.game, [dir, setDir] = useState('/home/ghost'), [file, setFile] = useState<string | null>(null);
  const fs = new Fs(w.hosts[w.rigIp]!, 'ghost');
  let items: ReturnType<Fs['list']> = [], text = '';
  try { items = fs.list(dir); } catch { /* unreadable or gone */ }
  try { if (file) text = fs.read(file); } catch { text = 'Cannot read this file.'; }
  const go = (d: string) => { setDir(d); setFile(null); desk.show('files', `ls ${d}`); };
  return (
    <Frame desk={desk} app="files" hint="ls /home/ghost">
      <div class="path"><button disabled={dir === '/'} onClick={() => go(dir.replace(/\/[^/]+$/, '') || '/')}>Up</button><code>{dir}</code></div>
      <div class="split">
        <ul class="list">
          {items.map(([n, x]) => (
            <li key={n}><button class={file === join(dir, n) ? 'on' : ''} onClick={() => { if (x.t === 'd') go(join(dir, n)); else { setFile(join(dir, n)); desk.show('files', `cat ${join(dir, n)}`); } }}>
              <b class={x.t === 'd' ? 'folder' : ''}>{n}{x.t === 'd' ? '/' : ''}</b>
            </button></li>
          ))}
        </ul>
        {file ? <pre class="detail">{text}</pre> : <p class="empty">{items.length ? 'Pick a file to read it.' : 'Empty folder.'}</p>}
      </div>
    </Frame>
  );
}

export function Monitor({ desk }: Props) {
  const { game } = desk, { w } = game;
  const Bar = ({ label, value, max, note }: { label: string; value: number; max: number; note: string }) => (
    <div class="meter"><span>{label}</span><i><u style={{ width: `${Math.min(100, (value / max) * 100)}%` }} /></i><small>{note}</small></div>
  );
  const speed = (n: number) => `${BALANCE.hwSpeed[n]}x`;
  return (
    <Frame desk={desk} app="monitor" hint="hw">
      <h3>Hardware</h3>
      <Bar label="CPU" value={w.hw.cpu} max={4} note={speed(w.hw.cpu)} />
      <Bar label="GPU" value={w.hw.gpu} max={4} note={speed(w.hw.gpu)} />
      <Bar label="Uplink" value={w.hw.net} max={4} note={speed(w.hw.net)} />
      <Bar label="RAM in use" value={game.slotsUsed} max={BALANCE.ramSlots[w.hw.ram]!} note={`${game.slotsUsed} of ${BALANCE.ramSlots[w.hw.ram]} tools`} />
      <h3>You</h3>
      <Bar label="Heat" value={w.heat} max={BALANCE.heat.raidAt} note={`${w.heat} of ${BALANCE.heat.raidAt}`} />
      <p>Reputation <b>{w.rep}</b></p>
      <h3>Terminals</h3>
      <ul class="plain">{[...game.shells].map((s, i) => <li key={i}><code>{s.frame.user}@{w.hosts[s.frame.ip]?.hostname}</code> {s.running ?? 'idle'}</li>)}</ul>
      <div class="row"><button class="primary" onClick={() => desk.act('monitor', { type: 'sleep' })}>Sleep {BALANCE.sleepHours} hours</button></div>
    </Frame>
  );
}

export function TraceMonitor({ desk }: Props) {
  const { w } = desk.game, t = w.trace;
  const left = t ? t.stages.slice(t.index).reduce((n, s) => n + s.seconds, 0) - t.progress : 0;
  return (
    <Frame desk={desk} app="trace" hint="trace">
      {w.raid !== null && <p class="alarm">Raid in {Math.ceil(w.raid)} s. Run <code>selfdestruct --confirm</code></p>}
      {t ? (
        <>
          <p class="big neg">{Math.ceil(left)} s</p>
          <ol class="hops">
            {t.stages.map((s, i) => {
              const done = i < t.index ? 1 : i === t.index ? t.progress / s.seconds : 0;
              return <li key={s.ip}><span>{w.hosts[s.ip]?.hostname ?? s.ip}</span><i><u style={{ width: `${done * 100}%` }} /></i></li>;
            })}
            <li><span>your rig</span><i /></li>
          </ol>
        </>
      ) : (
        <>
          <p class="pos">No active trace</p>
          {[...new Set([...desk.game.conns].map((c) => c.ip))].filter((ip) => w.hosts[ip]?.role === 'target').map((ip) => (
            <div class="meter" key={ip}><span>{w.hosts[ip]!.hostname}</span><i><u style={{ width: `${Math.min(100, w.hosts[ip]!.alert)}%` }} /></i><small>alert {Math.round(w.hosts[ip]!.alert)}%</small></div>
          ))}
          <p class="soft">Noise raises the alert level of a host. At 100% it starts tracing you.</p>
        </>
      )}
    </Frame>
  );
}

export function NetworkMap({ desk }: Props) {
  const { w, conns } = desk.game, [sel, setSel] = useState<string | null>(null);
  const targets = Object.keys(w.known).filter((ip) => w.hosts[ip]?.role === 'target');
  const outer = targets.filter((ip) => w.hosts[ip]!.public), inner = targets.filter((ip) => !w.hosts[ip]!.public);
  const pos: Record<string, [number, number]> = { [w.rigIp]: [70, 200] };
  const spread = (ips: string[], x: number) => ips.forEach((ip, i) => { pos[ip] = [x, ((i + 1) * 400) / (ips.length + 1)]; });
  spread(w.relays, 250);
  spread(outer, 440);
  spread(inner, 610);
  const route = [w.rigIp, ...w.bounce], lines: [string, string, string][] = route.slice(1).map((ip, i) => [route[i]!, ip, 'route']);
  for (const ip of outer) lines.push([route[route.length - 1]!, ip, [...conns].some((c) => c.ip === ip) ? 'live' : 'idle']);
  for (const ip of inner) { const gate = outer.find((o) => w.hosts[o]!.net === w.hosts[ip]!.net); if (gate) lines.push([gate, ip, [...conns].some((c) => c.ip === ip) ? 'live' : 'idle']); }
  const traced = new Set(w.trace?.stages.slice(0, w.trace.index + 1).map((s) => s.ip));
  const pick = (ip: string) => {
    setSel(ip);
    if (w.relays.includes(ip)) desk.act('map', { type: w.bounce.includes(ip) ? 'bounce.rm' : 'bounce.add', ip });
  };
  const h = sel ? w.hosts[sel] : undefined, k = sel ? w.known[sel] : undefined;
  return (
    <Frame desk={desk} app="map" hint="map">
      <svg class="map" viewBox="0 0 690 400" role="group" aria-label="Network map">
        {lines.map(([a, b, c]) => pos[a] && pos[b] && <line key={a + b} class={c} x1={pos[a]![0]} y1={pos[a]![1]} x2={pos[b]![0]} y2={pos[b]![1]} />)}
        {Object.entries(pos).map(([ip, [x, y]]) => {
          const n = w.hosts[ip]!, kn = w.known[ip], hop = w.bounce.indexOf(ip) + 1;
          return (
            <g key={ip} transform={`translate(${x} ${y})`} class={`node ${n.role} ${hop ? 'used' : ''} ${kn?.root ? 'owned' : ''} ${traced.has(ip) ? 'traced' : ''} ${sel === ip ? 'sel' : ''}`}
              tabIndex={0} role="button" aria-label={n.hostname} onClick={() => pick(ip)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(ip); } }}>
              <circle r="30" class="hit" /><circle r="15" />
              {hop > 0 && <text y="6">{hop}</text>}
              <text y="38">{ip === w.rigIp ? 'your rig' : n.hostname}</text>
            </g>
          );
        })}
      </svg>
      <p class="soft">{h && h.role === 'target' ? <><b>{h.domain ?? h.hostname}</b> <code>{h.ip}</code> {h.org}. Ports: {k?.ports?.join(', ') ?? 'not scanned'}. Access: {k?.root ? 'root' : k?.shell ? 'user' : 'none'}.</> : 'Click relays in order to build your route. Accepted targets appear on the right.'}</p>
    </Frame>
  );
}

export function Vesper({ desk }: Props) {
  const { w } = desk.game, job = tutorialJob(w);
  const code = (s: string) => s.split(/`([^`]+)`/).map((p, i) => (i % 2 ? <code key={i}>{p}</code> : p));
  if (!job) return <div class="app"><div class="app-body"><p>vesper is offline.</p><p class="soft">Type <code>hint</code> in a terminal for a nudge on your current contract.</p></div></div>;
  return (
    <div class="app"><div class="app-body chat">
      <p class="soft">First contract, step {Math.min(w.tutorial + 1, TUTORIAL.length)} of {TUTORIAL.length}</p>
      {TUTORIAL.slice(0, w.tutorial + 1).map((s, i) => i < w.tutorial
        ? <p key={i} class="done">{s.title}</p>
        : <div key={i} class="bubble" ref={(el) => el?.scrollIntoView({ block: 'nearest' })}><b>{s.title}</b><p>{code(s.text(job, w))}</p></div>)}
    </div></div>
  );
}
