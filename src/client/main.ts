// Solo prototype: runs the match in the page at a fixed 30 steps a second and draws
// between steps. Multiplayer will feed the same Game from a server instead.
import { Game, type Command, type GameEvent } from "../sim/game";
import { PADS } from "../sim/map";
import { DT, HERO, REPAIR_COST, TOWER, WAVES, type TowerKind } from "../sim/tuning";
import { Sfx } from "./audio";
import { Input } from "./input";
import { Renderer } from "./render";

const $ = (id: string) => document.getElementById(id)!;
const ME = "me";
const KINDS: TowerKind[] = ["blaster", "flamer", "frost"];
const LABEL: Record<TowerKind, string> = { blaster: "Blaster", flamer: "Flamer", frost: "Frost" };
const BLURB: Record<TowerKind, string> = { blaster: "long range", flamer: "burns crowds", frost: "slows" };

const renderer = new Renderer($("view"));
const input = new Input($("view"), $("stickL"), $("stickR"));
const sfx = new Sfx();
let game = new Game(1);
let running = false;
let paused = false;
let acc = 0;
let startedAt = 0;
let lastHp = HERO.hp;
const hudCache = new Map<string, string>();

function newGame() {
	game = new Game((Math.random() * 2 ** 31) | 0);
	game.addPlayer(ME, "You");
	acc = 0;
	startedAt = performance.now();
	hudCache.clear();
	lastHp = HERO.hp;
}
newGame();
renderer.resize();
addEventListener("resize", () => renderer.resize());

const me = () => game.heroes.find((h) => h.id === ME)!;

function nearPad(): number {
	const h = me();
	let best = HERO.padReach, idx = -1;
	PADS.forEach((p, i) => {
		const d = Math.hypot(p.x - h.x, p.y - h.y);
		if (d < best) { best = d; idx = i; }
	});
	return h.alive ? idx : -1;
}

function nearDamaged() {
	const h = me();
	const s = h.alive ? game.nearestStruct(h.x, h.y) : null;
	return s && s.hp < s.maxHp ? s : null;
}

function autoTarget() {
	const h = me();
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
	if (k === "p" || k === "escape") { if (running) setPaused(!paused); return; }
	if (k === "m") { toggleMute(); return; }
	if (!running || paused) return;
	const pad = nearPad();
	const tw = pad >= 0 ? game.towers[pad] : null;
	if (k === "1" || k === "2" || k === "3") { if (pad >= 0 && !tw) command({ t: "build", pad, kind: KINDS[+k - 1] }); }
	else if (k === "u") { if (tw) command({ t: "upgrade", pad }); }
	else if (k === "x") { if (tw) command({ t: "sell", pad }); }
	else if (k === "r") command({ t: "repair" });
	else if (k === "enter") command({ t: "ready" });
	else if (k === "g") { renderer.setQuality(!renderer.high); toast(renderer.high ? "High graphics" : "Low graphics"); }
};

$("build").addEventListener("pointerdown", (e) => {
	const b = (e.target as HTMLElement).closest("button");
	if (!b || b.disabled) return;
	e.preventDefault();
	e.stopPropagation();
	command(JSON.parse(b.dataset.cmd!) as Command);
});
const tap = (id: string, fn: () => void) => $(id).addEventListener("pointerdown", (e) => { e.preventDefault(); e.stopPropagation(); fn(); });
tap("skillQ", () => input.pressAbility());
tap("skillE", () => input.pressUlt());
tap("muteBtn", () => toggleMute());
tap("pauseBtn", () => { if (running) setPaused(!paused); });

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
addEventListener("visibilitychange", () => { if (document.hidden && running && !paused) setPaused(true); });

function play() {
	sfx.start();
	newGame();
	running = true;
	setPaused(false);
	$("start").hidden = true;
	$("end").hidden = true;
	banner("Build your defences", `Wave 1 in ${Math.ceil(game.timer)} s · stand on a glowing pad`, 3200);
}
$("playBtn").addEventListener("click", play);
$("againBtn").addEventListener("click", play);
if (input.touch) $("keysHelp").textContent = "Left thumb moves · right thumb aims and fires (or let it auto-aim) · buttons for grenade, strike and building";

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
	toastTimer = window.setTimeout(() => (el.style.opacity = "0"), 1600);
}

