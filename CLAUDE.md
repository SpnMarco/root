# ROOT (working title)

A single-player hacking sandbox, spiritual successor to Uplink. The player types real-looking commands
in a simulated terminal inside a light, Kali-inspired Linux desktop: take contracts, break in, clean up, get paid, upgrade.

Full design document: https://claude.ai/artifact/Nb98efSfXXF45eKvLEhGwJ (private to Marco; read it with the Claude Docs tools).

## Design decisions already made
- **Terminal first.** Everything the GUI can do, the terminal can do too. The reverse is not true: hacking is terminal-only.
- **Realism:** real command names and common flags, simplified output. Real concepts, compressed time.
- **Traces run in real time**, with one difficulty level for now.
- **Permadeath.** Getting caught deletes the save. The way out is a self-destruct unit bought in advance.
- **Sandbox first**, story light and optional. All content is offline, no AI-generated text at runtime.
- **Look:** grounded Linux distro, not neon cyberpunk.
- **In-game scripting language: undecided on purpose.** Do not pick one without asking Marco. (`sh file` runs plain command lists.)
- The title is a placeholder. Steam (Electron) comes later; the prototype is browser only.
- **Safety line:** every company, product version, vulnerability and exploit is fictional. Never add working exploit code or real CVE details.

## Commands
- `npm run dev` starts the game on http://localhost:5173
- `npm test` runs all tests (about a second), `npm run typecheck`, `npm run build`

## Layers (each may only import from the ones above it)
| Folder | Job |
| --- | --- |
| `src/data` | Tunable numbers (`balance.ts`), market, exploits, word lists, themes. Balance here, not in code |
| `src/world` | World data model (plain JSON, it is the save file), filesystem and permissions, hosts, seeded generation |
| `src/shell` + `src/commands` | Parser, sessions, completion. One object per command: usage, summary, man page, `run` |
| `src/game` | `Game`: clock, connections, alert, trace, heat, raids, and `dispatch` for player actions; jobs; tutorial |
| `src/platform` | Saving (IndexedDB) |
| `src/ui` | Preact desktop, windows, GUI apps, xterm.js terminal |

`shell`, `commands` and `game` refer to each other, but nothing outside `ui`, `platform` and `main.tsx` may touch the DOM.

## Rules that keep it working
- **One action API.** Job, mail, market, route, sleep and theme changes go through `Game.dispatch` (`src/game/actions.ts`).
  A new GUI button needs an `Action`, a command that dispatches the same action, and a line in `commandFor`.
- **State, not scripts.** Files are the truth: passwords are checked against `/etc/shadow`, sudo against `/etc/sudoers`,
  cron runs whatever its script says, and contracts are judged on world state (`unmet` in `jobs.ts`). Any method that gets there counts.
- **Evidence is log text.** Investigators look for the player's addresses in `/var/log`. New tools must log what a real one would.
- **Determinism.** In `world`, `game`, `shell` and `commands` use `Rng`, never `Math.random` or `Date.now`.
  Waiting uses `ctx.sleep` (simulated seconds), never `setTimeout`.
- **Changing the shape of `World`** means raising `SAVE_VERSION` and adding a migration in `platform/storage.ts`.
- Preact 11 does not add `px` to numeric styles.

## Tests are the definition of done
`tests/harness.ts` has a headless `Player` that types commands. `playthrough.test.ts` finishes the tutorial by typing exactly what
the mentor says, and solves every combination of difficulty, way in and way to root. When adding a way in, a way to root or
an objective, extend `solve` there. After UI changes, also play it in a browser.

## Workflow
Never commit directly to `main`. Work on a branch. Do not open a pull request unless Marco asks.

## Not built yet
Phishing, 2FA, honeypots, live admins, news and world ticks, factions, rival hackers, story, music, saved window layouts, Electron.
