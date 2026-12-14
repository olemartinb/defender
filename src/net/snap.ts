// Snapshots of a match. The room runs the match and every couple of steps packs it into
// a snapshot for each screen; a screen draws the moment between two snapshots.
// No page or network code here: the room (a Cloudflare Durable Object) and the browser
// both use it.
import type { Crate, Enemy, Game, GameEvent, Grenade, Hero, Strike, Tower } from "../sim/game";
import type { Car, Pad } from "../sim/train";
import { ENEMY, type DamageKind, type EnemyKind, type Route } from "../sim/tuning";

const KINDS = Object.keys(ENEMY) as EnemyKind[];
const EN = 10, CO = 5, BU = 5, SP = 3; // numbers per enemy, coin, bullet, spit
export const SNAP_MS = 66; // about 15 snapshots a second

export type NetHero = Hero & { ack: number };

export interface Snap {
	t: "snap";
	m: string; // match id: changes when the room starts a new match or goes back to the lobby
	time: number;
	running: boolean;
	lobby: boolean;
	pcs: string[]; // players on their own screen (the rest are phones)
	phase: Game["phase"];
	wave: number;
	timer: number;
	waveT: number;
	trainX: number;
	throttle: number;
	route: Route;
	routeOptions: Route[];
	resist: Record<DamageKind, number>;
	q: number; // enemies still to spawn this wave
	cars: Car[];
	pads: Pad[];
	towers: (Tower | null)[];
	heroes: NetHero[];
	crates: Crate[];
	grenades: Grenade[];
	strikes: Strike[];
	en: number[];
	co: number[];
	bu: number[];
	sp: number[];
	ev: GameEvent[];
}

const round = (_k: string, v: unknown) => (typeof v === "number" && !Number.isInteger(v) ? Math.round(v * 100) / 100 : v);

// ---------- the room's side ----------

export function encodeSnap(g: Game, o: { m: string; running: boolean; lobby: boolean; pcs: string[]; acks: Map<string, number> }, ev: GameEvent[]): string {
	const en: number[] = [];
	for (const e of g.enemies) en.push(e.id, KINDS.indexOf(e.kind), e.x, e.y, e.face, e.hp, e.maxHp, e.r, e.flash, e.slowUntil);
	const co: number[] = [];
	for (const c of g.coins) co.push(c.id, c.x, c.y, c.v, c.born);
	const bu: number[] = [];
	for (const b of g.bullets) bu.push(b.id, b.x, b.y, b.vx, b.vy);
	const sp: number[] = [];
	for (const s of g.spits) sp.push(s.id, s.x, s.y);
	const snap: Snap = {
		t: "snap", m: o.m, time: g.t, running: o.running, lobby: o.lobby, pcs: o.pcs,
		phase: g.phase, wave: g.wave, timer: g.timer, waveT: g.waveT, trainX: g.trainX, throttle: g.throttle,
		route: g.route, routeOptions: g.routeOptions, resist: g.resist, q: g.remaining - g.enemies.length,
		cars: g.cars, pads: g.pads, towers: g.towers,
		heroes: g.heroes.map((h) => ({ ...h, ack: o.acks.get(h.id) ?? 0 })),
		crates: g.crates, grenades: g.grenades, strikes: g.strikes,
		en, co, bu, sp, ev,
	};
	return JSON.stringify(snap, round);
}

// the events a PC player needs: everything but the very chatty ones it can do without
export function netEvents(evs: GameEvent[], into: GameEvent[]) {
	for (const e of evs) if (into.length < 600 && e.t !== "carHit") into.push(e);
}

// ---------- the player's side ----------

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

