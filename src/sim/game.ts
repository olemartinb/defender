// The whole match as plain data plus one step() function. It never touches the page,
// the network or the clock, so the same code runs on the host screen for every player
// and replays exactly from a seed and the players' inputs.
//
// The base is an armoured train rolling along y = 0 towards +x. Towers sit on its wagons;
// heroes ride on it or jump off to fight and grab coins, then have to catch up.
import { Rng } from "./rng";
import { HALF_W, buildCars, buildPads, carDist, carPoint, trainSpan, type Car, type Pad } from "./train";
import {
	ADAPT, BALLISTA, BLASTER, BOOMER, BOSS_WAVES, BREAK, BROOD, COIN_GRAB, COIN_LIFE, COIN_PULL, COIN_PULL_SPEED, COMBO,
	DAMAGE_KINDS, DT, ENEMY, FIRST_BREAK, FLAMER, FROST, HERO, MAX_ENEMIES, REPAIR_COST, REPAIR_FRACTION, ROUTES,
	GUN, GUN_FAN, SELL_REFUND, SPITTER, START_COINS, TOWER, TRAIN, WAVES, WAVE_BONUS, waveSpec,
	type DamageKind, type EnemyKind, type Route, type TowerKind,
} from "./tuning";

export type Command =
	| { t: "build"; pad: number; kind: TowerKind }
	| { t: "upgrade"; pad: number }
	| { t: "sell"; pad: number }
	| { t: "repair" }
	| { t: "gun" }
	| { t: "ready" }
	| { t: "route"; pick: number };

export interface PlayerInput {
	mx: number; // movement, -1..1
	my: number;
	ax: number; // aim point in the world
	ay: number;
	fire: boolean;
	ability: boolean; // pressed since the last step
	ult: boolean;
	cmds: Command[];
}

export const idleInput = (): PlayerInput => ({ mx: 0, my: 0, ax: 0, ay: 1, fire: false, ability: false, ult: false, cmds: [] });

export interface HeroStats {
	kills: number;
	coins: number;
	damage: number;
	built: number;
	bestStreak: number;
}

export interface Hero {
	id: string;
	slot: number;
	name: string;
	x: number;
	y: number;
	px: number;
	py: number;
	aim: number;
	hp: number;
	alive: boolean;
	respawnAt: number;
	lastHurt: number;
	fireCd: number;
	grenadeCd: number;
	ult: number; // 0..1
	coins: number;
	ready: boolean;
	vote: number; // junction vote, -1 for none
	streak: number;
	lastKill: number;
	onBoard: boolean;
	gun: number; // level in GUN
	stats: HeroStats;
}

export interface Enemy {
	id: number;
	kind: EnemyKind;
	x: number;
	y: number;
	px: number;
	py: number;
	face: number;
	hp: number;
	maxHp: number;
	r: number;
	slowUntil: number;
	slowMult: number;
	cd: number;
	flash: number; // time of the last hit
	steamAt: number;
	chase: boolean;
	alive: boolean;
}

export interface Coin {
	id: number;
	x: number;
	y: number;
	px: number;
	py: number;
	v: number;
	born: number;
}

export interface Tower {
	pad: number;
	kind: TowerKind;
	lvl: number; // 0..2
	cd: number;
	aim: number;
	firing: boolean;
	manned: boolean;
	spent: number;
	owner: string;
}

export interface Shot {
	id: number;
	x: number;
	y: number;
	px: number;
	py: number;
	vx: number;
	vy: number;
	life: number;
	dmg: number;
	owner: string;
	pierce?: number; // enemies it can still pass through
	hits?: number[]; // enemies it already hit
}

export interface Grenade {
	id: number;
	sx: number;
	sy: number;
	tx: number;
	ty: number;
	t0: number;
	t1: number;
	owner: string;
}

export interface Strike {
	id: number;
	x: number;
	y: number;
	at: number;
	owner: string;
}

export type GameEvent =
	| { t: "shot"; x: number; y: number; a: number }
	| { t: "tracer"; x1: number; y1: number; x2: number; y2: number }
	| { t: "bolt"; x1: number; y1: number; x2: number; y2: number }
	| { t: "gun"; id: string; level: number; name: string }
	| { t: "pulse"; x: number; y: number; r: number }
	| { t: "hit"; x: number; y: number }
	| { t: "death"; x: number; y: number; kind: EnemyKind }
	| { t: "boom"; x: number; y: number; r: number; big: boolean }
	| { t: "steam"; x: number; y: number; r: number }
	| { t: "twin"; x: number; y: number; r: number }
	| { t: "coin"; x: number; y: number; hero: string; v: number }
	| { t: "build"; pad: number }
	| { t: "sell"; pad: number }
	| { t: "towerDown"; pad: number }
	| { t: "carDown"; id: number }
	| { t: "carHit"; id: number }
	| { t: "repair"; id: number }
	| { t: "wave"; n: number; boss: boolean }
	| { t: "cleared"; n: number; bonus: number }
	| { t: "adapt"; kind: DamageKind; level: number }
	| { t: "route"; name: string; blurb: string }
	| { t: "streak"; id: string; name: string; coins: number }
	| { t: "won" }
	| { t: "lost" }
	| { t: "heroDown"; id: string }
	| { t: "strike"; x: number; y: number }
	| { t: "spit"; x: number; y: number }
	| { t: "denied"; id: string; why: string };

export type Phase = "build" | "wave" | "won" | "lost";

interface Spawn {
	at: number;
	kind: EnemyKind;
	a: number; // direction from the train's middle
	d: number; // distance
}

