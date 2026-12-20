/** Every tunable number lives here so balancing never means editing engine code. */
export const BALANCE = {
  startMoney: 200,
  /** In-game seconds that pass per real second while connected. */
  timeScale: 10,
  sleepHours: 8,

  alertMax: 100,
  /** Alert left on a host after you slip a trace; it must cool below alertMax before you go back. */
  alertAfterEscape: 150,
  alertDecayPerSec: 1,
  /** Multiplier on all noise, by host security level. */
  noiseBySecurity: { 1: 1, 2: 1.15, 3: 1.35 } as Record<number, number>,
  noise: { scan: 30, versionScan: 10, webRequest: 1, failedLogin: 12, hydraAttempt: 0.5, exploit: 15, exploitFail: 25, sudoFail: 6 },
  /** nmap -T<n>: how timing templates trade time for noise. */
  scanTiming: {
    0: { time: 6, noise: 0.1 }, 1: { time: 4, noise: 0.2 }, 2: { time: 2, noise: 0.5 },
    3: { time: 1, noise: 1 }, 4: { time: 0.5, noise: 1.6 }, 5: { time: 0.25, noise: 2.4 },
  } as Record<number, { time: number; noise: number }>,
  stealthNoise: 0.35,

  /** Seconds for a tool at hardware level 1. */
  scanSeconds: 7,
  exploitSeconds: 6,
  hydraPerSec: 4,
  johnPerSec: 12,
  megabytesPerSec: 1.5,
  /** Tool speed by hardware level (index 1 to 4). */
  hwSpeed: [0, 1, 1.5, 2.2, 3.2],
  /** Tools that can run at once, by RAM level. */
  ramSlots: [0, 2, 3, 4, 6],

  /** Trace seconds spent on the target itself, by security level, then per extra hop. */
  traceTarget: { 1: 60, 2: 50, 3: 40 } as Record<number, number>,
  tracePivotHop: 15,

  cronSeconds: 15,

  heat: { traced: 60, trailToRig: 25, trailToRelay: 6, wipedLogs: 3, decayPerSleep: 8, raidAt: 100 },
  raidSeconds: 90,
  selfDestructKeepsWallet: 0.2,

  cleanBonus: 0.3,
  quietBonus: 0.2,
  /** Reputation needed to see jobs of each difficulty. */
  repForDifficulty: { 1: 0, 2: 3, 3: 9 } as Record<number, number>,
  pay: { 1: [260, 420], 2: [600, 1000], 3: [1400, 2300] } as Record<number, [number, number]>,
  boardSize: 5,
  jobDays: 4,
};