// the state between snapshots a and b (f = 0 at a, 1 at b), written into a Game so the
// renderer and HUD can read it as if the match ran here
export function mirror(g: Game, a: Snap, b: Snap, f: number) {
	const span = Math.max(1e-3, b.time - a.time);
	g.t = lerp(a.time, b.time, f);
	g.trainX = lerp(a.trainX, b.trainX, f);
	g.phase = b.phase;
	g.wave = b.wave;
	g.timer = b.timer;
	g.waveT = b.waveT;
	g.throttle = b.throttle;
	g.route = b.route;
	g.routeOptions = b.routeOptions;
	g.resist = b.resist;
	g.cars = b.cars;
	g.pads = b.pads;
	g.towers = b.towers;
	g.crates = b.crates;
	g.grenades = b.grenades;
	g.strikes = b.strikes;
	g.events = [];
	(g as unknown as { queue: unknown[] }).queue = new Array(b.q);

	const ah = new Map(a.heroes.map((h) => [h.id, h]));
	g.heroes = b.heroes.map((h) => {
		const p = ah.get(h.id);
		const near = p && p.alive && h.alive && Math.hypot(p.x - h.x, p.y - h.y) < 8;
		const x = near ? lerp(p.x, h.x, f) : h.x, y = near ? lerp(p.y, h.y, f) : h.y;
		return { ...h, x, y, px: x, py: y };
	});

	const ae = index(a, "en", EN);
	const enemies: Enemy[] = [];
	for (let i = 0; i < b.en.length; i += EN) {
		const id = b.en[i], j = ae.get(id);
		const bx = b.en[i + 2], by = b.en[i + 3];
		const x = j === undefined ? bx : lerp(a.en[j + 2], bx, f), y = j === undefined ? by : lerp(a.en[j + 3], by, f);
		enemies.push({
			id, kind: KINDS[b.en[i + 1]], x, y, px: x, py: y, face: b.en[i + 4], hp: b.en[i + 5], maxHp: b.en[i + 6], r: b.en[i + 7],
			flash: b.en[i + 8], slowUntil: b.en[i + 9], slowMult: 1, cd: 0, steamAt: 0, chase: false, alive: true,
		});
	}
	g.enemies = enemies;

	const ac = index(a, "co", CO);
	g.coins = [];
	for (let i = 0; i < b.co.length; i += CO) {
		const id = b.co[i], j = ac.get(id);
		const x = j === undefined ? b.co[i + 1] : lerp(a.co[j + 1], b.co[i + 1], f), y = j === undefined ? b.co[i + 2] : lerp(a.co[j + 2], b.co[i + 2], f);
		g.coins.push({ id, x, y, px: x, py: y, v: b.co[i + 3], born: b.co[i + 4] });
	}

	// bullets fly straight: run them back from where b has them
	g.bullets = [];
	const back = (1 - f) * span;
	for (let i = 0; i < b.bu.length; i += BU) {
		const x = b.bu[i + 1] - b.bu[i + 3] * back, y = b.bu[i + 2] - b.bu[i + 4] * back;
		g.bullets.push({ id: b.bu[i], x, y, px: x, py: y, vx: b.bu[i + 3], vy: b.bu[i + 4], life: 1, dmg: 0, owner: "" });
	}
	const as = index(a, "sp", SP);
	g.spits = [];
	for (let i = 0; i < b.sp.length; i += SP) {
		const id = b.sp[i], j = as.get(id);
		const x = j === undefined ? b.sp[i + 1] : lerp(a.sp[j + 1], b.sp[i + 1], f), y = j === undefined ? b.sp[i + 2] : lerp(a.sp[j + 2], b.sp[i + 2], f);
		g.spits.push({ id, x, y, px: x, py: y, vx: 0, vy: 0, life: 1, dmg: 0, owner: "" });
	}
}

// id -> position in a snapshot's flat array, worked out once per snapshot
const indexes = new WeakMap<Snap, Partial<Record<"en" | "co" | "sp", Map<number, number>>>>();
function index(s: Snap, key: "en" | "co" | "sp", n: number) {
	let all = indexes.get(s);
	if (!all) indexes.set(s, (all = {}));
	let m = all[key];
	if (!m) {
		m = new Map();
		const arr = s[key];
		for (let i = 0; i < arr.length; i += n) m.set(arr[i], i);
		all[key] = m;
	}
	return m;
}
