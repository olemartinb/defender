// The big screen. Solo Defender runs right here: keyboard, mouse, gamepad or touch.
// Hosting or joining makes this a screen in a room on the server (net.ts), which runs the
// games: the lobby with its QR code and game picker, Defender drawn from the room's
// snapshots, and the word games' shared stage. A PC player also sees their own card.
import qrcode from "qrcode-generator";
import { Game, type Command, type GameEvent, type Hero, type PlayerInput } from "../sim/game";
import { DAMAGE_KINDS, DT, GUN, HERO, JOURNEY_M, THROTTLE_NAME, WAGON_INFO, WAVES } from "../sim/tuning";
import { trainSpan } from "../sim/train";
import type { Card, LobbyView, Stage } from "../net/party";
import { Sfx } from "./audio";
import { CARD_CSS, CardView } from "./cardview";
import { cards, contextButtons, earlyOffer, gunOffer, statLine } from "./context";
import { Input } from "./input";
import { RoomLink } from "./net";
import { blockZoom } from "./nozoom";
import { HERO_COLORS, Renderer } from "./render";
import { STAGE_CSS, drawStage } from "./stage";

const $ = (id: string) => document.getElementById(id)!;
const ME = "me";
const RESIST_NAME = { kinetic: "bullets", fire: "fire", frost: "frost", blast: "blasts", pierce: "bolts" };
const hex = (c: number) => `#${c.toString(16).padStart(6, "0")}`;

const css = document.createElement("style");
css.textContent = CARD_CSS + STAGE_CSS;
document.head.append(css);

const renderer = new Renderer($("view"));
const input = new Input($("view"), $("stickL"), $("stickR"));
if (input.touch) blockZoom();
const sfx = new Sfx();
const hudCache = new Map<string, string>();
let game = new Game(1);
let running = false;
let paused = false;
let acc = 0;
let startedAt = 0;
let lastHp = HERO.hp;
let localId: string | null = ME;

// online: this screen's room, and what it shows
let link: RoomLink | null = null;
let mode: "lobby" | "defender" | "stage" = "lobby";
let lobbyView: LobbyView | null = null;
const cardView = new CardView($("myCard"), (m) => link?.send(m));

function newGame() {
	game = new Game((Math.random() * 2 ** 31) | 0);
	if (localId) game.addPlayer(localId, "You");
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
	if (k === "p" || k === "escape") { if (running && !link) setPaused(!paused); return; }
	if (k === "m") { toggleMute(); return; }
	if (k === "g") { renderer.setQuality(!renderer.high); toast(renderer.high ? "High graphics" : "Low graphics"); return; }
	if (!running || paused) return;
	joinIn();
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

// the big screen in a room can grab the keyboard and play Defender too
let joinAsked = 0;
function joinIn() {
	if (!link || mode !== "defender" || me() || performance.now() - joinAsked < 2000) return;
	joinAsked = performance.now();
	link.joinIn();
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
	joinIn();
	if (b.dataset.pick === "ready") command({ t: "ready" });
	else vote(Number(b.dataset.pick));
});
const tap = (id: string, fn: () => void) => $(id).addEventListener("pointerdown", (e) => { e.preventDefault(); e.stopPropagation(); fn(); });
tap("skillQ", () => input.pressAbility());
tap("skillE", () => input.pressUlt());
tap("skillD", () => input.pressDash());
tap("early", () => { joinIn(); command({ t: "early" }); });
$("cards").addEventListener("pointerdown", (e) => {
	const b = (e.target as HTMLElement).closest("button");
	if (!b) return;
	e.preventDefault();
	e.stopPropagation();
	command({ t: "perk", pick: Number(b.dataset.pick) });
});
tap("skillF", () => { if (running) command({ t: "gun" }); });
tap("muteBtn", () => toggleMute());
tap("pauseBtn", () => { if (running && !link) setPaused(!paused); });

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
addEventListener("visibilitychange", () => { if (document.hidden && running && !paused && !link) setPaused(true); });

// ---------- solo ----------

function playSolo() {
	sfx.start();
	localId = ME;
	newGame();
	running = true;
	setPaused(false);
	for (const id of ["start", "end", "lobby"]) $(id).hidden = true;
	banner("All aboard!", `The Swarm hits in ${Math.ceil(game.timer)} s · build towers on the wagons`, 3200);
}
$("playBtn").addEventListener("click", () => playSolo());
$("againBtn").addEventListener("click", () => {
	if (link) { link.send({ t: "pick", id: "again" }); $("end").hidden = true; }
	else playSolo();
});
$("endLobbyBtn").addEventListener("click", () => {
	$("end").hidden = true;
	if (link) link.send({ t: "pick", id: "lobby" });
	else leaveRoom();
});
if (input.touch) $("keysHelp").textContent = "Defender solo: left thumb moves · right thumb aims and fires (or let it auto-aim)";