function onEvents(events: GameEvent[]) {
	renderer.onEvents(events, game);
	for (const ev of events) {
		switch (ev.t) {
			case "shot": sfx.shot(); break;
			case "tracer": sfx.tower(); break;
			case "death": sfx.death(); break;
			case "boom": sfx.boom(ev.big); break;
			case "coin": if (ev.hero === ME) sfx.coin(); break;
			case "build": case "sell": case "repair": sfx.build(); break;
			case "pulse": sfx.pulse(); break;
			case "strike": sfx.strike(); break;
			case "denied": if (ev.id === ME) { sfx.denied(); toast(ev.why); } break;
			case "wave":
				sfx.wave(ev.boss);
				banner(`Wave ${ev.n}`, ev.boss ? "The Broodmother is coming. Towers barely scratch her" : ev.n === 1 ? "Here they come" : `${WAVES - ev.n + 1} to go`, 2200);
				break;
			case "cleared":
				sfx.cleared();
				banner("Wave cleared", `+${ev.bonus} coins · build and repair`, 2000);
				break;
			case "structDown": {
				sfx.breach();
				toast(game.structs[ev.id].kind === "gate" ? "A gate has fallen! Repair it with R" : "The wall is breached!");
				break;
			}
			case "towerDown": toast("A tower was destroyed"); break;
			case "heroDown": if (ev.id === ME) banner("You're down", `Back in ${HERO.respawn} s`, 2000); break;
			case "won": case "lost": endMatch(ev.t === "won"); break;
		}
	}
	const h = me();
	if (h.hp < lastHp - 0.5) sfx.hurt();
	lastHp = h.hp;
}

function endMatch(won: boolean) {
	running = false;
	const h = me();
	$("endTitle").textContent = won ? "Outpost held!" : "The Core fell";
	$("endSub").textContent = won ? `You survived all ${WAVES} waves.` : `You held out until wave ${game.wave} of ${WAVES}.`;
	const mins = Math.floor((performance.now() - startedAt) / 60000);
	const stats: [number | string, string][] = [
		[h.stats.kills, "kills"], [h.stats.coins, "coins collected"], [h.stats.built, "towers built"], [`${mins} min`, "played"],
	];
	const box = $("endStats");
	box.innerHTML = "";
	for (const [v, l] of stats) {
		const d = document.createElement("div");
		const b = document.createElement("b"), s = document.createElement("span");
		b.textContent = String(v);
		s.textContent = l;
		d.append(b, s);
		box.append(d);
	}
	setTimeout(() => ($("end").hidden = false), 1200);
}

// ---------- HUD ----------

function set(id: string, prop: "text" | "width" | "height" | "class" | "display", value: string) {
	const key = id + prop;
	if (hudCache.get(key) === value) return;
	hudCache.set(key, value);
	const el = $(id);
	if (prop === "text") el.textContent = value;
	else if (prop === "width") (el as HTMLElement).style.width = value;
	else if (prop === "height") (el as HTMLElement).style.height = value;
	else if (prop === "display") (el as HTMLElement).style.display = value;
	else el.className = value;
}
const pct = (v: number) => `${Math.max(0, Math.min(100, v * 100)).toFixed(1)}%`;

function updateHud() {
	const h = me();
	set("coins", "text", String(h.coins));
	if (game.phase === "build") {
		set("waveText", "text", game.wave === 0 ? "Get ready" : `Wave ${game.wave} cleared`);
		set("waveSub", "text", `Wave ${game.wave + 1} in ${Math.ceil(game.timer)} s`);
	} else {
		set("waveText", "text", `Wave ${game.wave} of ${WAVES}`);
		set("waveSub", "text", `${game.remaining} left`);
	}
	set("coreBarFill", "width", pct(game.core.hp / game.core.maxHp));
	set("meFill", "width", pct(h.hp / HERO.hp));
	set("meText", "text", h.alive ? `Trooper · ${Math.ceil(h.hp)} health` : `Back in ${Math.max(0, Math.ceil(h.respawnAt - game.t))} s`);
	set("skillQFill", "height", pct(h.grenadeCd / HERO.grenadeCd));
	set("skillQ", "class", h.grenadeCd <= 0 ? "skill ready" : "skill");
	set("skillEFill", "height", pct(1 - h.ult));
	set("skillE", "class", h.ult >= 1 ? "skill ready" : "skill");

	let bhp = 0, bmax = 0;
	for (const e of game.enemies) if (e.kind === "brood") { bhp += e.hp; bmax += e.maxHp; }
	set("boss", "display", bmax > 0 ? "block" : "none");
	if (bmax > 0) set("bossFill", "width", pct(bhp / bmax));

	updateBuildPanel();
}

