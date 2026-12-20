# ROOT

A hacking sandbox played from a terminal. Working title, early prototype.

Take contracts, break into fictional networks by typing commands, clean the logs, get paid and buy better gear.
Everything is simulated: no real systems, products or vulnerabilities are involved.

## Play

Needs [Node.js](https://nodejs.org) 22 or newer.

```
npm install
npm run dev
```

Then open http://localhost:5173. The first contract is a tutorial. Type `hint` when stuck and `help` for all commands.

| Shortcut | Does |
| --- | --- |
| Alt+Enter | New terminal |
| Alt+M, Alt+J, Alt+N, Alt+B | Mail, job board, network map, market |
| Alt+Left, Alt+Right | Switch window |
| Alt+T | Tile windows |
| Alt+Up, Alt+Down, Alt+Q | Maximize, minimize, close |

## Develop

`npm test`, `npm run typecheck`, `npm run build`. Architecture and rules are in [CLAUDE.md](CLAUDE.md).