// ---------- rooms ----------

const store = (k: string, v?: string) => {
	try {
		if (v === undefined) return localStorage.getItem(k) ?? "";
		localStorage.setItem(k, v);
	} catch { /* private mode */ }
	return v ?? "";
};

// one id per tab, kept across reloads, so a refresh gets your place back
function screenId() {
	let id = "";
	try { id = sessionStorage.getItem("gn.sid") ?? ""; } catch { /* private mode */ }
	if (!id) {
		id = "s" + Math.random().toString(36).slice(2, 10);
		try { sessionStorage.setItem("gn.sid", id); } catch { /* private mode */ }
	}
	return id;
}

const LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ";
const newCode = () => Array.from({ length: 4 }, () => LETTERS[Math.floor(Math.random() * LETTERS.length)]).join("");

function hostRoom() {
	openRoom(newCode(), store("defender.name") || "Screen", true, false);
}

function openRoom(code: string, name: string, host: boolean, play: boolean) {
	sfx.start();
	link?.close();
	localId = screenId();
	link = new RoomLink(code, localId, name, host, play);
	history.replaceState(null, "", `?join=${code}`);
	running = false;
	setPaused(false);
	mode = "lobby";
	lobbyView = null;
	for (const id of ["start", "joinBox", "end"]) $(id).hidden = true;
	document.body.classList.add("online");
	setMode("lobby");
	drawLobby();
	const qr = qrcode(0, "M");
	qr.addData(`${location.origin}/j/${code}`);
	qr.make();
	$("qr").innerHTML = qr.createSvgTag({ scalable: true, margin: 2 });
	$("roomCode").textContent = code;
	$("joinUrl").textContent = `${location.host}/j`;
	const l = link;
	l.onState = () => drawLobby();
	l.onNewMatch = () => {
		game = l.game;
		hudCache.clear();
		buildTrainBar();
		startedAt = performance.now();
		lastHp = HERO.hp;
		disp = null;
		$("end").hidden = true;
		setMode("defender");
		banner("All aboard!", "Build towers on the wagons · keep the engine alive", 3000);
	};
	l.onEvents = (ev) => onEvents(ev);
	l.onMsg = (m) => {
		if (l !== link) return;
		switch (m.t) {
			case "lobby":
				lobbyView = m;
				$("end").hidden = true;
				setMode("lobby");
				drawLobby();
				break;
			case "stage":
				setMode("stage");
				drawStage($("stage"), m as Stage, (id) => l.send({ t: "pick", id }));
				break;
			case "card":
				showMyCard(m as Card);
				break;
			case "buzz":
				if (m.text) toast(m.text);
				break;
			case "taken":
				// someone already has that code: try another
				openRoom(newCode(), name, true, play);
				break;
			case "full":
				leaveRoom();
				openJoin(code);
				$("joinErr").textContent = "That game is full";
				break;
			case "nohost":
				leaveRoom();
				openJoin(code);
				$("joinErr").textContent = "No game with that code. Check the code on the big screen";
				break;
		}
	};
}

function leaveRoom() {
	link?.close();
	link = null;
	localId = ME;
	running = false;
	document.body.classList.remove("online", "mode-lobby", "mode-defender", "mode-stage", "has-card");
	history.replaceState(null, "", location.pathname);
	for (const id of ["lobby", "end", "stage"]) $(id).hidden = true;
	$("start").hidden = false;
	newGame();
}

function setMode(m: typeof mode) {
	if (m !== mode) {
		// a fresh card for the new game
		document.body.classList.remove("has-card");
		cardShown = "";
	}
	mode = m;
	document.body.classList.remove("mode-lobby", "mode-defender", "mode-stage");
	document.body.classList.add(`mode-${m}`);
	$("lobby").hidden = m !== "lobby";
	$("stage").hidden = m !== "stage";
	if (m !== "defender") {
		running = false;
		// a calm backdrop behind the lobby and the word games
		if (game === link?.game || game.heroes.length) { game = new Game(1); hudCache.clear(); buildTrainBar(); }
	}
}

let cardShown = "";
function showMyCard(c: Card) {
	// a PC player's own card; Defender has its own controls
	if (mode === "defender" || mode === "lobby") return;
	cardShown = JSON.stringify(c);
	document.body.classList.add("has-card");
	cardView.show(c);
}