const HC = 2; // spatial hash cell size in metres
const HN = 64; // hash grid cells per side; positions wrap, so the grid follows the train anywhere

export class Game {
	t = 0;
	tick = 0;
	phase: Phase = "build";
	wave = 0;
	timer = FIRST_BREAK;
	waveT = 0;
	trainX = 0;
	cars: Car[] = buildCars();
	pads: Pad[] = buildPads(this.cars);
	towers: (Tower | null)[] = this.pads.map(() => null);
	heroes: Hero[] = [];
	enemies: Enemy[] = [];
	coins: Coin[] = [];
	bullets: Shot[] = [];
	spits: Shot[] = [];
	grenades: Grenade[] = [];
	strikes: Strike[] = [];
	events: GameEvent[] = [];
	route: Route = ROUTES[0];
	routeOptions: Route[] = [];
	resist: Record<DamageKind, number> = { kinetic: 0, fire: 0, frost: 0, blast: 0, pierce: 0 };

	private rng: Rng;
	private nextId = 1;
	private queue: Spawn[] = [];
	private waveHpMult = 1;
	private stragglerT = 0;
	private waveDamage: Record<DamageKind, number> = { kinetic: 0, fire: 0, frost: 0, blast: 0, pierce: 0 };
	private recentStrikes: { x: number; y: number; t: number; owner: string }[] = [];
	private hashHead = new Int32Array(HN * HN);
	private hashNext = new Int32Array(1024);

	constructor(seed = 1) {
		this.rng = new Rng(seed);
	}

	get loco() {
		return this.cars[0];
	}

	// enemies still to come this wave, alive or not yet spawned
	get remaining() {
		return this.queue.length + this.enemies.length;
	}

	trainMid() {
		const s = trainSpan(this.cars);
		return this.trainX + (s.front + s.back) / 2;
	}

	padPos(i: number) {
		return { x: this.trainX + this.pads[i].off, y: 0 };
	}

	padUsable(i: number) {
		return this.cars[this.pads[i].car].alive;
	}

	addPlayer(id: string, name: string): Hero {
		const existing = this.heroes.find((h) => h.id === id);
		if (existing) return existing;
		const used = new Set(this.heroes.map((h) => h.slot));
		let slot = 0;
		while (used.has(slot)) slot++;
		const [x, y] = this.respawnPoint(slot);
		const catchUp = this.wave > 0 ? 20 * this.wave : 0;
		const h: Hero = {
			id, slot, name, x, y, px: x, py: y, aim: 0, hp: HERO.hp, alive: true, respawnAt: 0, lastHurt: -99,
			fireCd: 0, grenadeCd: 0, ult: 0, coins: START_COINS + catchUp, ready: false, vote: -1, streak: 0, lastKill: -99, onBoard: true, gun: 0,
			stats: { kills: 0, coins: 0, damage: 0, built: 0, bestStreak: 0 },
		};
		this.heroes.push(h);
		return h;
	}

	removePlayer(id: string) {
		this.heroes = this.heroes.filter((h) => h.id !== id);
	}

	step(inputs: Map<string, PlayerInput>) {
		this.events = [];
		if (this.phase === "won" || this.phase === "lost") return;
		this.t += DT;
		this.tick++;
		for (const h of this.heroes) { h.px = h.x; h.py = h.y; }
		for (const e of this.enemies) { e.px = e.x; e.py = e.y; }
		for (const c of this.coins) { c.px = c.x; c.py = c.y; }
		for (const b of this.bullets) { b.px = b.x; b.py = b.y; }
		for (const s of this.spits) { s.px = s.x; s.py = s.y; }

		// the train rolls on; anyone standing on it rides along
		const move = TRAIN.speed * DT;
		for (const h of this.heroes) if (h.alive && this.onTrain(h.x, h.y)) h.x += move;
		this.trainX += move;

		this.stepPhase();
		for (const h of this.heroes) this.stepHero(h, inputs.get(h.id) ?? idleInput());
		this.rebuildHash();
		this.stepEnemies();
		this.rebuildHash();
		this.stepBullets();
		this.stepSpits();
		this.stepBlasts();
		this.stepTowers();
		this.stepCoins();
		this.enemies = this.enemies.filter((e) => e.alive);

		if (this.loco.hp <= 0 && this.phase === "wave") {
			this.loco.hp = 0;
			this.phase = "lost";
			this.events.push({ t: "lost" });
		}
	}

	// ---------- waves, junctions, adapting ----------

	private stepPhase() {
		if (this.phase === "build") {
			this.timer -= DT;
			const allReady = this.heroes.length > 0 && this.heroes.every((h) => h.ready);
			if (this.timer <= 0 || allReady) this.startWave();
		} else if (this.phase === "wave") {
			this.waveT += DT;
			const q = this.queue;
			const mid = this.trainMid();
			while (q.length && q[q.length - 1].at <= this.waveT && this.enemies.length < MAX_ENEMIES) {
				const s = q.pop()!;
				this.spawn(s.kind, mid + Math.cos(s.a) * s.d, Math.sin(s.a) * s.d);
			}
			// a few stragglers left over long after the last spawn give up, so a wave never hangs
			if (!q.length && this.enemies.length && this.enemies.length <= 3) {
				this.stragglerT += DT;
				if (this.stragglerT > 25) for (const e of this.enemies) e.alive = false;
			} else this.stragglerT = 0;
			if (!q.length && !this.enemies.length) this.endWave();
		}
	}

