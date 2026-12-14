// The host screen. Solo: you play with keyboard, mouse, gamepad or touch. Party: this
// screen (a TV or laptop) shows the match and phones join as controllers, or PC players
// join with the code and play on their own screens.
// The whole match runs on the host at a fixed 30 steps a second. A PC player's screen
// (guest) runs no match of its own: it draws the host's snapshots and sends its input.
import qrcode from "qrcode-generator";
import { Game, idleInput, type Command, type GameEvent, type Hero, type PlayerInput } from "../sim/game";
import { DAMAGE_KINDS, DT, GUN, HERO, JOURNEY_M, THROTTLE_NAME, WAGON_INFO, WAVES } from "../sim/tuning";
import { trainSpan } from "../sim/train";
import { Sfx } from "./audio";
import { cards, contextButtons, earlyOffer, gunOffer, statLine, type PadStatus } from "./context";
import { Input } from "./input";
import { GuestLink, SNAP_MS, encodeSnap, netEvents } from "./net";
import { blockZoom } from "./nozoom";
import { PartyHost, type Pad } from "./party";
import { HERO_COLORS, Renderer } from "./render";

const $ = (id: string) => document.getElementById(id)!;
const ME = "me";
const MAX_PLAYERS = 6;
const RESIST_NAME = { kinetic: "bullets", fire: "fire", frost: "frost", blast: "blasts", pierce: "bolts" };
const hex = (c: number) => `#${c.toString(16).padStart(6, "0")}`;

const renderer = new Renderer($("view"));
const input = new Input($("view"), $("stickL"), $("stickR"));
if (input.touch) blockZoom();
const sfx = new Sfx();
const hudCache = new Map<string, string>();
let game = new Game(1);
let running = false;
let paused = false;
let lobby = false;
let acc = 0;
let startedAt = 0;
let lastHp = HERO.hp;
let party: PartyHost | null = null;
let guest: GuestLink | null = null;
let localId: string | null = ME;
let matchId = "";

function newGame() {
	game = new Game((Math.random() * 2 ** 31) | 0);
	matchId = Math.random().toString(36).slice(2, 8);
	if (localId) game.addPlayer(localId, party ? "Host" : "You");
	if (party) for (const p of party.pads.values()) if (p.connected) game.addPlayer(p.id, p.name);
	acc = 0;
	startedAt = performance.now();
	hudCache.clear();
	lastHp = HERO.hp;
	buildTrainBar();
}

const me = (): Hero | undefined => (localId ? game.heroes.find((h) => h.id === localId) : undefined);

function autoTarget(h: { x: number; y: number }) {
	let best = HERO.range - 3, t: { x: number; y: number } | null = null;
	for (const e of game.enemies) {
		const d = Math.hypot(e.x - h.x, e.y - h.y) - e.r;
		if (d < best) { best = d; t = e; }
	}
	return t;
}

// ---------- commands from keys and buttons ----------

function command(c: Command) {
	sfx.start();
	input.push(c);
}

input.onKey = (k) => {
	if (k === "p" || k === "escape") { if (running && !guest) setPaused(!paused); return; }
	if (k === "m") { toggleMute(); return; }
	if (k === "g") { renderer.setQuality(!renderer.high); toast(renderer.high ? "High graphics" : "Low graphics"); return; }
	if (!running || paused) return;
	joinLocal();
	const h = me();
	if (!h) return;
	const b = contextButtons(game, h).find((b) => b.key.toLowerCase() === k);
	if (b) command(b.cmd);
	else if (k === "f") command({ t: "gun" });
	else if (k === "n") command({ t: "early" });
	else if ((k === "7" || k === "8" || k === "9") && h.offer.length) command({ t: "perk", pick: +k - 7 });
	else if (k === "enter") command({ t: "ready" });
	else if (k === "z" || k === "c") vote(k === "z" ? 0 : 1);
};

// in party mode the host can still grab the keyboard and play
function joinLocal() {
	if (localId || !party || !running) return;
	localId = ME;
	game.addPlayer(ME, "Host");
	lastHp = HERO.hp;
}

function vote(pick: number) {
	if (game.phase === "build" && game.routeOptions[pick]) command({ t: "route", pick });
}

$("build").addEventListener("pointerdown", (e) => {
	const b = (e.target as HTMLElement).closest("button");
	if (!b || b.disabled) return;
	e.preventDefault();
	e.stopPropagation();
	command(JSON.parse(b.dataset.cmd!) as Command);
});
$("vote").addEventListener("pointerdown", (e) => {
	const b = (e.target as HTMLElement).closest("button");
	if (!b) return;
	e.preventDefault();
	e.stopPropagation();
	joinLocal();
	if (b.dataset.pick === "ready") command({ t: "ready" });
	else vote(Number(b.dataset.pick));
});
const tap = (id: string, fn: () => void) => $(id).addEventListener("pointerdown", (e) => { e.preventDefault(); e.stopPropagation(); fn(); });
tap("skillQ", () => input.pressAbility());
tap("skillE", () => input.pressUlt());
tap("skillD", () => input.pressDash());
tap("early", () => { joinLocal(); command({ t: "early" }); });
$("cards").addEventListener("pointerdown", (e) => {
	const b = (e.target as HTMLElement).closest("button");
	if (!b) return;
	e.preventDefault();
	e.stopPropagation();
	command({ t: "perk", pick: Number(b.dataset.pick) });
});
tap("skillF", () => { if (running) command({ t: "gun" }); });
tap("muteBtn", () => toggleMute());
tap("pauseBtn", () => { if (running && !guest) setPaused(!paused); });