function drawLobby() {
	if (!link) return;
	const v = lobbyView;
	const players = v ? v.members.filter((m) => m.plays) : [];
	const list = $("players");
	const sig = JSON.stringify([players, v?.game, v?.lang, link.online]);
	if (hudCache.get("lobby") === sig) return;
	hudCache.set("lobby", sig);
	list.innerHTML = "";
	for (const m of players) {
		const li = document.createElement("li");
		li.textContent = (m.id === localId ? `${m.name} (this screen)` : m.name) + (m.phone ? "" : " · PC");
		li.style.setProperty("--c", hex(m.color));
		list.append(li);
	}
	const pick = $("gamePick");
	pick.innerHTML = "";
	const sel = v?.games.find((g) => g.id === v.game);
	for (const g of v?.games ?? []) {
		const b = document.createElement("button");
		b.className = g.id === v!.game ? "on" : "";
		const t = document.createElement("b");
		t.textContent = g.name;
		const s = document.createElement("small");
		s.textContent = `${g.blurb} · ${g.min === 1 ? `1–${g.max}` : `${g.min}–${g.max}`} players`;
		b.append(t, s);
		b.addEventListener("click", () => link?.send({ t: "pick", id: `game:${g.id}` }));
		pick.append(b);
	}
	$("langBtn").textContent = v?.lang === "no" ? "Språk: norsk" : "Language: English";
	const enough = !!sel && players.length >= sel.min;
	$("lobbyWait").textContent = !link.online ? "Connecting…" : !players.length ? "Waiting for players…" : !enough && sel ? `${sel.name} needs ${sel.min} players · ${players.length} here` : `${players.length} ${players.length === 1 ? "player" : "players"} ready · anyone can start`;
	($("lobbyStart") as HTMLButtonElement).disabled = !enough;
	$("lobbyStart").textContent = sel ? `Start ${sel.name}` : "Start";
	$("playHere").hidden = players.some((m) => m.id === localId);
}

$("partyBtn").addEventListener("click", () => hostRoom());
$("lobbyStart").addEventListener("click", () => link?.send({ t: "pick", id: "start" }));
$("langBtn").addEventListener("click", () => link?.send({ t: "pick", id: lobbyView?.lang === "no" ? "lang:en" : "lang:no" }));
$("playHere").addEventListener("click", () => link?.joinIn());
$("lobbyBack").addEventListener("click", () => leaveRoom());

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
	if (!/^[A-Z]{4}$/.test(code)) { $("joinErr").textContent = "The code is the 4 letters on the big screen"; return; }
	store("defender.name", name);
	openRoom(code, name, false, true);
});