	private endWave() {
		this.adapt();
		if (this.wave >= WAVES) {
			this.phase = "won";
			this.events.push({ t: "won" });
			return;
		}
		const bonus = WAVE_BONUS(this.wave);
		for (const h of this.heroes) { h.coins += bonus; h.ready = false; h.vote = -1; }
		this.phase = "build";
		this.timer = BREAK;
		// a junction: offer two routes for the next leg
		const pool = ROUTES.slice();
		const a = pool.splice(this.rng.int(pool.length), 1)[0];
		const b = pool.splice(this.rng.int(pool.length), 1)[0];
		this.routeOptions = [a, b];
		this.events.push({ t: "cleared", n: this.wave, bonus });
	}

	// the Swarm hardens against whatever hurt it most, and slowly forgets the rest
	private adapt() {
		const total = DAMAGE_KINDS.reduce((s, k) => s + this.waveDamage[k], 0);
		if (total > 0) {
			let top: DamageKind = "kinetic";
			for (const k of DAMAGE_KINDS) if (this.waveDamage[k] > this.waveDamage[top]) top = k;
			for (const k of DAMAGE_KINDS) if (k !== top) this.resist[k] = Math.max(0, +(this.resist[k] - ADAPT.decay).toFixed(2));
			if (this.waveDamage[top] / total >= ADAPT.minShare && this.resist[top] < ADAPT.max) {
				this.resist[top] = Math.min(ADAPT.max, +(this.resist[top] + ADAPT.step).toFixed(2));
				this.events.push({ t: "adapt", kind: top, level: this.resist[top] });
			}
		}
		for (const k of DAMAGE_KINDS) this.waveDamage[k] = 0;
	}

	private startWave() {
		// take the route most players voted for
		if (this.routeOptions.length) {
			const votes = this.routeOptions.map((_, i) => this.heroes.filter((h) => h.vote === i).length);
			const pick = votes[1] > votes[0] ? 1 : votes[0] > votes[1] ? 0 : this.rng.int(2);
			this.route = this.routeOptions[pick];
			for (const c of this.cars) {
				if (this.route.repair > 0 && c.hp < c.maxHp) {
					c.hp = Math.min(c.maxHp, c.hp + c.maxHp * this.route.repair);
					c.alive = true;
				}
			}
			for (const h of this.heroes) h.coins += this.route.bonus;
			this.events.push({ t: "route", name: this.route.name, blurb: this.route.blurb });
			this.routeOptions = [];
		}
		this.wave++;
		this.phase = "wave";
		this.waveT = 0;
		const spec = waveSpec(this.wave, this.heroes.length, this.route);
		this.waveHpMult = spec.hpMult;
		const rng = this.rng;
		const list: EnemyKind[] = [];
		for (const k of Object.keys(spec.counts) as EnemyKind[]) {
			if (k === "brood") continue;
			for (let i = 0; i < spec.counts[k]; i++) list.push(k);
		}
		// the horde arrives in clumps from all around the train
		const groups = Math.max(3, Math.ceil(list.length / 10));
		const origins = Array.from({ length: groups }, (_, g) => ({ a: rng.range(0, Math.PI * 2), at: (g / groups) * spec.duration * 0.9 + rng.range(0, 1.5) }));
		const q: Spawn[] = [];
		for (const kind of list) {
			const o = origins[rng.int(groups)];
			q.push({ kind, at: o.at + rng.range(0, 2.5), a: o.a + rng.range(-0.12, 0.12), d: rng.range(44, 52) });
		}
		for (let i = 0; i < spec.counts.brood; i++) q.push({ kind: "brood", at: spec.duration * (0.3 + 0.3 * i), a: rng.range(0, Math.PI * 2), d: 50 });
		q.sort((a, b) => b.at - a.at); // soonest last, so pop() takes it
		this.queue = q;
		this.events.push({ t: "wave", n: this.wave, boss: BOSS_WAVES.includes(this.wave) });
	}

	private spawn(kind: EnemyKind, x: number, y: number) {
		const st = ENEMY[kind];
		let hp = st.hp * this.waveHpMult;
		if (kind === "brood") hp *= Math.max(1, this.heroes.length);
		this.enemies.push({
			id: this.nextId++, kind, x, y, px: x, py: y, face: Math.atan2(-y, this.trainMid() - x), hp, maxHp: hp, r: st.r,
			slowUntil: 0, slowMult: 1, cd: kind === "brood" ? BROOD.spawnCd : SPITTER.shotCd * this.rng.next(), flash: -1, steamAt: 0, chase: false, alive: true,
		});
	}

	// ---------- heroes ----------

	onTrain(x: number, y: number) {
		if (Math.abs(y) > HALF_W) return false;
		const s = trainSpan(this.cars);
		return x <= this.trainX + s.front && x >= this.trainX + s.back;
	}

	private respawnPoint(slot: number): [number, number] {
		const car = this.cars[Math.min(this.cars.length - 1, 1 + (slot % 2))];
		return [this.trainX + car.off + (slot < 2 ? 0 : 1.5), slot % 2 ? -1 : 1];
	}