function toggleMute() {
	sfx.setMuted(!sfx.muted);
	$("muteBtn").style.opacity = sfx.muted ? "0.45" : "1";
}

function setPaused(p: boolean) {
	paused = p;
	$("pause").hidden = !p;
	if (p) sfx.suspend(); else sfx.resume();
}
$("resumeBtn").addEventListener("click", () => setPaused(false));
addEventListener("visibilitychange", () => { if (document.hidden && running && !paused && !guest) setPaused(true); });

function play() {
	sfx.start();
	lobby = false;
	newGame();
	running = true;
	setPaused(false);
	for (const id of ["start", "end", "lobby"]) $(id).hidden = true;
	document.body.classList.toggle("party", !!party);
	banner("All aboard!", `The Swarm hits in ${Math.ceil(game.timer)} s · build towers on the wagons`, 3200);
}
$("playBtn").addEventListener("click", () => { localId = ME; play(); });
$("againBtn").addEventListener("click", () => {
	if (guest) { $("end").hidden = true; showGuestWait(); return; }
	if (party) openLobby(); else play();
});
$("lobbyStart").addEventListener("click", () => play());
$("partyBtn").addEventListener("click", () => openLobby());
$("lobbyBack").addEventListener("click", () => {
	party?.close();
	party = null;
	localId = ME;
	lobby = false;
	document.body.classList.remove("party");
	$("lobby").hidden = true;
	$("start").hidden = false;
	newGame();
});
if (input.touch) $("keysHelp").textContent = "Left thumb moves · right thumb aims and fires (or let it auto-aim) · buttons for grenade, strike and building";

// ---------- party lobby ----------

function openLobby() {
	sfx.start();
	if (!party) {
		party = new PartyHost();
		party.onChange = () => { syncPads(); drawLobby(); };
		const qr = qrcode(0, "M");
		qr.addData(party.joinUrl);
		qr.make();
		$("qr").innerHTML = qr.createSvgTag({ scalable: true, margin: 2 });
		$("roomCode").textContent = party.code;
		$("joinUrl").textContent = `${location.host}/j`;
	}
	running = false;
	lobby = true;
	localId = null;
	newGame();
	document.body.classList.add("party");
	for (const id of ["start", "end", "pause"]) $(id).hidden = true;
	$("lobby").hidden = false;
	drawLobby();
}

function drawLobby() {
	if (!party) return;
	const list = $("players");
	list.innerHTML = "";
	const heroes = game.heroes.filter((h) => party!.pads.get(h.id)?.connected);
	for (const h of heroes) {
		const li = document.createElement("li");
		li.textContent = party.pads.get(h.id)?.pc ? `${h.name} · PC` : h.name;
		li.style.setProperty("--c", hex(HERO_COLORS[h.slot % HERO_COLORS.length]));
		list.append(li);
	}
	$("lobbyWait").textContent = !party.online ? "Connecting…" : heroes.length ? `${heroes.length} on board · press Start on any phone or here` : "Waiting for players…";
	($("lobbyStart") as HTMLButtonElement).disabled = !heroes.length;
}

// pads that join get a hero; pads gone for a while lose theirs
function syncPads() {
	if (!party) return;
	for (const p of [...party.pads.values()]) {
		const has = game.heroes.some((h) => h.id === p.id);
		if (p.connected && !has) {
			if (game.heroes.length >= MAX_PLAYERS) { party.send(p.id, { t: "full" }); party.forget(p.id); continue; }
			const h = game.addPlayer(p.id, p.name);
			if (running) toast(`${h.name} jumped aboard`);
		}
		if (has && !p.connected && lobby) { game.removePlayer(p.id); party.forget(p.id); }
	}
}

function padInput(id: string): PlayerInput {
	const p = party!.pads.get(id);
	const h = game.heroes.find((h) => h.id === id)!;
	if (!p) return idleInput();
	if (!p.connected && performance.now() - p.goneAt > 30000) {
		game.removePlayer(id);
		party!.forget(id);
		return idleInput();
	}
	if (p.pc) return pcInput(p);
	const inp: PlayerInput = { mx: p.mx, my: p.my, ax: h.x + Math.cos(h.aim) * 8, ay: h.y + Math.sin(h.aim) * 8, fire: false, ability: p.grenade, ult: p.ult, dash: p.dash, cmds: p.cmds };
	if (p.aim && Math.hypot(p.dx, p.dy) > 0.25) {
		inp.ax = h.x + p.dx * 12;
		inp.ay = h.y + p.dy * 12;
		inp.fire = true;
	} else {
		const t = autoTarget(h);
		if (t) { inp.ax = t.x; inp.ay = t.y; inp.fire = true; }
	}
	p.grenade = p.ult = p.dash = false;
	p.cmds = [];
	return inp;
}