// a heartbeat of stillness on the biggest hits (solo)
let frozenUntil = 0;
function hitStop(ms: number) {
	frozenUntil = performance.now() + ms;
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
	const shared = !!link && !me(); // a screen everyone watches: no "you"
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
			case "coin": if (ev.hero === localId || shared) sfx.coin(ev.v); break;
			case "build": case "sell": case "repair": sfx.build(); break;
			case "gun":
				sfx.build();
				if (ev.id === localId) banner(ev.name, GUN[ev.level + 1] ? `Next: ${GUN[ev.level + 1].name}` : "Fully upgraded", 1400);
				else toast(`${heroName(ev.id)} got the ${ev.name}`);
				break;
			case "pulse": sfx.pulse(); break;
			case "strike": sfx.strike(); break;
			case "denied":
				if (ev.id === localId) { sfx.denied(); toast(ev.why); }
				break;
			case "streak":
				banner(`${ev.name.toUpperCase()}!`, `${heroName(ev.id)} +${ev.coins} coins`, 1400);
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
			case "crate": sfx.coin(12); break;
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
				if (car && car.type !== "flat") banner(WAGON_INFO[car.type].name, `Coupled on at the back: ${WAGON_INFO[car.type].text}`, 2400);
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
	if (h && !link) {
		cell(h.stats.kills, "kills");
		cell(h.stats.coins, "coins collected");
		cell(h.stats.bestStreak, "best streak");
		cell(`${mins} min`, "played");
	} else {
		for (const x of [...game.heroes].sort((a, b) => b.stats.kills - a.stats.kills)) cell(x.stats.kills, `${x.name} kills · best streak ${x.stats.bestStreak}`, HERO_COLORS[x.slot % HERO_COLORS.length]);
	}
	$("againBtn").textContent = "Play again";
	$("endLobbyBtn").textContent = link ? "Pick another game" : "Main menu";
	setTimeout(() => { if (mode === "defender" || !link) $("end").hidden = false; }, 1500);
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
		set("waveSub", "text", `Wave ${game.wave + 1} in ${Math.ceil(game.timer)} s${game.heroes.length > 1 ? ` · ${ready}/${game.heroes.length} ready` : ""}`);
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
	const show = !!link && running;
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

// ---------- Defender in a room: drawn from the room's snapshots ----------

let inAcc = 0;
let disp: { x: number; y: number } | null = null; // where we draw our own hero
let lastMove = { x: 0, y: 0 };
const MOVE_KEYS = ["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright"];

function roomFrame(now: number, dt: number, mouseWorld: { x: number; y: number } | null) {
	const l = link!;
	if (mode !== "defender") {
		// lobby or a word game: the desert rolls by behind it
		game.trainX += dt * 2;
		renderer.draw(game, 1, dt, { localId: null, aim: null, party: true, now });
		return;
	}
	if (!l.update(dt)) return;
	game = l.game;
	const snap = l.latest!;
	running = snap.running;
	if (running && !me() && (input.mouse.down || MOVE_KEYS.some((k) => input.keys.has(k)))) joinIn();
	const h = me();
	const speed = h ? game.heroStats(h).speed : HERO.speed;
	// our keys and mouse go to the room once per match step
	inAcc = Math.min(inAcc + dt, DT * 3);
	while (inAcc >= DT) {
		inAcc -= DT;
		if (!h || !running) continue;
		const inp: PlayerInput = input.sample(h.alive ? h : null, mouseWorld, () => autoTarget(h));
		l.sendInput(inp);
		let mx = Math.max(-1, Math.min(1, inp.mx)), my = Math.max(-1, Math.min(1, inp.my));
		const len = Math.hypot(mx, my);
		if (len > 1) { mx /= len; my /= len; }
		lastMove = { x: mx, y: my };
		if (disp) { disp.x += mx * speed * DT; disp.y = Math.max(-60, Math.min(60, disp.y + my * speed * DT)); }
	}
	// our own hero moves at once; the room's answer only nudges it
	const p = h?.alive && running ? l.predict(speed) : null;
	if (h && p) {
		if (!disp || Math.hypot(p.x - disp.x, p.y - disp.y) > 6) disp = { ...p };
		else { const k = Math.min(1, dt * 8); disp.x += (p.x - disp.x) * k; disp.y += (p.y - disp.y) * k; }
		h.x = h.px = disp.x + lastMove.x * speed * inAcc;
		h.y = h.py = disp.y + lastMove.y * speed * inAcc;
		if (mouseWorld) h.aim = Math.atan2(mouseWorld.y - h.y, mouseWorld.x - h.x);
	} else disp = null;
	renderer.draw(game, 1, dt, { localId, aim: h?.alive && mouseWorld ? mouseWorld : null, party: !h, now });
	updateHud();
}

// ---------- the loop ----------

let last = performance.now();
let slowFor = 0;
function frame(now: number) {
	const dt = Math.min(0.1, (now - last) / 1000);
	last = now;
	// a bug in the screen or HUD code must never stop the game itself
	try {
		const mouseWorld = input.mouse.seen && !input.touch ? renderer.screenToWorld(input.mouse.x, input.mouse.y) : null;
		if (link) roomFrame(now, dt, mouseWorld);
		else soloFrame(now, dt, mouseWorld);
	} catch (err) {
		logOnce(err);
	}
	requestAnimationFrame(frame);
}

function soloFrame(now: number, dt: number, mouseWorld: { x: number; y: number } | null) {
	if (running && !paused && now >= frozenUntil) {
		acc += dt;
		let steps = 0;
		while (acc >= DT && steps < 5) {
			const inputs = new Map<string, PlayerInput>();
			const h = me();
			if (h) inputs.set(h.id, input.sample(h.alive ? h : null, mouseWorld, () => autoTarget(h)));
			game.step(inputs);
			try { onEvents(game.events); } catch (err) { logOnce(err); }
			acc -= DT;
			steps++;
		}
		if (steps === 5) acc = 0;
		// drop to low graphics if the device struggles
		slowFor = dt > 1 / 40 ? slowFor + dt : Math.max(0, slowFor - dt);
		if (slowFor > 3 && renderer.high) { renderer.setQuality(false); toast("Switched to low graphics (G to change)"); slowFor = 0; }
	}
	const h = me();
	renderer.draw(game, running && !paused ? acc / DT : 1, paused ? 0 : dt, { localId, aim: h?.alive && mouseWorld ? mouseWorld : null, party: false, now });
	updateHud();
}

let reported = 0;
function logOnce(err: unknown) {
	if (reported++ < 3) console.error(err);
}
requestAnimationFrame(frame);

// handy for testing in the browser console: defender.game()
(window as unknown as { defender: object }).defender = { game: () => game, link: () => link, mode: () => mode, card: () => cardShown };

// a join link: /?join=ABCD
{
	const code = new URLSearchParams(location.search).get("join");
	if (code !== null) openJoin(/^[A-Za-z]{4}$/.test(code) ? code : "");
}
