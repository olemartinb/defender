// The whole match as plain data plus one step() function. It never touches the page,
// the network or the clock, so the same code can run in the browser (solo) or on a
// server (multiplayer) and replays exactly from a seed and the players' inputs.
import { Field, HALF, N, PADS, SPAWN_EDGE, WALL_IN, buildStructs, cellAt, cellX, cellY, type Struct } from "./map";
import { Rng } from "./rng";
import {
	BLASTER, BOOMER, BROOD, BREAK, COIN_GRAB, COIN_LIFE, COIN_PULL, COIN_PULL_SPEED, CORE_HP, CORE_R, DT, ENEMY,
	FIRST_BREAK, FLAMER, FROST, HERO, MAX_ENEMIES, REPAIR_COST, REPAIR_FRACTION, SELL_REFUND, SLOW, SPITTER,
	START_COINS, TOWER, WAVES, WAVE_BONUS, waveSpec, type EnemyKind, type TowerKind,
} from "./tuning";

export type Command =
	| { t: "build"; pad: number; kind: TowerKind }
	| { t: "upgrade"; pad: number }
	| { t: "sell"; pad: number }
	| { t: "repair" }
	| { t: "ready" };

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
	hp: number;
	maxHp: number;
	cd: number;
	aim: number;
	firing: boolean;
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
	| { t: "pulse"; x: number; y: number; r: number }
	| { t: "hit"; x: number; y: number }
	| { t: "death"; x: number; y: number; kind: EnemyKind }
	| { t: "boom"; x: number; y: number; r: number; big: boolean }
	| { t: "coin"; x: number; y: number; hero: string }
	| { t: "build"; pad: number }
	| { t: "sell"; pad: number }
	| { t: "towerDown"; pad: number }
	| { t: "structDown"; id: number }
	| { t: "repair"; id: number }
	| { t: "wave"; n: number; boss: boolean }
	| { t: "cleared"; n: number; bonus: number }
	| { t: "won" }
	| { t: "lost" }
	| { t: "heroDown"; id: string }
	| { t: "hurt"; id: string }
	| { t: "strike"; x: number; y: number }
	| { t: "spit"; x: number; y: number }
	| { t: "denied"; id: string; why: string };

export type Phase = "build" | "wave" | "won" | "lost";

interface Spawn {
	at: number;
	kind: EnemyKind;
	x: number;
	y: number;
}

const HC = 2; // spatial hash cell size in metres
const HN = N / HC;

export class Game {
	t = 0;
	tick = 0;
	phase: Phase = "build";
	wave = 0;
	timer = FIRST_BREAK;
	waveT = 0;
	core = { hp: CORE_HP, maxHp: CORE_HP };
	heroes: Hero[] = [];
	enemies: Enemy[] = [];
	coins: Coin[] = [];
	towers: (Tower | null)[] = PADS.map(() => null);
	structs: Struct[] = buildStructs();
	bullets: Shot[] = [];
	spits: Shot[] = [];
	grenades: Grenade[] = [];
	strikes: Strike[] = [];
	events: GameEvent[] = [];
	field = new Field();

	private rng: Rng;
	private nextId = 1;
	private queue: Spawn[] = [];
	private cellStruct = new Int16Array(N * N).fill(-1);
	private fieldDirty = true;
	private hashHead = new Int32Array(HN * HN);
	private hashNext = new Int32Array(1024);

	constructor(seed = 1) {
		this.rng = new Rng(seed);
		for (const s of this.structs) for (const c of s.cells) this.cellStruct[c] = s.id;
	}

	addPlayer(id: string, name: string): Hero {
		const used = new Set(this.heroes.map((h) => h.slot));
		let slot = 0;
		while (used.has(slot)) slot++;
		const [x, y] = this.respawnPoint(slot);
		const h: Hero = {
			id, slot, name, x, y, px: x, py: y, aim: Math.PI / 2, hp: HERO.hp, alive: true, respawnAt: 0, lastHurt: -99,
			fireCd: 0, grenadeCd: 0, ult: 0, coins: START_COINS, ready: false, stats: { kills: 0, coins: 0, damage: 0, built: 0 },
		};
		this.heroes.push(h);
		return h;
	}