	private stepHero(h: Hero, inp: PlayerInput) {
		if (!h.alive) {
			if (this.t >= h.respawnAt) {
				const [x, y] = this.respawnPoint(h.slot);
				h.x = h.px = x;
				h.y = h.py = y;
				h.hp = HERO.hp;
				h.alive = true;
			}
			return;
		}
		for (const c of inp.cmds) this.command(h, c);

		let mx = clamp(inp.mx, -1, 1), my = clamp(inp.my, -1, 1);
		const len = Math.hypot(mx, my);
		if (len > 1) { mx /= len; my /= len; }
		h.x += mx * HERO.speed * DT;
		h.y = clamp(h.y + my * HERO.speed * DT, -60, 60);
		h.onBoard = this.onTrain(h.x, h.y);

		h.aim = Math.atan2(inp.ay - h.y, inp.ax - h.x);

		if (inp.fire) {
			const gun = GUN[h.gun];
			h.fireCd -= DT;
			while (h.fireCd <= 0) {
				const base = h.aim + this.rng.range(-HERO.spread, HERO.spread);
				for (let k = 0; k < gun.shots; k++) {
					const a = base + (k - (gun.shots - 1) / 2) * GUN_FAN;
					const vx = Math.cos(a) * HERO.bulletSpeed, vy = Math.sin(a) * HERO.bulletSpeed;
					const x = h.x + Math.cos(a) * 0.8, y = h.y + Math.sin(a) * 0.8;
					this.bullets.push({ id: this.nextId++, x, y, px: x, py: y, vx, vy, life: HERO.range / HERO.bulletSpeed, dmg: gun.dmg, owner: h.id, pierce: gun.pierce, hits: gun.pierce ? [] : undefined });
				}
				this.events.push({ t: "shot", x: h.x + Math.cos(base) * 0.8, y: h.y + Math.sin(base) * 0.8, a: base });
				h.fireCd += 1 / gun.rate;
			}
		} else {
			h.fireCd = Math.max(0, h.fireCd - DT);
		}

		h.grenadeCd = Math.max(0, h.grenadeCd - DT);
		if (inp.ability && h.grenadeCd <= 0) {
			let dx = inp.ax - h.x, dy = inp.ay - h.y;
			const d = Math.hypot(dx, dy);
			if (d > HERO.grenadeRange) { dx *= HERO.grenadeRange / d; dy *= HERO.grenadeRange / d; }
			this.grenades.push({ id: this.nextId++, sx: h.x, sy: h.y, tx: h.x + dx, ty: h.y + dy, t0: this.t, t1: this.t + HERO.grenadeFuse, owner: h.id });
			h.grenadeCd = HERO.grenadeCd;
		}

		if (inp.ult && h.ult >= 1) {
			this.strikes.push({ id: this.nextId++, x: inp.ax, y: inp.ay, at: this.t + HERO.ultDelay, owner: h.id });
			this.events.push({ t: "strike", x: inp.ax, y: inp.ay });
			h.ult = 0;
		}

		if (this.t - h.lastHurt > HERO.regenDelay) h.hp = Math.min(HERO.hp, h.hp + HERO.regen * DT);
		if (this.t - h.lastKill > COMBO.streakGap) h.streak = 0;
	}

	private hurtHero(h: Hero, dmg: number) {
		if (!h.alive) return;
		h.hp -= dmg;
		h.lastHurt = this.t;
		if (h.hp <= 0) {
			h.hp = 0;
			h.alive = false;
			h.respawnAt = this.t + HERO.respawn;
			h.streak = 0;
			this.events.push({ t: "heroDown", id: h.id });
		}
	}

	nearestDamagedCar(x: number, y: number): Car | null {
		let best: Car | null = null, bestD = HERO.repairReach;
		for (const c of this.cars) {
			if (c.hp >= c.maxHp) continue;
			const d = carDist(c, this.trainX, x, y);
			if (d <= bestD) { bestD = d; best = c; }
		}
		return best;
	}

	nearestPad(x: number, y: number): number {
		let best = HERO.padReach, idx = -1;
		this.pads.forEach((p, i) => {
			const d = Math.hypot(this.trainX + p.off - x, y);
			if (d < best) { best = d; idx = i; }
		});
		return idx;
	}

	private command(h: Hero, c: Command) {
		const deny = (why: string) => this.events.push({ t: "denied", id: h.id, why });
		if (c.t === "ready") {
			if (this.phase === "build") h.ready = true;
			return;
		}
		if (c.t === "route") {
			if (this.phase === "build" && this.routeOptions[c.pick]) h.vote = c.pick;
			return;
		}
		if (c.t === "gun") {
			const next = GUN[h.gun + 1];
			if (!next) return;
			if (h.coins < next.cost) return deny("Not enough coins");
			h.coins -= next.cost;
			h.gun++;
			this.events.push({ t: "gun", id: h.id, level: h.gun, name: next.name });
			return;
		}
		if (c.t === "repair") {
			const car = this.nearestDamagedCar(h.x, h.y);
			if (!car) return deny("Stand on a damaged car to repair it");
			if (h.coins < REPAIR_COST) return deny("Not enough coins");
			h.coins -= REPAIR_COST;
			car.hp = Math.min(car.maxHp, car.hp + car.maxHp * REPAIR_FRACTION);
			car.alive = true;
			this.events.push({ t: "repair", id: car.id });
			return;
		}
		const pad = this.pads[c.pad];
		if (!pad) return;
		if (Math.hypot(this.trainX + pad.off - h.x, h.y) > HERO.padReach) return deny("Too far from the pad");
		if (!this.padUsable(c.pad)) return deny("Repair this wagon first");
		const tw = this.towers[c.pad];
		if (c.t === "build") {
			if (tw) return;
			const cost = TOWER[c.kind].cost[0];
			if (h.coins < cost) return deny("Not enough coins");
			h.coins -= cost;
			h.stats.built++;
			this.towers[c.pad] = { pad: c.pad, kind: c.kind, lvl: 0, cd: 0, aim: Math.PI / 2, firing: false, manned: false, spent: cost, owner: h.id };
			this.events.push({ t: "build", pad: c.pad });
		} else if (c.t === "upgrade") {
			if (!tw || tw.lvl >= 2) return;
			const cost = TOWER[tw.kind].cost[tw.lvl + 1];
			if (h.coins < cost) return deny("Not enough coins");
			h.coins -= cost;
			tw.lvl++;
			tw.spent += cost;
			this.events.push({ t: "build", pad: c.pad });
		} else if (c.t === "sell") {
			if (!tw) return;
			h.coins += Math.floor(tw.spent * SELL_REFUND);
			this.towers[c.pad] = null;
			this.events.push({ t: "sell", pad: c.pad });
		}
	}