// a PC player's own step of keyboard and mouse
function pcInput(p: Pad): PlayerInput {
	const st = party!.takeStep(p);
	if (!st) return idleInput();
	return { mx: st.mx, my: st.my, ax: st.ax, ay: st.ay, fire: st.fire, ability: st.ability, ult: st.ult, dash: st.dash, cmds: st.cmds };
}

// snapshots for the PC players, with the events since the last one
let lastSnap = 0;
let snapEvents: GameEvent[] = [];
function sendSnap(now: number) {
	if (!party?.viewers) { snapEvents = []; return; }
	if (now - lastSnap < SNAP_MS) return;
	lastSnap = now;
	const acks = new Map<string, number>();
	for (const p of party.pads.values()) if (p.pc) acks.set(p.id, p.ack);
	party.sendView(encodeSnap(game, { m: matchId, running, lobby, paused, acks }, snapEvents));
	snapEvents = [];
}

// a heartbeat of stillness on the biggest hits
let frozenUntil = 0;
function hitStop(ms: number) {
	frozenUntil = performance.now() + ms;
}

let lastStatus = 0;
const padHp = new Map<string, number>();
function sendStatus(now: number) {
	if (!party || now - lastStatus < 120) return;
	lastStatus = now;
	const tail = game.trainX + trainSpan(game.cars).back;
	for (const p of party.pads.values()) {
		if (!p.connected) continue;
		if (p.start && lobby) { p.start = false; play(); }
		p.start = false;
		if (p.pc) continue; // PC players get snapshots instead
		const h = game.heroes.find((h) => h.id === p.id);
		if (!h) continue;
		const st: PadStatus = {
			t: "s", slot: h.slot, name: h.name, lobby, coins: h.coins, hp: h.hp / HERO.hp, alive: h.alive,
			back: Math.max(0, Math.ceil(h.respawnAt - game.t)), phase: game.phase, wave: game.wave, timer: Math.ceil(game.timer), ready: h.ready,
			g: h.grenadeCd / HERO.grenadeCd, u: h.ult, gun: GUN[h.gun].name, gunNext: running ? gunOffer(game, h) : null,
			d: h.dashCd / game.heroStats(h).dashCd, cards: cards(h), early: running ? earlyOffer(game) : null, stats: statLine(game, h),
			btns: running ? contextButtons(game, h).map((b) => ({ label: b.label, sub: b.sub, cost: b.cost, ok: b.cost === undefined || h.coins >= b.cost, cmd: b.cmd, cls: b.cls })) : [],
			routes: running && game.phase === "build" ? game.routeOptions.map((r, i) => ({ name: r.name, blurb: r.blurb, votes: game.heroes.filter((x) => x.vote === i).length })) : [],
			vote: h.vote,
			behind: running && h.alive && h.x < tail - 10,
			end: game.phase === "won" ? "won" : game.phase === "lost" ? "lost" : "",
		};
		party.send(p.id, st);
		const prev = padHp.get(p.id) ?? 1;
		if (st.hp < prev - 0.04 && h.alive) party.send(p.id, { t: "buzz", ms: 40 });
		padHp.set(p.id, st.hp);
	}
}

// ---------- messages ----------

let bannerTimer = 0;
function banner(text: string, sub = "", ms = 1800) {
	const el = $("banner");
	el.innerHTML = "";
	el.append(text);
	if (sub) { const s = document.createElement("small"); s.textContent = sub; el.append(s); }
	el.style.opacity = "1";
	clearTimeout(bannerTimer);
	bannerTimer = window.setTimeout(() => (el.style.opacity = "0"), ms);
}
let toastTimer = 0;
function toast(text: string) {
	const el = $("toast");
	el.textContent = text;
	el.style.opacity = "1";
	clearTimeout(toastTimer);
	toastTimer = window.setTimeout(() => (el.style.opacity = "0"), 1800);
}

function heroName(id: string) {
	return game.heroes.find((h) => h.id === id)?.name ?? "";
}

