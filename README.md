# Game Night (working title)

Party games for one shared screen. Open the site on a TV, laptop or tablet, press *Host a game
night*, and everyone scans the QR code (or opens `defender.olemart.in/j` and types the code) to
play on their own phone. Friends elsewhere can join on a PC with *Join with code*.

**Play:** https://defender.olemart.in

The games so far:

- **Impostor** (3–10 players): everyone's phone shows the secret word, except one player's.
  Each player types a one-word clue in turn, then everyone votes. A caught impostor can still
  win points by guessing the word from 8 options. 3 rounds.
- **Most likely to** (3–12 players): "Who's most likely to...?" Everyone votes on their phone and
  the screen shows the result. A point for every vote that agrees with the majority. 8 rounds.
- **Defender** (1–6 players): co-op action, described below. Also playable solo with keyboard and mouse.

The words and questions come in English and Norwegian (the language button in the lobby).
The screens and buttons are in English for now.

## Defender

A co-op horde defense game. Your armoured train rolls across the desert to Haven and
the Swarm wants it. Jump off to fight and grab coins, build towers on the wagons, and get back on
before the train leaves you behind.
The design is in `docs/superpowers/specs/2026-12-13-defender-design.md`.

What makes it different:

1. **The base moves.** The fort is a train. You build on its wagons, it never stops, and at each
   junction the team votes for the next route (more coins, a repair, or a harder wave).
2. **Phones are the controllers.** Everyone plays on the shared screen with their phone.
   Friends elsewhere join on their own PC and play on their own screen.
3. **The Swarm adapts.** After each wave it hardens against the damage that hurt it most,
   so the team has to change towers and tactics.
4. **Combos.** Fire on frozen enemies bursts into steam, blasts shatter frozen enemies, standing
   by a tower mans it (it fires faster), two strikes close together make a Twin Strike, and kill
   streaks pay out.

More to play with:

- **Upgrade cards:** after every wave each player picks 1 of 3 perks (crits, fire rate, spread shot,
  frost or fire rounds, cluster grenades, coin magnet, a tower aura and more). The stats line under
  your health shows your numbers.
- **Gun upgrades** (F) and the **Ballista**, a piercing, armour-cracking tower.
- **Dash** (Shift): a quick burst you can't be hurt during.
- **Supply crates** with a light beam appear in the sand: coins, a gun upgrade, a full strike or a repair.
- **The speed lever** on the engine (T): Slow, Normal or Fast.
- **Depot** junctions couple on a turret, repair or armoury wagon.
- **Bosses:** the Broodmother (waves 5 and 10) and the Sandworm, which burrows up the track from
  behind (waves 7 and 10). The train is fully repaired after every boss wave.
- **Call the next wave early** (N) once the current swarm is all out, for bonus coins. Waves stack.

## How the rooms work

Each game night is a room on the server (a Cloudflare Durable Object). The room runs the lobby and
the game itself (`src/server/`), so the screen that hosts is only a display: it can be a TV
browser, a laptop or a cast tab, and it can reload without ending the night. Phones and screens
connect to the room with a WebSocket.

- The text games (`impostor.ts`, `likely.ts`) describe what the shared screen shows (a *stage*)
  and what each phone shows (a *card*), as plain data. The browser draws them
  (`src/client/stage.ts`, `src/client/cardview.ts`). A new game of this kind is one server file.
- Defender's match logic (`src/sim/`) never touches the page, the network or the clock. The room
  runs it at 30 steps a second and sends about 15 snapshots a second to the screens
  (`src/net/snap.ts`). Screens show the match about 0.1 s behind, and a PC player's own hero is
  predicted locally so it moves at once.

```bash
npm install
npm run dev        # http://localhost:5173 (solo Defender only; rooms need the Worker)
npm test           # game, room and party-game tests
npm run build && node scripts/embed.mjs && npx wrangler dev   # the full site with party rooms
npm run deploy     # builds, packs the files into the Worker, deploys to defender.olemart.in
```

Deploying needs `CLOUDFLARE_API_TOKEN` (Workers Scripts and Routes edit, DNS edit and Zone read for olemart.in).

## Layout

- `src/sim/`: the match itself. `tuning.ts` holds every gameplay number, `train.ts` the train.
- `src/server/`: the room (`room.ts`: members, lobby, game picker), the games (`defender.ts`,
  `impostor.ts`, `likely.ts`, listed in `games.ts`) and their words and questions (`content.ts`).
- `src/net/`: what goes over the wire (`snap.ts`: Defender snapshots, `party.ts`: lobby, stage and card).
- `src/client/`: the screen (`main.ts`: modes, HUD and loop, `render.ts`: Three.js, `net.ts`: the
  room link, `stage.ts`, `input.ts`, `audio.ts`) and the phone (`pad.ts`, `pad.html`, `cardview.ts`).
- `worker/`: the Cloudflare Worker that serves the site, plus the `Room` Durable Object that runs
  each room on the server.
- `test/`: game-logic tests, room and party-game tests, and a chaos test that plays whole matches
  with random commands.

## Controls

WASD move · mouse aim · click shoot · Shift dash · Q grenade · E orbital strike · F upgrade gun · 7/8/9 pick a card · T speed lever · N call the next wave · 1–4 build · U upgrade · X sell ·
R repair · Z/C vote for a route · Enter ready · P pause · M mute · G graphics quality.
Phones (solo): left thumb moves, right thumb aims and fires, or let it auto-aim.
Party: the phone shows two thumb zones and the buttons you can use where you stand.
