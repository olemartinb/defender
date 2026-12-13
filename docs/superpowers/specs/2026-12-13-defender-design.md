# Defender: game design

- **Date:** 2026-12-13
- **Status:** draft, waiting for approval
- **Working title:** *Defender*. Rename before publishing: *Defender* is also the name of a well-known 1981 arcade game.

## 1. Intent

Defender is a co-op web game that mixes **tower defense** with **horde defense**. Fighting yourself matters as much as building. One to four players defend an outpost against huge swarms, seen at an angle from above. The mood comes from mobile "horde defense" ads: a walled base, crowds pouring in from every side, beams and fire, coins everywhere, a supply train. The world, characters and art are our own.

**Why:** to be very fun and dependable to play with friends, and good enough to publish and earn money from later.

**What success looks like:**
- Two friends play a match over an invite link, and it feels great. There are no lag spikes, no rubber-banding and no "that's not what I saw" moments.
- A solo match is fun too.
- Players keep switching between both jobs: they run out to fight and grab coins, then run back to build. After the first few waves, towers alone can't win, and neither can heroes alone.
- The game loads in seconds on a phone and needs no sign-up.

## 2. Goals, non-goals, anti-goals

**Goals for the first playable version:**
- Co-op for 1–4 players over an invite link, with one-click "Quick play". You can join a match in progress, and reconnecting after a drop puts you back in.
- One map, 3 heroes, 3 towers, 5 enemy types including a boss, and 15 waves with a win and a loss.
- It plays well with a keyboard and mouse, a gamepad, or touch on a phone.
- Solo play runs entirely in the browser, with no server needed.

**Non-goals for now** (planned for later phases, see §9):
- Versus mode.
- Accounts, payments and ads.
- More than one map, and endless mode.
- A Steam version.
- Bot teammates. Difficulty adjusts to the number of players instead.

**Anti-goals** (any of these makes it a failure, even if it technically works):
- **Pay-to-win.** Money only ever buys looks.
- Lag or desyncs that make co-op feel worse than solo.
- A sign-up, a long download or a tutorial wall before you can play.
- A game that's only fun with 4 players.
- Towers doing all the work while players idle, or players doing all the work so building is pointless.
- A copy of an existing game's name, characters or look.

## 3. The game

### World *(my call, easy to change)*

A small frontier outpost on a red desert planet. The enemy is **the Swarm**: cartoonish, bug-like critters, never gory, that pour over the dunes from every side. The sci-fi setting gives heroes lasers, flame and frost, and leaves room for a supply train and mechs later.

The art is bright and low-poly, readable at a glance even when the screen is packed. Everything is first built from simple shapes in code and can be replaced with modelled art later.

### The match

- **Map.** A square walled compound sits in the middle, with a gate in each wall and the **Core** (a power reactor) at the centre. Open dunes surround it, and a rail track runs along one side for the later supply train. About 16 **build pads** sit on and inside the walls.
- **Length.** 15 waves, about 10–15 minutes in total. There's a short breather of about 10 seconds between waves, which ends early once every player taps "Ready". You can build at any time, including mid-wave.
- **Win and loss.** You win by surviving wave 15 and lose if the Core is destroyed. The end screen shows team and personal stats: kills, coins, damage, towers built and saves.
- **Scaling.** Enemy count and health scale with the number of players, so one player gets a fair match and four players get a bigger one. Scaling is a table in the tuning file.

### Heroes

**Controls:**
- **Desktop:** WASD to move, mouse to aim, hold left click to fire, Q for ability, E for ultimate, B or a click on a pad to build.
- **Gamepad:** twin-stick.
- **Touch:** left thumbstick to move, right thumbstick to aim and fire, buttons for the ability and ultimate. Touch gets gentle aim assist.

Each hero has a main weapon, an ability on a cooldown, and an **ultimate** that charges from kills and coin pickups.

| Hero | Weapon | Ability | Ultimate |
|---|---|---|---|
| **Trooper** | Rifle: fast, single target, medium range | Grenade: area blast | Orbital strike: a big blast at the aim point |
| **Pyro** | Flamethrower: short cone that burns crowds | Fire dash: a dash that leaves a burning trail | Firestorm: a ring of fire around the Pyro |
| **Engineer** | Shock pistol: chains between up to 3 enemies | Mini-turret: lasts 20 s | Overcharge: every tower fires twice as fast for 10 s, and gates get 30% repair |

- **Death.** A hero who dies respawns at the Core after 5 seconds and loses nothing.
- **Friendly fire.** There is none.
- **Health.** Heroes have health that slowly regenerates after about 4 seconds without being hit.
- **Camera.** The camera follows your own hero at a fixed angle from above. It's zoomed so most of the compound fits on screen, with a little more of it visible on a wide desktop screen than on a phone.

### How fighting and defending stay equally important (the heart of the game)