function onEvents(events: GameEvent[]) {
	renderer.onEvents(events, game);
	for (const ev of events) {
		switch (ev.t) {
			case "shot": sfx.shot(); break;
			case "tracer": sfx.tower(); break;
			case "death":
				sfx.death();
				if (ev.kind === "brood" || ev.kind === "worm") { hitStop(260); banner(ev.kind === "worm" ? "Sandworm down!" : "Broodmother down!", "", 1600); }
				break;
			case "boom": sfx.boom(ev.big); break;
			case "steam": sfx.pulse(); break;
			case "twin":
				sfx.boom(true);
				hitStop(140);
				banner("TWIN STRIKE!", "Two strikes at once tear the ground open", 1600);
				break;
			case "coin": if (ev.hero === localId || party) sfx.coin(ev.v); break;
			case "build": case "sell": case "repair": sfx.build(); break;
			case "gun":
				sfx.build();
				if (ev.id === localId) banner(ev.name, GUN[ev.level + 1] ? `Next: ${GUN[ev.level + 1].name}` : "Fully upgraded", 1400);
				else { toast(`${heroName(ev.id)} got the ${ev.name}`); party?.send(ev.id, { t: "buzz", ms: 80, text: ev.name }); }
				break;
			case "pulse": sfx.pulse(); break;
			case "strike": sfx.strike(); break;
			case "denied":
				if (ev.id === localId) { sfx.denied(); toast(ev.why); }
				else party?.send(ev.id, { t: "buzz", ms: 60, text: ev.why });
				break;
			case "streak":
				banner(`${ev.name.toUpperCase()}!`, `${heroName(ev.id)} +${ev.coins} coins`, 1400);
				party?.send(ev.id, { t: "buzz", ms: 120, text: `${ev.name}! +${ev.coins}` });
				break;
			case "wave": {
				sfx.wave(ev.boss);
				const boss = ev.n === 7 ? "The Sandworm is coming up the track from behind! Shoot it, or pull the lever to Fast"
					: ev.n === 10 ? "The Broodmother AND the Sandworm. Everything you've got"
					: "The Broodmother is coming. Towers barely scratch her";
				banner(`Wave ${ev.n}`, ev.boss ? boss : ev.n === 1 ? "Here they come" : `${game.route.name} · ${WAVES - ev.n + 1} to go`, ev.boss ? 3200 : 2200);
				break;
			}
			case "early":
				sfx.wave(false);
				banner(`Wave ${ev.n} called early!`, `${heroName(ev.by)} brought it on · +${ev.bonus} coins each`, 2000);
				break;
			case "crate":
				sfx.coin(12);
				if (ev.hero !== localId) party?.send(ev.hero, { t: "buzz", ms: 60, text: { coins: "Crate: coins!", gun: "Crate: gun upgrade!", strike: "Crate: strike ready!", repair: "Crate: train repaired!" }[ev.loot] });
				break;
			case "perk":
				sfx.build();
				if (ev.id !== localId) toast(`${heroName(ev.id)} took ${ev.name}`);
				break;
			case "restored":
				sfx.cleared();
				setTimeout(() => banner("Train restored", "The crew patched up every car after the boss", 2200), 2300);
				hitStop(220);
				break;
			case "wagon": {
				const car = game.cars[ev.id];
				if (car.type !== "flat") banner(WAGON_INFO[car.type].name, `Coupled on at the back: ${WAGON_INFO[car.type].text}`, 2400);
				break;
			}
			case "throttle":
				toast(`${heroName(ev.by)} set the speed to ${THROTTLE_NAME[ev.level]}`);
				break;
			case "dash": break;
			case "cleared":
				sfx.cleared();
				banner("Wave cleared", `+${ev.bonus} coins · a junction is coming: vote for a route`, 2400);
				break;
			case "adapt":
				setTimeout(() => banner("The Swarm adapts", `It now shrugs off ${Math.round(ev.level * 100)}% of ${RESIST_NAME[ev.kind]}. Mix it up!`, 2800), 2600);
				break;
			case "route": banner(ev.name, ev.blurb, 2000); break;
			case "carDown":
				sfx.breach();
				toast(ev.id === 0 ? "The engine is wrecked!" : "A wagon is wrecked! Stand on it and repair (R)");
				break;
			case "carHit": if (ev.id === 0 && game.loco.hp < game.loco.maxHp * 0.3) toast("The engine is failing! Repair it (R)"); break;
			case "towerDown": toast("A tower was lost with its wagon"); break;
			case "heroDown":
				if (ev.id === localId) banner("You're down", `Back on the train in ${HERO.respawn} s`, 2000);
				else party?.send(ev.id, { t: "buzz", ms: 400, text: "You're down" });
				break;
			case "won": case "lost": endMatch(ev.t === "won"); break;
		}
	}
	const h = me();
	if (h) {
		if (h.hp < lastHp - 0.5) sfx.hurt();
		lastHp = h.hp;
	}
}

function endMatch(won: boolean) {
	running = false;
	$("endTitle").textContent = won ? "You reached Haven!" : "The train is lost";
	$("againBtn").textContent = guest ? "OK" : "Play again";
	$("endSub").textContent = won ? `All ${WAVES} waves survived. The Swarm couldn't stop you.` : `You made it to wave ${game.wave} of ${WAVES}, ${Math.round(game.trainX)} m down the line.`;
	const mins = Math.floor((performance.now() - startedAt) / 60000);
	const box = $("endStats");
	box.innerHTML = "";
	const cell = (v: number | string, l: string, color?: number) => {
		const d = document.createElement("div");
		const b = document.createElement("b"), s = document.createElement("span");
		b.textContent = String(v);
		s.textContent = l;
		if (color !== undefined) b.style.color = hex(color);
		d.append(b, s);
		box.append(d);
	};
	const h = me();
	if (h && !party) {
		cell(h.stats.kills, "kills");
		cell(h.stats.coins, "coins collected");
		cell(h.stats.bestStreak, "best streak");
		cell(`${mins} min`, "played");
	} else {
		for (const x of [...game.heroes].sort((a, b) => b.stats.kills - a.stats.kills)) cell(x.stats.kills, `${x.name} kills · best streak ${x.stats.bestStreak}`, HERO_COLORS[x.slot % HERO_COLORS.length]);
	}
	$("againBtn").textContent = party ? "Back to lobby" : "Play again";
	setTimeout(() => ($("end").hidden = false), 1500);
}

