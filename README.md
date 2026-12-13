# Defender (working title)

A co-op horde defense game for the web. Your armoured train rolls across the desert to Haven and
the Swarm wants it. Jump off to fight and grab coins, build towers on the wagons, and get back on
before the train leaves you behind.
The design is in `docs/superpowers/specs/2026-12-13-defender-design.md`.

**Play:** https://defender.olemart.in

What makes it different:

1. **The base moves.** The fort is a train. You build on its wagons, it never stops, and at each
   junction the team votes for the next route (more coins, a repair, or a harder wave).
2. **Phones are the controllers.** Pick *Party* on a TV or laptop, everyone scans the QR code
   (or opens `defender.olemart.in/j` and types the code) and plays on the shared screen.
3. **The Swarm adapts.** After each wave it hardens against the damage that hurt it most,
   so the team has to change towers and tactics.
4. **Combos.** Fire on frozen enemies bursts into steam, blasts shatter frozen enemies, standing
   by a tower mans it (it fires faster), two strikes close together make a Twin Strike, and kill
   streaks pay out.

The match logic (`src/sim/`) never touches the page, the network or the clock. In party mode
the host screen runs it; phones only send sticks and button presses through a relay room.

```bash
npm install
npm run dev        # http://localhost:5173 (solo; party needs the Worker)
npm test           # game-logic tests
npm run build && node scripts/embed.mjs && npx wrangler dev   # the full site with party rooms
npm run deploy     # builds, packs the files into the Worker, deploys to defender.olemart.in
```

Deploying needs `CLOUDFLARE_API_TOKEN` (Workers Scripts and Routes edit, DNS edit and Zone read for olemart.in).

## Layout

- `src/sim/`: the match itself. `tuning.ts` holds every gameplay number, `train.ts` the train.
- `src/client/`: the host screen (`main.ts`: HUD and loop, `render.ts`: Three.js, `input.ts`,
  `audio.ts`, `party.ts`: the room link) and the phone controller (`pad.ts`, `pad.html`).
- `worker/`: the Cloudflare Worker that serves the game, plus the `Room` Durable Object that
  relays phones to the host screen.
- `test/`: game-logic tests.

## Controls

WASD move · mouse aim · click shoot · Q grenade · E orbital strike · F upgrade gun · 1–4 build · U upgrade · X sell ·
R repair · Z/C vote for a route · Enter ready · P pause · M mute · G graphics quality.
Phones (solo): left thumb moves, right thumb aims and fires, or let it auto-aim.
Party: the phone shows two thumb zones and the buttons you can use where you stand.