1. **Kills pay for towers.** Every kill drops coins where the enemy died, and only heroes can pick them up, by walking close (they have a short pull radius). Coins disappear after about 15 seconds. Towers' kills drop coins too, so coins pile up out past the walls. Going out to fetch them is the game's main gamble between greed and safety.
2. **Mixed waves.** Swarm enemies come in numbers heroes can't keep up with, so towers are needed. Armoured enemies and bosses shrug off towers, so heroes are needed. Every wave from wave 3 on mixes both.
3. **Shared base, own wallet.** Coins go to whoever picks them up. Any player can build on a free pad and upgrade any tower, so you can chip in on a teammate's tower.
4. **Later, in Phase 2:** you'll be able to hop into a tower and aim it yourself, and the supply train will deliver a mech ally that a player can drive.

### Towers

| Tower | Role |
|---|---|
| **Blaster** | Cheap, long range, single target |
| **Flamer** | Short-range cone, great against swarms |
| **Frost** | Slows everything in an area and does a little damage |

- **Upgrades.** Each tower has 3 levels.
- **Selling.** Selling a tower returns 50% of what was spent on it.
- **Repairs.** Walls and gates can be repaired with coins from the nearby pad.
- **Tuning.** All numbers live in one tuning file.

### Enemies

| Enemy | Behaviour | Damage taken from towers |
|---|---|---|
| **Skitter** | Fast and weak, comes in hundreds | 100% |
| **Brute** | Slow and armoured, smashes gates | 25% |
| **Spitter** | Stops outside the walls and spits at towers and heroes | 100% |
| **Boomer** | Runs at a wall and explodes, doing big wall damage. Kill it early | 100% |
| **Broodmother** (boss, waves 5, 10 and 15) | Big and slow, and spawns Skitters | 10% |

- **Spawning.** Enemies spawn along all four edges of the map. Each wave's mix and timing come from the tuning file.
- **Pathing.** Enemies head for the Core along a precomputed route map (a flow field) over a grid. Walls and closed gates block them. A blocked enemy attacks the nearest wall or gate section, and a broken gate opens a route. Build pads never block routes, so the route map only changes when a gate breaks or is repaired.
- **Who they attack.**
  - A Skitter or Brute within a few metres of a hero turns to attack that hero, then rejoins the route. This is what makes fetching coins outside the walls dangerous.
  - Spitters stop to shoot whatever hero or tower is in range.
  - Once inside the walls, Brutes smash towers in their way.
- **Crowds.** Enemies push apart from each other so the horde flows like a crowd instead of stacking.

## 4. Playing together

- **Invite link.** "Play with friends" creates a match and gives a link with a short room code. Opening the link drops you into that match's lobby.
- **Quick play.** Joins an open match that has room, or creates one. A quick-play lobby starts after a 20-second countdown or when it's full. In a friends lobby, the host presses Start.
- **Finding open matches.** One small directory server keeps the list of open quick-play matches, and each match registers there while it has room.
- **Joining mid-match.** You can join a match in progress up to 4 players. A latecomer appears at the Core and gets catch-up coins based on the wave.
- **Pausing.** A solo match can be paused. An online match can't.
- **Reconnecting.** A player who drops can come back within 60 seconds to the same hero and wallet. A token stored in the browser tab identifies them, so no account is needed.
- **Leaving.** The match continues for everyone else, and difficulty adjusts from the next wave.

## 5. Approaches

### Who decides what happens (netcode)

| | Approach | Trade-off |
|---|---|---|
| **A, chosen** | **A server decides everything.** Players send their inputs; the server runs the match and sends back what happened. Each player's own hero moves instantly on their screen and is corrected quietly if needed. | The standard approach for dependable online games, and hard to cheat. The cost is a server running for every live match, and bandwidth for hundreds of enemies, which compact messages keep small (§6). |
| B | **Every browser runs the same match in lockstep**, and the server only passes inputs along. | Uses almost no bandwidth even with thousands of enemies. But every browser must calculate exactly the same thing, which JavaScript doesn't guarantee across browsers. One slow player slows everyone, and desync bugs are miserable to find. Not dependable enough. |
| C | **One player's browser hosts** the match. | Server costs nothing. But the match dies if the host leaves, the host gets an edge, and some home networks can't connect. Not dependable enough. |

### Where the server runs

| | Option | Trade-off |
|---|---|---|
| **A, chosen** | **Cloudflare Durable Objects**: one small server per match, started near the first player. | Nothing to run or patch, it costs almost nothing while nobody plays, and it scales on its own. You already have a Cloudflare account and domain (nothing is reused from flying-game). Its limits suit a 20-ticks-a-second simulation; this needs proving early under load (§7). |
| B | **A Node server on a rented machine**, with or without the Colyseus game-server framework. | Very conventional, with no platform limits. But it costs a fixed monthly fee, runs in one region so faraway players get lag, and someone has to look after it. |

**Keeping the choice open:** the match code doesn't depend on where it runs (§6). A Node adapter exists anyway for tests, which makes option B a real fallback if Durable Objects disappoint.

### Drawing it

| | Option | Trade-off |
|---|---|---|
| **A, chosen** | **Three.js**, low-poly 3D, with hundreds of enemies drawn in one batch | Matches the look of the ad, screenshots well for marketing, and is mature and widely used. |
| B | Babylon.js | A larger download for features we don't need. |
| C | 2D with PixiJS | Lighter and faster to make, but loses the 3D look that sells this style. |

