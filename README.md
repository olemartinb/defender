# Defender (working title)

A co-op tower defense / horde defense game for the web: hold a desert outpost against the Swarm,
fight in it yourself, grab the coins enemies drop and build towers on the pads.
The design is in `docs/superpowers/specs/2026-12-13-defender-design.md`.

**Play:** https://defender.olemart.in

This is the first prototype: solo only. The match logic (`src/sim/`) never touches the page,
the network or the clock, so the same code will run on a server for multiplayer.

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # game-logic tests
npm run deploy     # builds, packs the files into the Worker, deploys to defender.olemart.in
```

Deploying needs `CLOUDFLARE_API_TOKEN` (Workers Scripts and Routes edit, DNS edit and Zone read for olemart.in).

## Layout

- `src/sim/`: the match itself. `tuning.ts` holds every gameplay number.
- `src/client/`: drawing (Three.js), controls (keyboard, mouse, gamepad, touch), sound and HUD.
- `worker/`: the Cloudflare Worker that serves the game.
- `test/`: game-logic tests.

## Controls

WASD move · mouse aim · click shoot · Q grenade · E orbital strike · 1/2/3 build · U upgrade · X sell ·
R repair · Enter start the wave · P pause · M mute · G graphics quality.
On phones: left thumb moves, right thumb aims and fires, or let it auto-aim.