// ---------- HUD ----------

function set(id: string, prop: "text" | "width" | "height" | "class" | "display" | "title", value: string) {
	const key = id + prop;
	if (hudCache.get(key) === value) return;
	hudCache.set(key, value);
	const el = $(id);
	if (prop === "text") el.textContent = value;
	else if (prop === "width") el.style.width = value;
	else if (prop === "height") el.style.height = value;
	else if (prop === "display") el.style.display = value;
	else if (prop === "title") el.title = value;
	else el.className = value;
}
const pct = (v: number) => `${Math.max(0, Math.min(100, v * 100)).toFixed(1)}%`;

function buildTrainBar() {
	const bar = $("trainBar");
	bar.innerHTML = "";
	// last wagon on the left, engine on the right, like the train on screen
	for (let i = game.cars.length - 1; i >= 0; i--) {
		const d = document.createElement("div");
		d.className = i === 0 ? "car loco" : "car";
		const f = document.createElement("i");
		f.id = `car${i}`;
		d.append(f);
		bar.append(d);
	}
}

function updateHud() {
	const h = me();
	set("coins", "text", h ? String(h.coins) : "");
	set("coins", "display", h ? "flex" : "none");
	if (game.phase === "build") {
		set("waveText", "text", game.wave === 0 ? "All aboard" : `Wave ${game.wave} cleared`);
		const ready = game.heroes.filter((x) => x.ready).length;
		set("waveSub", "text", lobby ? "Waiting in the station" : `Wave ${game.wave + 1} in ${Math.ceil(game.timer)} s${game.heroes.length > 1 ? ` · ${ready}/${game.heroes.length} ready` : ""}`);
	} else {
		set("waveText", "text", `Wave ${game.wave} of ${WAVES}`);
		set("waveSub", "text", `${game.remaining} left · ${game.route.name}`);
	}
	// a Depot couples on new wagons mid-run, so the bar has to grow with the train
	if ($("trainBar").children.length !== game.cars.length) {
		buildTrainBar();
		for (const k of [...hudCache.keys()]) if (k.startsWith("car")) hudCache.delete(k);
	}
	game.cars.forEach((c, i) => {
		set(`car${i}`, "height", pct(Math.max(0, c.hp) / c.maxHp));
		set(`car${i}`, "class", !c.alive ? "dead" : c.hp < c.maxHp * 0.35 ? "low" : "");
	});
	set("speedText", "text", `Speed: ${THROTTLE_NAME[game.throttle]}`);
	set("speedText", "class", `speed s${game.throttle}`);
	const early = running ? earlyOffer(game) : null;
	set("early", "display", early ? "block" : "none");
	if (early) set("early", "text", `${input.touch ? "" : "[N] "}Call wave ${early.next} now · +${early.bonus} coins`);
	set("dist", "text", JOURNEY_M - game.trainX > 0 ? `${Math.round(JOURNEY_M - game.trainX)} m to Haven` : "Haven in sight");
	const res = DAMAGE_KINDS.filter((k) => game.resist[k] > 0.01).map((k) => `${RESIST_NAME[k]} −${Math.round(game.resist[k] * 100)}%`).join(" · ");
	set("adapt", "text", res ? `Swarm resists ${res}` : "");
	set("adapt", "display", res ? "block" : "none");

	set("bottom", "display", h ? "flex" : "none");
	if (h) {
		set("meFill", "width", pct(h.hp / HERO.hp));
		set("meText", "text", h.alive ? (h.streak >= 5 ? `Streak ${h.streak}` : `Trooper · ${Math.ceil(h.hp)} health`) : `Back in ${Math.max(0, Math.ceil(h.respawnAt - game.t))} s`);
		set("skillQFill", "height", pct(h.grenadeCd / HERO.grenadeCd));
		set("skillQ", "class", h.grenadeCd <= 0 ? "skill ready" : "skill");
		set("skillEFill", "height", pct(1 - h.ult));
		set("skillE", "class", h.ult >= 1 ? "skill ready" : "skill");
		const offer = gunOffer(game, h);
		set("skillDFill", "height", pct(h.dashCd / game.heroStats(h).dashCd));
		set("skillD", "class", h.dashCd <= 0 ? "skill ready" : "skill");
		set("stats", "text", statLine(game, h));
		set("skillFName", "text", offer ? `${offer.cost}` : "MAX");
		set("skillF", "class", offer?.ok ? "skill ready gun" : "skill gun");
		set("skillF", "title", offer ? `Upgrade to ${offer.name} for ${offer.cost} coins` : `${GUN[h.gun].name} (max)`);
		const tail = game.trainX + trainSpan(game.cars).back;
		set("warn", "display", running && h.alive && h.x < tail - 10 ? "block" : "none");
	} else set("warn", "display", "none");

	let bhp = 0, bmax = 0;
	const bosses = new Set<string>();
	for (const e of game.enemies) if (e.kind === "brood" || e.kind === "worm") { bhp += e.hp; bmax += e.maxHp; bosses.add(e.kind === "worm" ? "Sandworm" : "Broodmother"); }
	set("boss", "display", bmax > 0 ? "block" : "none");
	set("bossName", "text", [...bosses].join(" & "));
	if (bmax > 0) set("bossFill", "width", pct(bhp / bmax));

	updateTeam();
	updateVote();
	updateCards();
	updateBuildPanel();
}