	private damageCar(c: Car, dmg: number) {
		if (!c.alive || dmg <= 0) return;
		c.hp -= dmg;
		if (this.tick % 10 === 0) this.events.push({ t: "carHit", id: c.id });
		if (c.hp > 0) return;
		c.hp = 0;
		if (c.kind === "loco") return; // the step loop ends the match
		c.alive = false;
		this.events.push({ t: "carDown", id: c.id });
		this.pads.forEach((p, i) => {
			if (p.car === c.id && this.towers[i]) {
				this.towers[i] = null;
				this.events.push({ t: "towerDown", pad: i });
			}
		});
	}

	// ---------- enemies ----------

	private rebuildHash() {
		const head = this.hashHead;
		head.fill(-1);
		if (this.hashNext.length < this.enemies.length) this.hashNext = new Int32Array(this.enemies.length * 2);
		const next = this.hashNext;
		for (let i = 0; i < this.enemies.length; i++) {
			const e = this.enemies[i];
			const c = hcell(e.x, e.y);
			next[i] = head[c];
			head[c] = i;
		}
	}

	// calls fn for every live enemy within r (+ its own radius)
	private near(x: number, y: number, r: number, fn: (e: Enemy) => void) {
		const r2 = r + 2;
		const i0 = Math.floor((x - r2) / HC), i1 = Math.floor((x + r2) / HC), j0 = Math.floor((y - r2) / HC), j1 = Math.floor((y + r2) / HC);
		const { hashHead: head, hashNext: next, enemies } = this;
		const seen = i1 - i0 >= HN || j1 - j0 >= HN ? new Set<number>() : null;
		for (let j = j0; j <= j1; j++) {
			for (let i = i0; i <= i1; i++) {
				const cell = wrap(j) * HN + wrap(i);
				if (seen) { if (seen.has(cell)) continue; seen.add(cell); }
				for (let k = head[cell]; k >= 0; k = next[k]) {
					const e = enemies[k];
					if (e.alive && Math.abs(e.x - x) <= r + e.r && Math.abs(e.y - y) <= r + e.r) fn(e);
				}
			}
		}
	}

	private nearestCar(x: number, y: number): Car {
		let best = this.loco, bestD = Infinity;
		for (const c of this.cars) {
			if (!c.alive) continue;
			const d = carDist(c, this.trainX, x, y);
			if (d < bestD) { bestD = d; best = c; }
		}
		return best;
	}