	// enemies still to come this wave, alive or not yet spawned
	get remaining() {
		return this.queue.length + this.enemies.length;
	}

	removePlayer(id: string) {
		this.heroes = this.heroes.filter((h) => h.id !== id);
	}

	step(inputs: Map<string, PlayerInput>) {
		this.events = [];
		if (this.phase === "won" || this.phase === "lost") return;
		this.t += DT;
		this.tick++;
		if (this.fieldDirty) {
			this.field.compute(this.cellStruct, this.structs);
			this.fieldDirty = false;
		}
		for (const h of this.heroes) { h.px = h.x; h.py = h.y; }
		for (const e of this.enemies) { e.px = e.x; e.py = e.y; }
		for (const c of this.coins) { c.px = c.x; c.py = c.y; }
		for (const b of this.bullets) { b.px = b.x; b.py = b.y; }
		for (const s of this.spits) { s.px = s.x; s.py = s.y; }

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

		if (this.core.hp <= 0 && this.phase === "wave") {
			this.core.hp = 0;
			this.phase = "lost";
			this.events.push({ t: "lost" });
		}
	}

	// ---------- waves ----------

	private stepPhase() {
		if (this.phase === "build") {
			this.timer -= DT;
			const allReady = this.heroes.length > 0 && this.heroes.every((h) => h.ready);
			if (this.timer <= 0 || allReady) this.startWave();
		} else if (this.phase === "wave") {
			this.waveT += DT;
			const q = this.queue;
			while (q.length && q[q.length - 1].at <= this.waveT && this.enemies.length < MAX_ENEMIES) {
				const s = q.pop()!;
				this.spawn(s.kind, s.x, s.y);
			}
			if (!q.length && !this.enemies.length) {
				if (this.wave >= WAVES) {
					this.phase = "won";
					this.events.push({ t: "won" });
				} else {
					const bonus = WAVE_BONUS(this.wave);
					for (const h of this.heroes) { h.coins += bonus; h.ready = false; }
					this.phase = "build";
					this.timer = BREAK;
					this.events.push({ t: "cleared", n: this.wave, bonus });
				}
			}
		}
	}

	private startWave() {
		this.wave++;
		this.phase = "wave";
		this.waveT = 0;
		const spec = waveSpec(this.wave, this.heroes.length);
		this.waveHpMult = spec.hpMult;
		const rng = this.rng;
		const list: EnemyKind[] = [];
		for (const k of Object.keys(spec.counts) as EnemyKind[]) {
			if (k === "brood") continue;
			for (let i = 0; i < spec.counts[k]; i++) list.push(k);
		}
		// the horde arrives in clumps from random points along the edges
		const groups = Math.max(3, Math.ceil(list.length / 10));
		const origins = Array.from({ length: groups }, (_, g) => {
			const [x, y] = this.edgePoint();
			return { x, y, at: (g / groups) * spec.duration * 0.9 + rng.range(0, 1.5) };
		});
		const q: Spawn[] = [];
		for (const kind of list) {
			const o = origins[rng.int(groups)];
			q.push({
				kind, at: o.at + rng.range(0, 2.5),
				x: clamp(o.x + rng.range(-3, 3), -SPAWN_EDGE, SPAWN_EDGE), y: clamp(o.y + rng.range(-3, 3), -SPAWN_EDGE, SPAWN_EDGE),
			});
		}
		for (let i = 0; i < spec.counts.brood; i++) {
			const [x, y] = this.edgePoint();
			q.push({ kind: "brood", at: spec.duration * (0.3 + 0.3 * i), x, y });
		}
		q.sort((a, b) => b.at - a.at); // soonest last, so pop() takes it
		this.queue = q;
		this.events.push({ t: "wave", n: this.wave, boss: spec.counts.brood > 0 });
	}

	private waveHpMult = 1;

	private edgePoint(): [number, number] {
		const along = this.rng.range(-HALF + 5, HALF - 5);
		switch (this.rng.int(4)) {
			case 0: return [along, -SPAWN_EDGE];
			case 1: return [along, SPAWN_EDGE];
			case 2: return [-SPAWN_EDGE, along];
			default: return [SPAWN_EDGE, along];
		}
	}