function updateTeam() {
	const show = !!party && running;
	set("team", "display", show ? "flex" : "none");
	if (!show) return;
	const sig = game.heroes.map((h) => `${h.name}${h.coins}${h.alive}${h.ready}${Math.round(h.hp / 12)}`).join("|") + game.phase;
	if (hudCache.get("team") === sig) return;
	hudCache.set("team", sig);
	const el = $("team");
	el.innerHTML = "";
	for (const h of game.heroes) {
		const d = document.createElement("div");
		d.className = h.alive ? "" : "down";
		d.style.setProperty("--c", hex(HERO_COLORS[h.slot % HERO_COLORS.length]));
		const n = document.createElement("b");
		n.textContent = h.name + (game.phase === "build" && h.ready ? " ✓" : "");
		const c = document.createElement("em");
		c.textContent = String(h.coins);
		const bar = document.createElement("i");
		bar.style.width = pct(h.hp / HERO.hp);
		d.append(n, c, bar);
		el.append(d);
	}
}

function updateVote() {
	const show = running && game.phase === "build" && game.routeOptions.length > 0;
	const h = me();
	const sig = show ? game.routeOptions.map((r, i) => `${r.id}${game.heroes.filter((x) => x.vote === i).map((x) => x.slot).join(",")}`).join("|") + (h?.vote ?? "") + (h?.ready ?? "") + !!h : "";
	if (hudCache.get("vote") === sig) return;
	hudCache.set("vote", sig);
	const el = $("vote");
	el.style.display = show ? "flex" : "none";
	el.innerHTML = "";
	if (!show) return;
	const title = document.createElement("p");
	title.textContent = "Junction ahead · vote for a route";
	el.append(title);
	game.routeOptions.forEach((r, i) => {
		const b = document.createElement("button");
		b.dataset.pick = String(i);
		b.className = h?.vote === i ? "picked" : "";
		b.style.setProperty("--tint", hex(r.tint));
		const t = document.createElement("b");
		t.textContent = `${input.touch || !h ? "" : i === 0 ? "[Z] " : "[C] "}${r.name}`;
		const s = document.createElement("span");
		s.textContent = r.blurb;
		const dots = document.createElement("div");
		dots.className = "dots";
		for (const x of game.heroes.filter((x) => x.vote === i)) {
			const dot = document.createElement("i");
			dot.style.background = hex(HERO_COLORS[x.slot % HERO_COLORS.length]);
			dots.append(dot);
		}
		b.append(t, s, dots);
		el.append(b);
	});
	if (h && !h.ready) {
		const go = document.createElement("button");
		go.dataset.pick = "ready";
		go.className = "ready";
		go.textContent = input.touch ? "Ready" : "[Enter] Ready";
		el.append(go);
	}
}

function updateCards() {
	const h = me();
	const list = h && running ? cards(h) : [];
	const sig = list.map((c) => c.name).join("|");
	if (hudCache.get("cards") === sig) return;
	hudCache.set("cards", sig);
	const el = $("cards");
	el.style.display = list.length ? "flex" : "none";
	el.innerHTML = "";
	if (!list.length) return;
	const title = document.createElement("p");
	title.textContent = "Pick an upgrade";
	el.append(title);
	list.forEach((c, i) => {
		const b = document.createElement("button");
		b.dataset.pick = String(i);
		const n = document.createElement("b");
		n.textContent = `${input.touch ? "" : `[${7 + i}] `}${c.name}${c.level ? ` ${c.level}` : ""}`;
		const t = document.createElement("span");
		t.textContent = c.text;
		b.append(n, t);
		el.append(b);
	});
}

function updateBuildPanel() {
	const h = me();
	const btns = running && h ? contextButtons(game, h) : [];
	if (running && h && game.phase === "build" && !h.ready && game.routeOptions.length === 0) btns.push({ cls: "", label: "Start wave", sub: "now", key: "Enter", cmd: { t: "ready" } });
	const sig = btns.map((b) => `${b.label}${b.sub}${b.cost}${h && b.cost !== undefined && h.coins >= b.cost}`).join("|");
	if (hudCache.get("build") === sig) return;
	hudCache.set("build", sig);
	const el = $("build");
	el.style.display = btns.length ? "flex" : "none";
	el.innerHTML = "";
	for (const b of btns) {
		const btn = document.createElement("button");
		btn.className = b.cls;
		btn.dataset.cmd = JSON.stringify(b.cmd);
		btn.disabled = b.cost !== undefined && h!.coins < b.cost;
		const t = document.createElement("b");
		t.textContent = b.label;
		const s = document.createElement("span");
		s.textContent = `${input.touch ? "" : `[${b.key}] `}${b.sub} `;
		btn.append(t, s);
		if (b.cost !== undefined) { const c = document.createElement("em"); c.textContent = `${b.cost}`; btn.append(c); }
		el.append(btn);
	}
}