	private stepEnemies() {
		const mid = this.trainMid();
		const span = trainSpan(this.cars);
		for (const e of this.enemies) {
			if (!e.alive) continue;
			if (Math.hypot(e.x - mid, e.y) > TRAIN.despawn) { e.alive = false; continue; }
			const st = ENEMY[e.kind];
			const speed = st.speed * (this.t < e.slowUntil ? e.slowMult : 1);

			if (e.kind === "spitter") {
				const tgt = this.spitterTarget(e);
				if (tgt) {
					e.face = Math.atan2(tgt.y - e.y, tgt.x - e.x);
					e.cd -= DT;
					if (e.cd <= 0) {
						e.cd = SPITTER.shotCd;
						const a = e.face, x = e.x + Math.cos(a) * 0.6, y = e.y + Math.sin(a) * 0.6;
						this.spits.push({ id: this.nextId++, x, y, px: x, py: y, vx: Math.cos(a) * SPITTER.shotSpeed, vy: Math.sin(a) * SPITTER.shotSpeed, life: (SPITTER.range * 1.3) / SPITTER.shotSpeed, dmg: SPITTER.shotDmg, owner: "" });
						this.events.push({ t: "spit", x, y });
					}
					// keep pace with the train while shooting
					e.x += TRAIN.speed * DT;
					continue;
				}
			}

			if (e.kind === "brood") {
				e.cd -= DT;
				if (e.cd <= 0) {
					e.cd = BROOD.spawnCd;
					for (let i = 0; i < BROOD.spawnN && this.enemies.length < MAX_ENEMIES + 40; i++) {
						const a = this.rng.range(0, Math.PI * 2);
						this.spawn("skitter", e.x + Math.cos(a) * (e.r + 0.6), e.y + Math.sin(a) * (e.r + 0.6));
					}
				}
			}

			// a nearby hero, or the closest car
			let hero: Hero | null = null;
			if (st.aggro > 0) {
				let bestD = e.chase ? st.aggro + 3 : st.aggro;
				// heroes on board are out of reach: the swarm goes for the train instead
				for (const h of this.heroes) {
					if (!h.alive || h.onBoard) continue;
					const d = Math.hypot(h.x - e.x, h.y - e.y);
					if (d < bestD) { bestD = d; hero = h; }
				}
			}
			e.chase = !!hero;
			let tx: number, ty: number;
			if (hero) {
				if (Math.hypot(hero.x - e.x, hero.y - e.y) <= e.r + HERO.r + 0.25) {
					if (e.kind === "boomer") { this.boomerBlast(e); continue; }
					this.hurtHero(hero, st.heroDps * DT);
					e.face = Math.atan2(hero.y - e.y, hero.x - e.x);
					continue;
				}
				tx = hero.x;
				ty = hero.y;
			} else {
				const car = this.nearestCar(e.x, e.y);
				if (carDist(car, this.trainX, e.x, e.y) <= e.r + 0.3) {
					if (e.kind === "boomer") { this.boomerBlast(e); continue; }
					this.damageCar(car, st.dps * DT);
					const p = carPoint(car, this.trainX, e.x, e.y);
					e.face = Math.atan2(p.y - e.y, p.x - e.x);
					e.x += TRAIN.speed * DT; // clinging on as the train drags it along
					// in front of the engine: the plough grinds it
					if (car.id === 0 && e.x >= this.trainX + car.off + car.len / 2) this.plough(e);
					continue;
				}
				const p = carPoint(car, this.trainX, e.x, e.y);
				// lead the target from afar, since the train keeps moving; aim straight at it up close
				const far = Math.hypot(p.x - e.x, p.y - e.y);
				tx = p.x + (far > 6 ? TRAIN.speed * 0.6 : 0);
				ty = p.y;
			}

			let vx = tx - e.x, vy = ty - e.y;
			const vl = Math.hypot(vx, vy) || 1;
			vx = (vx / vl) * speed;
			vy = (vy / vl) * speed;
			// hugging the side of the train: run along it instead of pushing into it
			if (!hero && Math.abs(e.y) <= HALF_W + e.r + 0.15 && e.y * vy < 0) {
				vy = 0;
				vx = Math.sign(vx || 1) * speed;
			}

			let sx = 0, sy = 0;
			this.near(e.x, e.y, e.r + 2, (o) => {
				if (o === e) return;
				const dx = e.x - o.x, dy = e.y - o.y, d = Math.hypot(dx, dy), min = e.r + o.r;
				if (d < min && d > 1e-4) { sx += (dx / d) * (min - d); sy += (dy / d) * (min - d); }
			});
			for (const h of this.heroes) {
				if (!h.alive) continue;
				const dx = e.x - h.x, dy = e.y - h.y, d = Math.hypot(dx, dy), min = e.r + HERO.r;
				if (d < min && d > 1e-4) { sx += (dx / d) * (min - d); sy += (dy / d) * (min - d); }
			}
			vx += sx * 8;
			vy += sy * 8;
			const sp = Math.hypot(vx, vy), cap = speed * 1.6;
			if (sp > cap) { vx *= cap / sp; vy *= cap / sp; }
			e.x += vx * DT;
			e.y += vy * DT;

			// the train is solid: push out of it the short way
			if (Math.abs(e.y) < HALF_W + e.r && e.x < this.trainX + span.front + e.r && e.x > this.trainX + span.back - e.r) {
				const out = HALF_W + e.r - Math.abs(e.y);
				const front = this.trainX + span.front + e.r - e.x;
				if (front < out) {
					// ploughed ahead of the locomotive, and it hurts
					e.x += front;
					this.plough(e);
				}
				else e.y = (e.y >= 0 ? 1 : -1) * (HALF_W + e.r);
			}

			const mdx = e.x - e.px, mdy = e.y - e.py;
			if (mdx * mdx + mdy * mdy > 1e-6) e.face = Math.atan2(mdy, mdx);
		}
	}

	private plough(e: Enemy) {
		this.damageEnemy(e, TRAIN.ploughDps * DT * ENEMY[e.kind].towerMult, null, "kinetic");
		if (this.tick % 6 === 0) this.events.push({ t: "hit", x: e.x, y: e.y });
	}

	private spitterTarget(e: Enemy): { x: number; y: number } | null {
		let best: { x: number; y: number } | null = null, bestD = SPITTER.range;
		for (const h of this.heroes) {
			if (!h.alive) continue;
			const d = Math.hypot(h.x - e.x, h.y - e.y);
			if (d < bestD) { bestD = d; best = h; }
		}
		for (const c of this.cars) {
			if (!c.alive) continue;
			const d = carDist(c, this.trainX, e.x, e.y);
			if (d < bestD) { bestD = d; best = carPoint(c, this.trainX, e.x, e.y); }
		}
		return best;
	}

	private boomerBlast(e: Enemy) {
		e.alive = false;
		const r = BOOMER.blast;
		this.events.push({ t: "boom", x: e.x, y: e.y, r, big: false });
		for (const c of this.cars) if (carDist(c, this.trainX, e.x, e.y) <= r) this.damageCar(c, BOOMER.trainDmg);
		for (const h of this.heroes) if (Math.hypot(h.x - e.x, h.y - e.y) <= r + HERO.r) this.hurtHero(h, BOOMER.heroDmg);
	}

	private damageEnemy(e: Enemy, raw: number, owner: Hero | null, kind: DamageKind) {
		if (!e.alive || raw <= 0) return;
		const dmg = raw * (1 - this.resist[kind]);
		const dealt = Math.min(dmg, e.hp);
		this.waveDamage[kind] += dealt;
		if (owner) owner.stats.damage += dealt;
		e.hp -= dmg;
		e.flash = this.t;
		if (e.hp > 0) return;
		e.alive = false;
		this.events.push({ t: "death", x: e.x, y: e.y, kind: e.kind });
		if (owner) {
			owner.stats.kills++;
			owner.ult = Math.min(1, owner.ult + HERO.ultPerKill);
			owner.streak = this.t - owner.lastKill <= COMBO.streakGap ? owner.streak + 1 : 1;
			owner.lastKill = this.t;
			owner.stats.bestStreak = Math.max(owner.stats.bestStreak, owner.streak);
			const m = COMBO.streaks.find((s) => s.at === owner.streak);
			if (m) {
				owner.coins += m.coins;
				this.events.push({ t: "streak", id: owner.id, name: m.name, coins: m.coins });
			}
		}
		const total = Math.max(1, Math.round(ENEMY[e.kind].coins * this.route.coins));
		// a few bigger coins rather than a pile of small ones: copper, silver, gold, gems
		const pieces = Math.max(1, Math.min(5, Math.ceil(total / 3)));
		for (let i = 0; i < pieces; i++) {
			const v = Math.floor(total / pieces) + (i < total % pieces ? 1 : 0);
			const spread = Math.min(1.2, e.r + 0.4);
			const x = e.x + this.rng.range(-1, 1) * spread, y = e.y + this.rng.range(-1, 1) * spread;
			this.coins.push({ id: this.nextId++, x, y, px: x, py: y, v, born: this.t });
		}
	}