	private spawn(kind: EnemyKind, x: number, y: number) {
		const st = ENEMY[kind];
		let hp = st.hp * this.waveHpMult;
		if (kind === "brood") hp *= Math.max(1, this.heroes.length);
		this.enemies.push({
			id: this.nextId++, kind, x, y, px: x, py: y, face: Math.atan2(-y, -x), hp, maxHp: hp, r: st.r,
			slowUntil: 0, slowMult: 1, cd: kind === "brood" ? BROOD.spawnCd : SPITTER.shotCd * this.rng.next(), flash: -1, chase: false, alive: true,
		});
	}

	// ---------- heroes ----------

	private respawnPoint(slot: number): [number, number] {
		const a = (slot / 4) * Math.PI * 2 + Math.PI / 4;
		return [Math.cos(a) * (CORE_R + 2), Math.sin(a) * (CORE_R + 2)];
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

		// move, sliding along walls; heroes may pass through gates
		let mx = clamp(inp.mx, -1, 1), my = clamp(inp.my, -1, 1);
		const len = Math.hypot(mx, my);
		if (len > 1) { mx /= len; my /= len; }
		const nx = clamp(h.x + mx * HERO.speed * DT, -HALF + 1, HALF - 1);
		if (!this.heroBlocked(nx + Math.sign(mx) * HERO.r, h.y)) h.x = nx;
		const ny = clamp(h.y + my * HERO.speed * DT, -HALF + 1, HALF - 1);
		if (!this.heroBlocked(h.x, ny + Math.sign(my) * HERO.r)) h.y = ny;
		const dc = Math.hypot(h.x, h.y), minC = CORE_R + HERO.r;
		if (dc < minC) {
			const k = dc > 1e-3 ? minC / dc : 1;
			h.x = dc > 1e-3 ? h.x * k : minC;
			h.y *= k;
		}

		h.aim = Math.atan2(inp.ay - h.y, inp.ax - h.x);

		// rifle
		if (inp.fire) {
			h.fireCd -= DT;
			while (h.fireCd <= 0) {
				const a = h.aim + this.rng.range(-HERO.spread, HERO.spread);
				const vx = Math.cos(a) * HERO.bulletSpeed, vy = Math.sin(a) * HERO.bulletSpeed;
				const x = h.x + Math.cos(a) * 0.8, y = h.y + Math.sin(a) * 0.8;
				this.bullets.push({ id: this.nextId++, x, y, px: x, py: y, vx, vy, life: HERO.range / HERO.bulletSpeed, dmg: HERO.bulletDmg, owner: h.id });
				this.events.push({ t: "shot", x, y, a });
				h.fireCd += 1 / HERO.fireRate;
			}
		} else {
			h.fireCd = Math.max(0, h.fireCd - DT);
		}

		// grenade
		h.grenadeCd = Math.max(0, h.grenadeCd - DT);
		if (inp.ability && h.grenadeCd <= 0) {
			let dx = inp.ax - h.x, dy = inp.ay - h.y;
			const d = Math.hypot(dx, dy);
			if (d > HERO.grenadeRange) { dx *= HERO.grenadeRange / d; dy *= HERO.grenadeRange / d; }
			this.grenades.push({ id: this.nextId++, sx: h.x, sy: h.y, tx: h.x + dx, ty: h.y + dy, t0: this.t, t1: this.t + HERO.grenadeFuse, owner: h.id });
			h.grenadeCd = HERO.grenadeCd;
		}

		// orbital strike
		if (inp.ult && h.ult >= 1) {
			this.strikes.push({ id: this.nextId++, x: inp.ax, y: inp.ay, at: this.t + HERO.ultDelay, owner: h.id });
			this.events.push({ t: "strike", x: inp.ax, y: inp.ay });
			h.ult = 0;
		}

		if (this.t - h.lastHurt > HERO.regenDelay) h.hp = Math.min(HERO.hp, h.hp + HERO.regen * DT);
	}

	private heroBlocked(x: number, y: number) {
		const s = this.cellStruct[cellAt(x, y)];
		return s >= 0 && this.structs[s].alive && this.structs[s].kind === "wall";
	}

