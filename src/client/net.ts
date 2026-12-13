// Online play. The host screen runs the match; every couple of steps it packs the state
// into a snapshot and the room sends it to PC players, who draw it a moment behind,
// blending between the two snapshots around that moment. Their own hero is predicted
// from their keys so it moves at once.
import { Game, type Command, type Crate, type Enemy, type GameEvent, type Grenade, type Hero, type PlayerInput, type Strike, type Tower } from "../sim/game";
import type { Car, Pad } from "../sim/train";
import { DT, ENEMY, type DamageKind, type EnemyKind, type Route } from "../sim/tuning";
import { roomUrl, type HostMsg, type PadMsg } from "./context";

const KINDS = Object.keys(ENEMY) as EnemyKind[];
const EN = 10, CO = 5, BU = 5, SP = 3; // numbers per enemy, coin, bullet, spit
export const SNAP_MS = 66; // about 15 snapshots a second
const DELAY = 0.11; // seconds the PC player's view runs behind the newest snapshot

export type NetHero = Hero & { ack: number };

export interface Snap {
	t: "snap";
	m: string; // match id: changes when the host starts a new match
	time: number;
	running: boolean;
	lobby: boolean;
	paused: boolean;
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

// ---------- the host side ----------

export function encodeSnap(g: Game, o: { m: string; running: boolean; lobby: boolean; paused: boolean; acks: Map<string, number> }, ev: GameEvent[]): string {
	const en: number[] = [];
	for (const e of g.enemies) en.push(e.id, KINDS.indexOf(e.kind), e.x, e.y, e.face, e.hp, e.maxHp, e.r, e.flash, e.slowUntil);
	const co: number[] = [];
	for (const c of g.coins) co.push(c.id, c.x, c.y, c.v, c.born);
	const bu: number[] = [];
	for (const b of g.bullets) bu.push(b.id, b.x, b.y, b.vx, b.vy);
	const sp: number[] = [];
	for (const s of g.spits) sp.push(s.id, s.x, s.y);
	const snap: Snap = {
		t: "snap", m: o.m, time: g.t, running: o.running, lobby: o.lobby, paused: o.paused,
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

// ---------- the PC player's side ----------

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

// the state between snapshots a and b (f = 0 at a, 1 at b), written into a Game so the
// renderer and HUD can read it as if the match ran here
function mirror(g: Game, a: Snap, b: Snap, f: number) {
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

type GuestMsg = Exclude<HostMsg, { t: "s" }> | { t: "nohost" };

export class GuestLink {
	game = new Game(1);
	online = false;
	ever = false; // got at least one snapshot
	onEvents: (ev: GameEvent[]) => void = () => {};
	onNewMatch: () => void = () => {};
	onMsg: (m: GuestMsg) => void = () => {};
	onState: () => void = () => {};
	private snaps: Snap[] = [];
	private match = "";
	private rt = 0; // the moment being drawn, in match seconds
	private seq = 0;
	private pending: { s: number; mx: number; my: number }[] = [];
	private ws: WebSocket | null = null;
	private closed = false;

	constructor(readonly code: string, readonly id: string, readonly name: string) {
		this.connect();
	}

	get latest(): Snap | null {
		return this.snaps[this.snaps.length - 1] ?? null;
	}

	private connect() {
		const ws = new WebSocket(roomUrl(this.code, "pad", this.id, this.name, true));
		this.ws = ws;
		ws.onopen = () => { this.online = true; this.onState(); };
		ws.onclose = () => {
			this.online = false;
			this.onState();
			if (!this.closed) setTimeout(() => this.connect(), 1200);
		};
		ws.onmessage = (e) => this.receive(String(e.data));
	}

	close() {
		this.closed = true;
		this.ws?.close();
	}

	private receive(raw: string) {
		let m: Snap | GuestMsg;
		try { m = JSON.parse(raw); } catch { return; }
		if (m.t !== "snap") { this.onMsg(m); return; }
		if (m.m !== this.match) {
			this.match = m.m;
			this.snaps = [];
			this.game = new Game(1);
			this.rt = m.time - DELAY;
			this.pending = [];
			this.ever = true;
			this.snaps.push(m);
			this.onNewMatch();
			return;
		}
		const last = this.latest;
		if (last && m.time <= last.time) {
			// the host's clock stood still (lobby, pause, a hit-stop): keep its events, take the new state
			m.ev = last.ev.concat(m.ev);
			this.snaps[this.snaps.length - 1] = m;
		} else this.snaps.push(m);
		if (this.snaps.length > 40) this.snaps.shift();
	}

	// move the view on and rebuild the game state for this frame
	update(dt: number): boolean {
		const newest = this.latest;
		if (!newest) return false;
		const target = newest.time - DELAY;
		this.rt += dt;
		if (Math.abs(this.rt - target) > 0.6) this.rt = target;
		else this.rt += (target - this.rt) * Math.min(1, dt * 2);
		this.rt = Math.min(this.rt, newest.time);
		const s = this.snaps;
		let i = 0;
		while (i + 1 < s.length && s[i + 1].time <= this.rt) i++;
		const a = s[i], b = s[i + 1] ?? a;
		const f = b === a ? 1 : Math.max(0, Math.min(1, (this.rt - a.time) / (b.time - a.time)));
		mirror(this.game, a, b, f);
		// play each snapshot's events as the view reaches it
		for (const x of s) {
			if (x.time > this.rt) break;
			if (x.ev.length) { const ev = x.ev; x.ev = []; this.onEvents(ev); }
		}
		if (i > 0) s.splice(0, i);
		return true;
	}

	send(m: PadMsg) {
		if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m));
	}

	// one step of keyboard and mouse
	sendInput(inp: PlayerInput) {
		const s = ++this.seq;
		this.pending.push({ s, mx: inp.mx, my: inp.my });
		if (this.pending.length > 90) this.pending.shift();
		const c: Command[] | undefined = inp.cmds.length ? inp.cmds : undefined;
		this.send({ t: "p", s, mx: inp.mx, my: inp.my, ax: inp.ax, ay: inp.ay, f: inp.fire ? 1 : 0, a: inp.ability ? 1 : 0, u: inp.ult ? 1 : 0, d: inp.dash ? 1 : 0, c });
	}

	// where our own hero is now: its newest position from the host, plus the steps the
	// host hasn't had yet
	predict(speed: number): { x: number; y: number } | null {
		const h = this.latest?.heroes.find((x) => x.id === this.id);
		if (!h || !h.alive) return null;
		this.pending = this.pending.filter((p) => p.s > h.ack);
		let x = h.x, y = h.y;
		for (const p of this.pending) {
			let mx = Math.max(-1, Math.min(1, p.mx)), my = Math.max(-1, Math.min(1, p.my));
			const l = Math.hypot(mx, my);
			if (l > 1) { mx /= l; my /= l; }
			x += mx * speed * DT;
			y = Math.max(-60, Math.min(60, y + my * speed * DT));
		}
		return { x, y };
	}
}
