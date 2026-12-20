import type { HwPart } from '../data/market';

/** Everything here is plain JSON: the world object is the save file. */
export interface DirNode { t: 'd'; owner: string; mode: number; kids: Record<string, FsNode> }
export interface FileNode {
  t: 'f'; owner: string; mode: number; data: string; mtime: number;
  /** Simulated size in megabytes. */
  mb?: number;
}
export type FsNode = DirNode | FileNode;

export interface Service { port: number; name: string; product: string; version: string }

export interface Host {
  ip: string;
  hostname: string;
  /** Public DNS name, if any. */
  domain?: string;
  org: string;
  /** Hosts sharing a net can reach each other even when they are not public. */
  net: string;
  public: boolean;
  role: 'rig' | 'relay' | 'target';
  security: number;
  kernel: string;
  services: Service[];
  fs: DirNode;
  alert: number;
  /** A trace was triggered here at least once. */
  alarmed: boolean;
  traceSeconds?: number;
}

export type Objective =
  | { type: 'steal'; ip: string; path: string; token: string }
  | { type: 'alter'; ip: string; path: string; row: string; column: string; value: string }
  | { type: 'wipe'; ip: string; paths: string[] }
  | { type: 'deface'; ip: string; path: string; text: string };

export interface Job {
  id: number;
  title: string;
  client: string;
  org: string;
  brief: string;
  intel: string;
  difficulty: number;
  pay: number;
  entryIp: string;
  hosts: string[];
  objective: Objective;
  deadline: number;
  status: 'open' | 'active' | 'done' | 'failed';
  tutorial?: boolean;
}

export interface Mail { id: number; from: string; subject: string; body: string; time: number; read: boolean }
export interface Known { ports?: number[]; versions?: boolean; shell?: boolean; root?: boolean }
export interface Trace { ip: string; stages: { ip: string; seconds: number }[]; index: number; progress: number }

export interface World {
  version: number;
  seed: number;
  rng: number;
  time: number;
  nextId: number;
  rigIp: string;
  hosts: Record<string, Host>;
  money: number;
  ledger: { time: number; amount: number; note: string }[];
  rep: number;
  heat: number;
  hw: Record<HwPart, number>;
  software: string[];
  relays: string[];
  bounce: string[];
  known: Record<string, Known>;
  jobs: Job[];
  mail: Mail[];
  notes: string[];
  history: string[];
  aliases: Record<string, string>;
  theme: string;
  trace: Trace | null;
  raid: number | null;
  tutorial: number;
  over: string | null;
}