	private hurtHero(h: Hero, dmg: number) {
		if (!h.alive) return;
		h.hp -= dmg;
		h.lastHurt = this.t;
		if (h.hp <= 0) {
			h.hp = 0;
			h.alive = false;
			h.respawnAt = this.t + HERO.respawn;
			this.events.push({ t: "heroDown", id: h.id });
		}
	}

	private command(h: Hero, c: Command) {
		const deny = (why: string) => this.events.push({ t: "denied", id: h.id, why });
		if (c.t === "ready") {
			if (this.phase === "build") h.ready = true;
			return;
		}
		if (c.t === "repair") {
			const s = this.nearestStruct(h.x, h.y);
			if (!s || s.hp >= s.maxHp) return deny("Nothing to repair here");
			if (h.coins < REPAIR_COST) return deny("Not enough coins");
			if (!s.alive && this.enemyInside(s)) return deny("Clear the breach first");
			h.coins -= REPAIR_COST;
			s.hp = Math.min(s.maxHp, s.hp + s.maxHp * REPAIR_FRACTION);
			if (!s.alive) { s.alive = true; this.fieldDirty = true; }
			this.events.push({ t: "repair", id: s.id });
			return;
		}
		const pad = PADS[c.pad];
		if (!pad) return;
		if (Math.hypot(pad.x - h.x, pad.y - h.y) > HERO.padReach) return deny("Too far from the pad");
		const tw = this.towers[c.pad];
		if (c.t === "build") {
			if (tw) return;
			const cost = TOWER[c.kind].cost[0];
			if (h.coins < cost) return deny("Not enough coins");
			h.coins -= cost;
			h.stats.built++;
			this.towers[c.pad] = { pad: c.pad, kind: c.kind, lvl: 0, hp: TOWER[c.kind].hp, maxHp: TOWER[c.kind].hp, cd: 0, aim: Math.atan2(pad.y, pad.x), firing: false, spent: cost, owner: h.id };
			this.events.push({ t: "build", pad: c.pad });
		} else if (c.t === "upgrade") {
			if (!tw || tw.lvl >= 2) return;
			const cost = TOWER[tw.kind].cost[tw.lvl + 1];
			if (h.coins < cost) return deny("Not enough coins");
			h.coins -= cost;
			tw.lvl++;
			tw.spent += cost;
			tw.maxHp = TOWER[tw.kind].hp * (1 + 0.25 * tw.lvl);
			tw.hp = tw.maxHp;
			this.events.push({ t: "build", pad: c.pad });
		} else if (c.t === "sell") {
			if (!tw) return;
			h.coins += Math.floor(tw.spent * SELL_REFUND);
			this.towers[c.pad] = null;
			this.events.push({ t: "sell", pad: c.pad });
		}
	}

	nearestStruct(x: number, y: number): Struct | null {
		let best: Struct | null = null, bestD = HERO.repairReach;
		for (const s of this.structs) {
			const dx = Math.max(Math.abs(x - s.x) - s.w / 2, 0), dy = Math.max(Math.abs(y - s.y) - s.h / 2, 0);
			const d = Math.hypot(dx, dy);
			if (d <= bestD) { bestD = d; best = s; }
		}
		return best;
	}

	private enemyInside(s: Struct) {
		return this.enemies.some((e) => Math.abs(e.x - s.x) < s.w / 2 + e.r && Math.abs(e.y - s.y) < s.h / 2 + e.r);
	}

	private damageStruct(s: Struct, dmg: number) {
		if (!s.alive) return;
		s.hp -= dmg;
		if (s.hp <= 0) {
			s.hp = 0;
			s.alive = false;
			this.fieldDirty = true;
			this.events.push({ t: "structDown", id: s.id });
		}
	}

