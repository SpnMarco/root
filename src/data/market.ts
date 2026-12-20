export type HwPart = 'cpu' | 'gpu' | 'ram' | 'net';

export interface MarketItem {
  id: string;
  name: string;
  kind: 'software' | 'exploit' | 'relay' | 'hardware';
  price: number;
  desc: string;
  /** Hardware only: which part and level it installs. */
  part?: HwPart;
  level?: number;
  /** Relay only. */
  relay?: RelaySpec;
}
export interface RelaySpec { ip: string; hostname: string; traceSeconds: number }

const hw = (part: HwPart, names: string[], prices: number[], desc: string): MarketItem[] =>
  names.map((name, i) => ({ id: `${part}-${i + 2}`, name, kind: 'hardware', price: prices[i]!, desc, part, level: i + 2 }));

export const STARTER_RELAY: RelaySpec = { ip: '185.44.12.9', hostname: 'relay-nl-01', traceSeconds: 30 };
export const STARTER_SOFTWARE = ['RDB-1042'];

export const MARKET: MarketItem[] = [
  { id: 'nmap-stealth', name: 'nmap stealth module', kind: 'software', price: 350, desc: 'Unlocks nmap -sS, a half-open scan that makes far less noise.' },
  { id: 'wordlist-big', name: 'breach-2030.txt wordlist', kind: 'software', price: 300, desc: 'Hundreds of leaked passwords. Best used offline with john.' },
  { id: 'logclean', name: 'logclean', kind: 'software', price: 650, desc: 'Removes every log line that mentions an IP, on a host where you are root.' },
  { id: 'selfdestruct', name: 'Self-destruct unit', kind: 'software', price: 1500, desc: 'One-shot rig wipe. The only way to survive a raid.' },
  { id: 'RDB-1187', name: 'RDB-1187 Halcyon httpd RCE', kind: 'exploit', price: 350, desc: 'Remote code execution in Halcyon httpd 2.0 to 2.2.' },
  { id: 'RDB-1260', name: 'RDB-1260 PressKit CMS upload', kind: 'exploit', price: 500, desc: 'Unrestricted upload in PressKit CMS 4.0 to 4.1.' },
  { id: 'RDB-1407', name: 'RDB-1407 Kestrel kernel LPE', kind: 'exploit', price: 900, desc: 'Local root on Kestrel kernel 5.0 to 5.4. Run it from a shell on the host.' },
  { id: 'relay-br', name: 'Relay: relay-br-02', kind: 'relay', price: 300, desc: 'Cheap VPS. Adds 35 s to a trace.', relay: { ip: '177.71.206.5', hostname: 'relay-br-02', traceSeconds: 35 } },
  { id: 'relay-ru', name: 'Relay: relay-ru-04', kind: 'relay', price: 400, desc: 'Uncooperative provider. Adds 45 s to a trace.', relay: { ip: '91.213.8.40', hostname: 'relay-ru-04', traceSeconds: 45 } },
  { id: 'relay-is', name: 'Relay: relay-is-07', kind: 'relay', price: 900, desc: 'Privacy-law hosting. Adds 70 s to a trace.', relay: { ip: '82.221.139.7', hostname: 'relay-is-07', traceSeconds: 70 } },
  ...hw('cpu', ['Quad-core CPU', 'Octa-core CPU', 'Server-grade CPU'], [300, 900, 2400], 'Faster scans, exploits and hydra.'),
  ...hw('gpu', ['Used GPU', 'Gaming GPU', 'Cracking rig'], [300, 900, 2600], 'Faster password hash cracking with john.'),
  ...hw('ram', ['16 GB RAM', '32 GB RAM', '64 GB RAM'], [200, 600, 1500], 'Run more tools at the same time.'),
  ...hw('net', ['Fibre uplink', 'Business fibre', 'Datacentre uplink'], [250, 800, 2000], 'Faster downloads and uploads.'),
];

export const marketItem = (id: string) => MARKET.find((m) => m.id.toLowerCase() === id.toLowerCase());