function updateBuildPanel() {
	const h = me();
	const pad = nearPad();
	const tw = pad >= 0 ? game.towers[pad] : null;
	const dmg = pad < 0 ? nearDamaged() : null;
	const btns: { cls: string; label: string; sub: string; cost?: number; cmd: Command; key: string }[] = [];
	if (running && pad >= 0 && !tw) {
		KINDS.forEach((k, i) => btns.push({ cls: `t-${k}`, label: LABEL[k], sub: BLURB[k], cost: TOWER[k].cost[0], cmd: { t: "build", pad, kind: k }, key: String(i + 1) }));
	} else if (running && tw) {
		if (tw.lvl < 2) btns.push({ cls: `t-${tw.kind}`, label: `Upgrade ${LABEL[tw.kind]}`, sub: `level ${tw.lvl + 2}`, cost: TOWER[tw.kind].cost[tw.lvl + 1], cmd: { t: "upgrade", pad }, key: "U" });
		btns.push({ cls: "", label: "Sell", sub: `+${Math.floor(tw.spent / 2)}`, cmd: { t: "sell", pad }, key: "X" });
	} else if (running && dmg) {
		btns.push({ cls: "", label: dmg.alive ? `Repair ${dmg.kind}` : `Rebuild ${dmg.kind}`, sub: `${Math.round((dmg.hp / dmg.maxHp) * 100)}%`, cost: REPAIR_COST, cmd: { t: "repair" }, key: "R" });
	}
	if (running && game.phase === "build" && !h.ready) btns.push({ cls: "", label: "Start wave", sub: "now", cmd: { t: "ready" }, key: "Enter" });

	const sig = btns.map((b) => `${b.label}${b.sub}${b.cost}${b.cost !== undefined && h.coins >= b.cost}`).join("|");
	if (hudCache.get("build") === sig) return;
	hudCache.set("build", sig);
	const el = $("build");
	el.style.display = btns.length ? "flex" : "none";
	el.innerHTML = "";
	for (const b of btns) {
		const btn = document.createElement("button");
		btn.className = b.cls;
		btn.dataset.cmd = JSON.stringify(b.cmd);
		btn.disabled = b.cost !== undefined && h.coins < b.cost;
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
$("coreBar").firstElementChild!.id = "coreBarFill";
$("me").querySelector(".bar i")!.id = "meFill";
$("skillQ").querySelector("i")!.id = "skillQFill";
$("skillE").querySelector("i")!.id = "skillEFill";
$("boss").querySelector(".bar i")!.id = "bossFill";

// ---------- the loop ----------

let last = performance.now();
let slowFor = 0;
function frame(now: number) {
	const dt = Math.min(0.1, (now - last) / 1000);
	last = now;
	const h = me();
	const mouseWorld = input.mouse.seen && !input.touch ? renderer.screenToWorld(input.mouse.x, input.mouse.y) : null;
	if (running && !paused) {
		acc += dt;
		let steps = 0;
		while (acc >= DT && steps < 5) {
			const inp = input.sample(h.alive ? h : null, mouseWorld, autoTarget);
			game.step(new Map([[ME, inp]]));
			onEvents(game.events);
			acc -= DT;
			steps++;
		}
		if (steps === 5) acc = 0;
		// drop to low graphics if the device struggles
		slowFor = dt > 1 / 40 ? slowFor + dt : Math.max(0, slowFor - dt);
		if (slowFor > 3 && renderer.high) { renderer.setQuality(false); toast("Switched to low graphics (G to change)"); slowFor = 0; }
	}
	renderer.draw(game, running && !paused ? acc / DT : 1, running && !paused ? dt : 0, ME, mouseWorld, now);
	updateHud();
	requestAnimationFrame(frame);
}
requestAnimationFrame(frame);


// handy for testing in the browser console: defender.game()
(window as unknown as { defender: object }).defender = { game: () => game };