	private damageTower(tw: Tower, dmg: number) {
		tw.hp -= dmg;
		if (tw.hp <= 0) {
			this.towers[tw.pad] = null;
			this.events.push({ t: "towerDown", pad: tw.pad });
		}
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

	// calls fn for every live enemy whose centre lies within r (+2 m slack for big bodies)
	private near(x: number, y: number, r: number, fn: (e: Enemy) => void) {
		const r2 = r + 2;
		const i0 = hcoord(x - r2), i1 = hcoord(x + r2), j0 = hcoord(y - r2), j1 = hcoord(y + r2);
		const { hashHead: head, hashNext: next, enemies } = this;
		for (let j = j0; j <= j1; j++) {
			for (let i = i0; i <= i1; i++) {
				for (let k = head[j * HN + i]; k >= 0; k = next[k]) {
					const e = enemies[k];
					if (e.alive && Math.abs(e.x - x) <= r + e.r && Math.abs(e.y - y) <= r + e.r) fn(e);
				}
			}
		}
	}

	private stepEnemies() {
		const { field, cellStruct, structs } = this;
		const solidAt = (x: number, y: number) => {
			const s = cellStruct[cellAt(x, y)];
			return s >= 0 && structs[s].alive ? s : -1;
		};
		for (const e of this.enemies) {
			if (!e.alive) continue;
			const st = ENEMY[e.kind];
			const slowed = this.t < e.slowUntil;
			const speed = st.speed * (slowed ? e.slowMult : 1);

			// the Core
			const dCore = Math.hypot(e.x, e.y);
			if (dCore <= CORE_R + e.r + 0.3) {
				if (e.kind === "boomer") { this.boomerBlast(e); continue; }
				this.core.hp -= st.dps * DT;
				continue;
			}

			// spitters stop to shoot heroes and towers in range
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
					continue;
				}
			}

			// the boss lays skitters as it goes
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

			// melee enemies inside the walls chew on towers they bump into
			if (st.dps > 0 && Math.abs(e.x) < WALL_IN && Math.abs(e.y) < WALL_IN) {
				const tw = this.towerNear(e.x, e.y, e.r + 1.3);
				if (tw) {
					if (e.kind === "boomer") { this.boomerBlast(e); continue; }
					this.damageTower(tw, st.dps * DT);
					continue;
				}
			}

			// pick a target: a nearby hero, or the route to the Core
			let tx = 0, ty = 0;
			let hero: Hero | null = null;
			if (st.aggro > 0) {
				let bestD = e.chase ? st.aggro + 3 : st.aggro;
				for (const h of this.heroes) {
					if (!h.alive) continue;
					const d = Math.hypot(h.x - e.x, h.y - e.y);
					if (d < bestD) { bestD = d; hero = h; }
				}
				if (hero) {
					// don't chase through a wall: follow the route instead
					const dx = hero.x - e.x, dy = hero.y - e.y, d = Math.hypot(dx, dy) || 1;
					if (solidAt(e.x + (dx / d) * (e.r + 0.6), e.y + (dy / d) * (e.r + 0.6)) >= 0) hero = null;
				}
			}
			e.chase = !!hero;
			if (hero) {
				const d = Math.hypot(hero.x - e.x, hero.y - e.y);
				if (d <= e.r + HERO.r + 0.25) {
					if (e.kind === "boomer") { this.boomerBlast(e); continue; }
					this.hurtHero(hero, st.heroDps * DT);
					e.face = Math.atan2(hero.y - e.y, hero.x - e.x);
					continue;
				}
				tx = hero.x;
				ty = hero.y;
			} else {
				const n = field.next[cellAt(e.x, e.y)];
				if (n >= 0) { tx = cellX(n); ty = cellY(n); }
			}

			let vx = tx - e.x, vy = ty - e.y;
			const vl = Math.hypot(vx, vy) || 1;
			vx = (vx / vl) * speed;
			vy = (vy / vl) * speed;

			// keep the crowd from stacking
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

			// move one axis at a time; a structure in the way gets attacked
			let blocked = -1;
			const nx = e.x + vx * DT;
			const bx = vx ? solidAt(nx + Math.sign(vx) * e.r * 0.8, e.y) : -1;
			if (bx < 0) e.x = clamp(nx, -HALF + 0.5, HALF - 0.5); else blocked = bx;
			const ny = e.y + vy * DT;
			const by = vy ? solidAt(e.x, ny + Math.sign(vy) * e.r * 0.8) : -1;
			if (by < 0) e.y = clamp(ny, -HALF + 0.5, HALF - 0.5); else blocked = by;

			const mdx = e.x - e.px, mdy = e.y - e.py;
			if (mdx * mdx + mdy * mdy > 1e-6) e.face = Math.atan2(mdy, mdx);

			if (blocked >= 0) {
				if (e.kind === "boomer") { this.boomerBlast(e); continue; }
				this.damageStruct(structs[blocked], st.dps * DT);
			}
		}
	}

	private spitterTarget(e: Enemy): { x: number; y: number } | null {
		let best: { x: number; y: number } | null = null, bestD = SPITTER.range;
		for (const h of this.heroes) {
			if (!h.alive) continue;
			const d = Math.hypot(h.x - e.x, h.y - e.y);
			if (d < bestD) { bestD = d; best = h; }
		}
		for (const tw of this.towers) {
			if (!tw) continue;
			const p = PADS[tw.pad], d = Math.hypot(p.x - e.x, p.y - e.y);
			if (d < bestD) { bestD = d; best = p; }
		}
		return best;
	}

	private towerNear(x: number, y: number, r: number): Tower | null {
		for (const tw of this.towers) {
			if (tw && Math.hypot(PADS[tw.pad].x - x, PADS[tw.pad].y - y) <= r) return tw;
		}
		return null;
	}

	private boomerBlast(e: Enemy) {
		e.alive = false;
		const r = BOOMER.blast;
		this.events.push({ t: "boom", x: e.x, y: e.y, r, big: false });
		for (const s of this.structs) {
			const dx = Math.max(Math.abs(e.x - s.x) - s.w / 2, 0), dy = Math.max(Math.abs(e.y - s.y) - s.h / 2, 0);
			if (Math.hypot(dx, dy) <= r) this.damageStruct(s, BOOMER.structDmg);
		}
		for (const h of this.heroes) if (Math.hypot(h.x - e.x, h.y - e.y) <= r + HERO.r) this.hurtHero(h, BOOMER.heroDmg);
		for (const tw of this.towers) if (tw && Math.hypot(PADS[tw.pad].x - e.x, PADS[tw.pad].y - e.y) <= r + 1) this.damageTower(tw, BOOMER.towerDmg);
		if (Math.hypot(e.x, e.y) <= r + CORE_R) this.core.hp -= BOOMER.coreDmg;
	}

	private damageEnemy(e: Enemy, dmg: number, owner: Hero | null) {
		if (!e.alive || dmg <= 0) return;
		if (owner) owner.stats.damage += Math.min(dmg, e.hp);
		e.hp -= dmg;
		e.flash = this.t;
		if (e.hp > 0) return;
		e.alive = false;
		this.events.push({ t: "death", x: e.x, y: e.y, kind: e.kind });
		if (owner) {
			owner.stats.kills++;
			owner.ult = Math.min(1, owner.ult + HERO.ultPerKill);
		}
		// coins spill where it fell
		const total = ENEMY[e.kind].coins;
		const pieces = Math.min(total, 4);
		for (let i = 0; i < pieces; i++) {
			const v = Math.floor(total / pieces) + (i < total % pieces ? 1 : 0);
			const x = e.x + this.rng.range(-1, 1) * Math.min(1.2, e.r + 0.4), y = e.y + this.rng.range(-1, 1) * Math.min(1.2, e.r + 0.4);
			this.coins.push({ id: this.nextId++, x, y, px: x, py: y, v, born: this.t });
		}
	}

	private heroById(id: string) {
		return this.heroes.find((h) => h.id === id) ?? null;
	}

	// ---------- projectiles and blasts ----------

	private stepBullets() {
		const keep: Shot[] = [];
		for (const b of this.bullets) {
			const x0 = b.x, y0 = b.y;
			b.x += b.vx * DT;
			b.y += b.vy * DT;
			b.life -= DT;
			// find the first enemy along this tick's path
			const mx = (x0 + b.x) / 2, my = (y0 + b.y) / 2, half = Math.hypot(b.x - x0, b.y - y0) / 2;
			let hit: Enemy | null = null, hitT = 2;
			this.near(mx, my, half + 0.2, (e) => {
				const t = segmentHit(x0, y0, b.x, b.y, e.x, e.y, e.r + 0.15);
				if (t >= 0 && t < hitT) { hitT = t; hit = e; }
			});
			if (hit) {
				const e = hit as Enemy;
				this.damageEnemy(e, b.dmg, this.heroById(b.owner));
				this.events.push({ t: "hit", x: x0 + (b.x - x0) * hitT, y: y0 + (b.y - y0) * hitT });
				continue;
			}
			if (b.life > 0) keep.push(b);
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
			for (const tw of this.towers) {
				if (tw && Math.hypot(PADS[tw.pad].x - s.x, PADS[tw.pad].y - s.y) < 1.2) {
					this.damageTower(tw, s.dmg);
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
			this.blast(g.tx, g.ty, HERO.grenadeRadius, HERO.grenadeDmg, this.heroById(g.owner), false);
			return false;
		});
		this.strikes = this.strikes.filter((s) => {
			if (this.t < s.at) return true;
			this.blast(s.x, s.y, HERO.ultRadius, HERO.ultDmg, this.heroById(s.owner), true);
			return false;
		});
	}

	private blast(x: number, y: number, r: number, dmg: number, owner: Hero | null, big: boolean) {
		this.events.push({ t: "boom", x, y, r, big });
		this.near(x, y, r, (e) => {
			if (Math.hypot(e.x - x, e.y - y) <= r + e.r) this.damageEnemy(e, dmg, owner);
		});
	}

	// ---------- towers ----------

	private stepTowers() {
		for (const tw of this.towers) {
			if (!tw) continue;
			const p = PADS[tw.pad];
			const range = TOWER[tw.kind].range[tw.lvl];
			tw.firing = false;
			tw.cd = Math.max(0, tw.cd - DT);
			// aim at the enemy closest to the Core
			let target: Enemy | null = null, bestD = Infinity;
			this.near(p.x, p.y, range, (e) => {
				if (Math.hypot(e.x - p.x, e.y - p.y) > range + e.r) return;
				const d = e.x * e.x + e.y * e.y;
				if (d < bestD) { bestD = d; target = e; }
			});
			if (!target) continue;
			const tg = target as Enemy;
			tw.aim = Math.atan2(tg.y - p.y, tg.x - p.x);
			const mult = (e: Enemy) => ENEMY[e.kind].towerMult;
			if (tw.kind === "blaster") {
				if (tw.cd <= 0) {
					tw.cd = 1 / BLASTER.rate[tw.lvl];
					this.damageEnemy(tg, BLASTER.dmg[tw.lvl] * mult(tg), null);
					this.events.push({ t: "tracer", x1: p.x, y1: p.y, x2: tg.x, y2: tg.y });
				}
			} else if (tw.kind === "flamer") {
				tw.firing = true;
				const dps = FLAMER.dps[tw.lvl];
				this.near(p.x, p.y, range, (e) => {
					const dx = e.x - p.x, dy = e.y - p.y;
					if (Math.hypot(dx, dy) > range + e.r) return;
					if (Math.abs(angleDiff(Math.atan2(dy, dx), tw.aim)) <= FLAMER.cone) this.damageEnemy(e, dps * DT * mult(e), null);
				});
			} else if (tw.cd <= 0) {
				tw.cd = FROST.period;
				this.events.push({ t: "pulse", x: p.x, y: p.y, r: range });
				this.near(p.x, p.y, range, (e) => {
					if (Math.hypot(e.x - p.x, e.y - p.y) > range + e.r) return;
					e.slowUntil = this.t + FROST.slowTime;
					e.slowMult = 1 - (1 - FROST.slow[tw.lvl]) * (e.kind === "brood" ? 1 - SLOW.brood : SLOW.other);
					this.damageEnemy(e, FROST.dmg[tw.lvl] * mult(e), null);
				});
			}
		}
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
					this.events.push({ t: "coin", x: c.x, y: c.y, hero: best.id });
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
const hcoord = (v: number) => clamp(Math.floor((v + HALF) / HC), 0, HN - 1);
const hcell = (x: number, y: number) => hcoord(y) * HN + hcoord(x);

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