	private heroById(id: string) {
		return this.heroes.find((h) => h.id === id) ?? null;
	}

	// ---------- projectiles, blasts and combos ----------

	private stepBullets() {
		const keep: Shot[] = [];
		for (const b of this.bullets) {
			const x0 = b.x, y0 = b.y;
			b.x += b.vx * DT;
			b.y += b.vy * DT;
			b.life -= DT;
			const mx = (x0 + b.x) / 2, my = (y0 + b.y) / 2, half = Math.hypot(b.x - x0, b.y - y0) / 2;
			// every enemy the bullet crosses this step, nearest first
			const crossed: { e: Enemy; t: number }[] = [];
			this.near(mx, my, half + 0.2, (e) => {
				if (b.hits?.includes(e.id)) return;
				const t = segmentHit(x0, y0, b.x, b.y, e.x, e.y, e.r + 0.15);
				if (t >= 0) crossed.push({ e, t });
			});
			crossed.sort((p, q) => p.t - q.t || p.e.id - q.e.id);
			let spent = false;
			for (const { e, t } of crossed) {
				this.damageEnemy(e, b.dmg, this.heroById(b.owner), "kinetic");
				this.events.push({ t: "hit", x: x0 + (b.x - x0) * t, y: y0 + (b.y - y0) * t });
				if (!b.pierce) { spent = true; break; }
				b.pierce--;
				b.hits!.push(e.id);
			}
			if (!spent && b.life > 0) keep.push(b);
		}
		this.bullets = keep;
	}

	private stepSpits() {
		const keep: Shot[] = [];
		outer: for (const s of this.spits) {
			s.x += s.vx * DT;
			s.y += s.vy * DT;
			s.life -= DT;
			for (const h of this.heroes) {
				if (h.alive && Math.hypot(h.x - s.x, h.y - s.y) < HERO.r + 0.35) {
					this.hurtHero(h, s.dmg);
					this.events.push({ t: "hit", x: s.x, y: s.y });
					continue outer;
				}
			}
			for (const c of this.cars) {
				if (c.alive && carDist(c, this.trainX, s.x, s.y) < 0.3) {
					this.damageCar(c, s.dmg);
					this.events.push({ t: "hit", x: s.x, y: s.y });
					continue outer;
				}
			}
			if (s.life > 0) keep.push(s);
		}
		this.spits = keep;
	}

	private stepBlasts() {
		this.grenades = this.grenades.filter((g) => {
			if (this.t < g.t1) return true;
			this.blast(g.tx, g.ty, HERO.grenadeRadius, HERO.grenadeDmg, this.heroById(g.owner));
			this.events.push({ t: "boom", x: g.tx, y: g.ty, r: HERO.grenadeRadius, big: false });
			return false;
		});
		this.strikes = this.strikes.filter((s) => {
			if (this.t < s.at) return true;
			const owner = this.heroById(s.owner);
			this.blast(s.x, s.y, HERO.ultRadius, HERO.ultDmg, owner);
			// two heroes' strikes landing together set off a twin strike
			const partner = this.recentStrikes.find((r) => r.owner !== s.owner && this.t - r.t <= COMBO.twinWindow && Math.hypot(r.x - s.x, r.y - s.y) <= COMBO.twinDist);
			if (partner) {
				const x = (partner.x + s.x) / 2, y = (partner.y + s.y) / 2;
				this.blast(x, y, COMBO.twinRadius, COMBO.twinDmg, owner);
				this.events.push({ t: "twin", x, y, r: COMBO.twinRadius });
				this.recentStrikes = this.recentStrikes.filter((r) => r !== partner);
			} else {
				this.events.push({ t: "boom", x: s.x, y: s.y, r: HERO.ultRadius, big: true });
				this.recentStrikes.push({ x: s.x, y: s.y, t: this.t, owner: s.owner });
			}
			return false;
		});
		this.recentStrikes = this.recentStrikes.filter((r) => this.t - r.t <= COMBO.twinWindow);
	}

	// frozen enemies shatter: blasts hit them harder
	private blast(x: number, y: number, r: number, dmg: number, owner: Hero | null) {
		this.near(x, y, r, (e) => {
			if (Math.hypot(e.x - x, e.y - y) > r + e.r) return;
			const frozen = this.t < e.slowUntil;
			this.damageEnemy(e, dmg * (frozen ? COMBO.shatter : 1), owner, "blast");
		});
	}

	// fire on a frozen enemy bursts into steam that scalds everything around it
	private steam(e: Enemy) {
		if (this.t < e.steamAt) return;
		e.steamAt = this.t + COMBO.steamCd;
		const { x, y } = e, r = COMBO.steamRadius;
		this.events.push({ t: "steam", x, y, r });
		this.near(x, y, r, (o) => {
			if (Math.hypot(o.x - x, o.y - y) <= r + o.r) this.damageEnemy(o, COMBO.steamDmg, null, "fire");
		});
	}