// ids for the bar fills
$("me").querySelector(".bar i")!.id = "meFill";
$("skillQ").querySelector("i")!.id = "skillQFill";
$("skillE").querySelector("i")!.id = "skillEFill";
$("skillD").querySelector("i")!.id = "skillDFill";
$("boss").querySelector(".bar i")!.id = "bossFill";

newGame();
renderer.resize();
addEventListener("resize", () => renderer.resize());

// ---------- joining a game on a PC ----------

const store = (k: string, v?: string) => {
	try {
		if (v === undefined) return localStorage.getItem(k) ?? "";
		localStorage.setItem(k, v);
	} catch { /* private mode */ }
	return v ?? "";
};

function openJoin(code = "") {
	$("start").hidden = true;
	$("joinBox").hidden = false;
	$("joinErr").textContent = "";
	const c = $("joinCode") as HTMLInputElement, n = $("joinName") as HTMLInputElement;
	if (code) c.value = code.toUpperCase().slice(0, 4);
	n.value ||= store("defender.name");
	(c.value ? n : c).focus();
}
$("joinBtn").addEventListener("click", () => openJoin());
$("joinBack").addEventListener("click", () => { $("joinBox").hidden = true; $("start").hidden = false; });
$("joinForm").addEventListener("submit", (e) => {
	e.preventDefault();
	const code = ($("joinCode") as HTMLInputElement).value.trim().toUpperCase();
	const name = ($("joinName") as HTMLInputElement).value.trim().slice(0, 12) || "Player";
	if (!/^[A-Z]{4}$/.test(code)) { $("joinErr").textContent = "The code is the 4 letters on the host's screen"; return; }
	store("defender.name", name);
	startGuest(code, name);
});
$("gwStart").addEventListener("click", () => guest?.send({ t: "start" }));
$("gwLeave").addEventListener("click", () => leaveGuest());

function startGuest(code: string, name: string) {
	sfx.start();
	// one id per tab, kept across reloads, so a refresh gets your hero back
	let id = "";
	try { id = sessionStorage.getItem("defender.gid") ?? ""; } catch { /* private mode */ }
	if (!id) {
		id = "pc" + Math.random().toString(36).slice(2, 10);
		try { sessionStorage.setItem("defender.gid", id); } catch { /* private mode */ }
	}
	history.replaceState(null, "", `?join=${code}`);
	guest = new GuestLink(code, id, name);
	localId = id;
	running = false;
	lobby = true;
	$("joinBox").hidden = true;
	document.body.classList.remove("party");
	document.body.classList.add("guest");
	guest.onNewMatch = () => {
		game = guest!.game;
		hudCache.clear();
		buildTrainBar();
		startedAt = performance.now();
		lastHp = HERO.hp;
		disp = null;
		$("end").hidden = true;
	};
	guest.onEvents = (ev) => onEvents(ev);
	guest.onMsg = (m) => {
		if (m.t === "buzz") { if (m.text) toast(m.text); }
		else if (m.t === "full") { leaveGuest(); openJoin(code); $("joinErr").textContent = "That game is full: six players already"; }
		else if (m.t === "nohost") { leaveGuest(); openJoin(code); $("joinErr").textContent = "No game with that code. The host presses Host a game and reads you the code"; }
	};
	showGuestWait();
}

function leaveGuest() {
	guest?.close();
	guest = null;
	document.body.classList.remove("guest");
	localId = ME;
	running = false;
	lobby = false;
	history.replaceState(null, "", location.pathname);
	$("guestWait").hidden = true;
	$("end").hidden = true;
	$("start").hidden = false;
	newGame();
}

function showGuestWait() {
	const link = guest;
	if (!link) return;
	const snap = link.latest;
	const wait = !link.online || !snap || snap.lobby || snap.paused;
	$("guestWait").hidden = !wait || !$("end").hidden;
	if (!wait) return;
	$("gwTitle").textContent = !link.online ? (link.ever ? "Reconnecting…" : `Joining ${link.code}…`) : !snap ? "Connected" : snap.paused ? "The host paused the game" : `You're in ${link.code}`;
	$("gwSub").textContent = !link.online || !snap ? "Waiting for the host's screen" : snap.paused ? "It carries on when they come back" : "Press Start when everyone is aboard";
	($("gwStart") as HTMLButtonElement).hidden = !snap?.lobby || !link.online;
	const sig = snap ? snap.heroes.map((h) => h.name + h.slot).join("|") : "";
	if (hudCache.get("gwPlayers") === sig) return;
	hudCache.set("gwPlayers", sig);
	const list = $("gwPlayers");
	list.innerHTML = "";
	for (const h of snap?.heroes ?? []) {
		const li = document.createElement("li");
		li.textContent = h.id === link.id ? `${h.name} (you)` : h.name;
		li.style.setProperty("--c", hex(HERO_COLORS[h.slot % HERO_COLORS.length]));
		list.append(li);
	}
}