## 6. How it's built

- **One codebase, TypeScript throughout,** in three parts:
  - **`shared/`:** the match simulation, tuning file and message formats.
  - **`client/`:** the game in the browser, built with Vite and Three.js.
  - **`server/`:** the Cloudflare Worker and Durable Object, plus a Node adapter.
- **The simulation stands alone.** Given a seed and each tick's player inputs, it advances the match at a fixed **20 ticks a second**. It never touches the page, the network or the clock. The same code runs in three places:
  1. A Durable Object, for online matches.
  2. A Web Worker in the browser, for solo play. Solo needs no server, works offline and costs nothing. It sends the same messages as online play, so the client has a single code path.
  3. Node, for tests and simulated load.
- **Room for versus.** The simulation treats teams and bases as lists, even though Phase 1 has exactly one of each, so a versus mode can be added without rewriting it.
- **Hits.** Shots are projectiles simulated on the server from the hero's position. In Phase 1 the server doesn't rewind time to make up for lag. Against crowds that's forgiving, so it gets measured in play tests and added only if hits feel unfair.
- **Hosting the game files.** The same Cloudflare Worker serves the game's files.
- **What the client does:**
  - Draws the latest server snapshots, about 100 ms behind, smoothing between them.
  - Moves the player's own hero instantly and corrects it to the server's version without visible snapping.
  - Shows the player's own shots and effects immediately, while the server decides what they hit.
- **What goes over the wire:**
  - Compact binary messages.
  - Heroes, towers and events (kills, pickups, builds) every tick.
  - Enemies 10 times a second, with positions packed into 16-bit numbers.
  - Target: under 30 KB/s per player with 400 enemies alive.
- **Versions.** Client and server check that their versions match. If they don't, the player is asked to reload.

## 7. Dependability and performance targets

| What | Target |
|---|---|
| Frame rate with 400 enemies on screen | 60 fps on a desktop, at least 30 fps on a mid-range phone |
| Enemies alive at once | 400, adjustable in the tuning file |
| Download before play | Under 5 MB |
| Time from opening the link to playing | Under 5 seconds on 4G |
| Server time per tick, 4 players and 400 enemies | Under 5 ms |

**Drawing techniques:** enemies and coins are drawn as instanced meshes, effects come from pools instead of being created on the fly, and shadows stay cheap.

**Graphics quality:** a Low/High setting is picked automatically from the frame rate and can be changed by hand. Settings also include sound volume.

**Proven by tests:**
- Simulation tests run with fixed seeds, so every run is repeatable.
- A full 15-wave match runs headless on every change.
- A load test drives 4 simulated players over a poor connection (150 ms lag, 2% packet loss) through a full match on the Durable Object setup. **This is the early check** that the hosting choice holds up.

## 8. Publishing and money (later, but it shapes choices now)

- **Phase 1:** free on your own domain.
- **Phase 2:** web game sites such as CrazyGames and Poki. These sites earn from ads between matches and share the revenue, and they require exactly what this design already does: no sign-up, a fast load, phones, short matches. Their SDK is added at this point.
- **Phase 3:**
  - Cosmetics: hero skins, tower skins, emotes.
  - Versus mode.
  - Possibly a Steam version, made by packaging the web game.
- **Never sell power** (§2).

## 9. Phases

1. **First playable (the next plan).** Everything in §2 Goals: co-op over a link, Quick play, solo in the browser, one map, 3 heroes, 3 towers, 5 enemies, 15 waves, three control types, the targets in §7, and simple sound effects.
2. **Fun pass:**
   - The supply train every 3 waves with a drivable mech.
   - Hopping into towers to aim them.
   - A perk pick after waves.
   - A flying enemy.
   - More heroes.
   - Music.
   - Unlocking heroes as you play.
3. **Publish:**
   - A real name and logo.
   - The game-site SDK and ads.
   - Analytics and error reports.
   - Cosmetics.
   - Versus mode.

## 10. My calls, and what's left to the builder

**Calls I made that you can check:**
- The desert planet against the Swarm, with bright low-poly art.
- Difficulty scales with player count instead of bot teammates.
- Coins go to whoever picks them up, and anyone can upgrade any tower.
- Matches are 15 waves long with a boss on waves 5, 10 and 15.
- Build pads are fixed, not free placement.
- The server decides everything, hosted on Cloudflare Durable Objects with a Node fallback.
- Three.js and TypeScript.
- Solo runs in the browser.
- Phones are fully supported from the start.
- Heroes regenerate health. Nearby enemies turn to attack heroes.
- The game's text is in English, kept in one file so it can be translated later.
- Putting it online uses your Cloudflare account under a subdomain of your choosing. Until then, everything runs and is tested locally.

**Left to the builder:**
- All the numbers: costs, damage, health, wave sizes and cooldowns, with the targets in §7 as limits.
- The exact layout of the map and pads.
- The binary message layout.
- Folder and file structure inside each part.
- Effects and sound design.