	// ---------- towers ----------

	private stepTowers() {
		this.towers.forEach((tw, i) => {
			if (!tw) return;
			const p = this.padPos(i);
			const range = TOWER[tw.kind].range[tw.lvl];
			// a hero standing on the pad mans the tower: it works faster
			tw.manned = this.heroes.some((h) => h.alive && Math.hypot(h.x - p.x, h.y - p.y) < 1.3);
			const boost = tw.manned ? COMBO.mannedBoost : 1;
			tw.firing = false;
			tw.cd = Math.max(0, tw.cd - DT);
			let target: Enemy | null = null, bestD = Infinity;
			this.near(p.x, p.y, range, (e) => {
				const d = Math.hypot(e.x - p.x, e.y - p.y);
				if (d <= range + e.r && d < bestD) { bestD = d; target = e; }
			});
			if (!target) return;
			const tg = target as Enemy;
			tw.aim = Math.atan2(tg.y - p.y, tg.x - p.x);
			const mult = (e: Enemy) => ENEMY[e.kind].towerMult;
			if (tw.kind === "blaster") {
				if (tw.cd <= 0) {
					tw.cd = 1 / (BLASTER.rate[tw.lvl] * boost);
					this.damageEnemy(tg, BLASTER.dmg[tw.lvl] * mult(tg), null, "kinetic");
					this.events.push({ t: "tracer", x1: p.x, y1: p.y, x2: tg.x, y2: tg.y });
				}
			} else if (tw.kind === "flamer") {
				tw.firing = true;
				const dps = FLAMER.dps[tw.lvl] * boost;
				this.near(p.x, p.y, range, (e) => {
					const dx = e.x - p.x, dy = e.y - p.y;
					if (Math.hypot(dx, dy) > range + e.r) return;
					if (Math.abs(angleDiff(Math.atan2(dy, dx), tw.aim)) > FLAMER.cone) return;
					if (this.t < e.slowUntil) this.steam(e);
					this.damageEnemy(e, dps * DT * mult(e), null, "fire");
				});
			} else if (tw.kind === "ballista") {
				if (tw.cd <= 0) {
					tw.cd = 1 / (BALLISTA.rate[tw.lvl] * boost);
					// the bolt flies the full range and goes through everything on its line
					const ux = Math.cos(tw.aim), uy = Math.sin(tw.aim);
					const x2 = p.x + ux * range, y2 = p.y + uy * range;
					this.near((p.x + x2) / 2, (p.y + y2) / 2, range / 2 + 1, (e) => {
						if (segmentHit(p.x, p.y, x2, y2, e.x, e.y, e.r + BALLISTA.width) < 0) return;
						this.damageEnemy(e, BALLISTA.dmg[tw.lvl] * Math.max(mult(e), BALLISTA.armour), null, "pierce");
					});
					this.events.push({ t: "bolt", x1: p.x, y1: p.y, x2, y2 });
				}
			} else if (tw.cd <= 0) {
				tw.cd = FROST.period / boost;
				this.events.push({ t: "pulse", x: p.x, y: p.y, r: range });
				this.near(p.x, p.y, range, (e) => {
					if (Math.hypot(e.x - p.x, e.y - p.y) > range + e.r) return;
					e.slowUntil = this.t + FROST.slowTime;
					e.slowMult = e.kind === "brood" ? FROST.bossSlow : FROST.slow[tw.lvl];
					this.damageEnemy(e, FROST.dmg[tw.lvl] * mult(e), null, "frost");
				});
			}
		});
	}

	// ---------- coins ----------

	private stepCoins() {
		const keep: Coin[] = [];
		for (const c of this.coins) {
			if (this.t - c.born > COIN_LIFE) continue;
			let best: Hero | null = null, bestD = COIN_PULL;
			for (const h of this.heroes) {
				if (!h.alive) continue;
				const d = Math.hypot(h.x - c.x, h.y - c.y);
				if (d < bestD) { bestD = d; best = h; }
			}
			if (best) {
				if (bestD <= COIN_GRAB) {
					best.coins += c.v;
					best.stats.coins += c.v;
					this.events.push({ t: "coin", x: c.x, y: c.y, hero: best.id, v: c.v });
					continue;
				}
				const k = Math.min(1, (COIN_PULL_SPEED * DT) / bestD);
				c.x += (best.x - c.x) * k;
				c.y += (best.y - c.y) * k;
			}
			keep.push(c);
		}
		this.coins = keep;
	}
}

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const wrap = (i: number) => ((i % HN) + HN) % HN;
const hcell = (x: number, y: number) => wrap(Math.floor(y / HC)) * HN + wrap(Math.floor(x / HC));

export function angleDiff(a: number, b: number) {
	let d = a - b;
	while (d > Math.PI) d -= Math.PI * 2;
	while (d < -Math.PI) d += Math.PI * 2;
	return d;
}

// where along the segment (0..1) a circle is first touched, or -1
function segmentHit(x0: number, y0: number, x1: number, y1: number, cx: number, cy: number, r: number) {
	const dx = x1 - x0, dy = y1 - y0;
	const fx = x0 - cx, fy = y0 - cy;
	const a = dx * dx + dy * dy;
	if (fx * fx + fy * fy <= r * r) return 0;
	if (a < 1e-9) return -1;
	const b = 2 * (fx * dx + fy * dy);
	const c = fx * fx + fy * fy - r * r;
	const disc = b * b - 4 * a * c;
	if (disc < 0) return -1;
	const t = (-b - Math.sqrt(disc)) / (2 * a);
	return t >= 0 && t <= 1 ? t : -1;
}