let inAcc = 0;
let disp: { x: number; y: number } | null = null; // where we draw our own hero
let lastMove = { x: 0, y: 0 };
function guestFrame(now: number, dt: number, mouseWorld: { x: number; y: number } | null) {
	const link = guest!;
	try {
		const ok = link.update(dt);
		showGuestWait();
		if (!ok) { renderer.draw(game, 1, dt, { localId, aim: null, party: false, now }); return; }
		game = link.game;
		const snap = link.latest!;
		lobby = snap.lobby;
		running = snap.running && !snap.lobby && game.phase !== "won" && game.phase !== "lost";
		const h = me();
		const speed = h ? game.heroStats(h).speed : HERO.speed;
		// our keys and mouse go to the host once per match step
		inAcc = Math.min(inAcc + dt, DT * 3);
		while (inAcc >= DT) {
			inAcc -= DT;
			if (!h || !running) continue;
			const inp = input.sample(h.alive ? h : null, mouseWorld, () => autoTarget(h));
			link.sendInput(inp);
			let mx = Math.max(-1, Math.min(1, inp.mx)), my = Math.max(-1, Math.min(1, inp.my));
			const l = Math.hypot(mx, my);
			if (l > 1) { mx /= l; my /= l; }
			lastMove = { x: mx, y: my };
			if (disp) { disp.x += mx * speed * DT; disp.y = Math.max(-60, Math.min(60, disp.y + my * speed * DT)); }
		}
		// our own hero moves at once; the host's answer only nudges it
		const p = h?.alive && running ? link.predict(speed) : null;
		if (h && p) {
			if (!disp || Math.hypot(p.x - disp.x, p.y - disp.y) > 6) disp = { ...p };
			else { const k = Math.min(1, dt * 8); disp.x += (p.x - disp.x) * k; disp.y += (p.y - disp.y) * k; }
			h.x = h.px = disp.x + lastMove.x * speed * inAcc;
			h.y = h.py = disp.y + lastMove.y * speed * inAcc;
			if (mouseWorld) h.aim = Math.atan2(mouseWorld.y - h.y, mouseWorld.x - h.x);
		} else disp = null;
		renderer.draw(game, 1, dt, { localId, aim: h?.alive && mouseWorld ? mouseWorld : null, party: false, now });
		updateHud();
	} catch (err) {
		logOnce(err);
	}
}

// ---------- the loop ----------

const MOVE_KEYS = ["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright"];
let last = performance.now();
let slowFor = 0;
function frame(now: number) {
	const dt = Math.min(0.1, (now - last) / 1000);
	last = now;
	const mouseWorld = input.mouse.seen && !input.touch ? renderer.screenToWorld(input.mouse.x, input.mouse.y) : null;
	if (guest) { guestFrame(now, dt, mouseWorld); requestAnimationFrame(frame); return; }
	if (party && running && !localId && (input.mouse.down || MOVE_KEYS.some((k) => input.keys.has(k)))) joinLocal();
	if (running && !paused && now >= frozenUntil) {
		acc += dt;
		let steps = 0;
		while (acc >= DT && steps < 5) {
			const inputs = new Map<string, PlayerInput>();
			const h = me();
			if (h) inputs.set(h.id, input.sample(h.alive ? h : null, mouseWorld, () => autoTarget(h)));
			if (party) for (const x of [...game.heroes]) if (x.id !== localId) inputs.set(x.id, padInput(x.id));
			game.step(inputs);
			if (party) netEvents(game.events, snapEvents);
			try { onEvents(game.events); } catch (err) { logOnce(err); }
			acc -= DT;
			steps++;
		}
		if (steps === 5) acc = 0;
		// drop to low graphics if the device struggles
		slowFor = dt > 1 / 40 ? slowFor + dt : Math.max(0, slowFor - dt);
		if (slowFor > 3 && renderer.high) { renderer.setQuality(false); toast("Switched to low graphics (G to change)"); slowFor = 0; }
	}
	// a bug in the screen or HUD code must never stop the game itself
	try {
		sendStatus(now);
		sendSnap(now);
		const h = me();
		renderer.draw(game, running && !paused ? acc / DT : 1, paused ? 0 : dt, {
			localId,
			aim: h?.alive && mouseWorld ? mouseWorld : null,
			party: !!party,
			now,
		});
		updateHud();
	} catch (err) {
		logOnce(err);
	}
	requestAnimationFrame(frame);
}

let reported = 0;
function logOnce(err: unknown) {
	if (reported++ < 3) console.error(err);
}
requestAnimationFrame(frame);

// handy for testing in the browser console: defender.game()
(window as unknown as { defender: object }).defender = { game: () => game, party: () => party };

// a join link: /?join=ABCD
{
	const code = new URLSearchParams(location.search).get("join");
	if (code !== null) openJoin(/^[A-Za-z]{4}$/.test(code) ? code : "");
}
