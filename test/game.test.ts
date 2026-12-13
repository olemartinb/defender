import { describe, expect, it } from "vitest";
import { Game, idleInput, type PlayerInput } from "../src/sim/game";
import { ADAPT, BALLISTA, COMBO, EARLY_BONUS, ENEMY, GUN, HERO, START_COINS, THROTTLE, TOWER, TRAIN, WAVES } from "../src/sim/tuning";

const inputs = (id: string, inp: Partial<PlayerInput> = {}) => new Map([[id, { ...idleInput(), ...inp }]]);

// a simple stand-in player: builds on the nearest free pad, shoots the nearest enemy, votes for the first route
export function botInput(g: Game, id: string): PlayerInput {
	const h = g.heroes.find((x) => x.id === id)!;
	const inp = idleInput();
	const free = g.pads.map((_, i) => i).filter((i) => !g.towers[i] && g.padUsable(i));
	const goTo = (x: number, y: number) => {
		const d = Math.hypot(x - h.x, y - h.y) || 1;
		inp.mx = (x - h.x) / d;
		inp.my = (y - h.y) / d;
		return d;
	};
	if (free.length && h.coins >= TOWER.flamer.cost[0]) {
		free.sort((a, b) => Math.abs(g.padPos(a).x - h.x) - Math.abs(g.padPos(b).x - h.x));
		const i = free[0], p = g.padPos(i);
		if (goTo(p.x, p.y) < 1.5) inp.cmds.push({ t: "build", pad: i, kind: (["blaster", "flamer", "frost"] as const)[i % 3] });
	} else {
		const dmg = g.cars.find((c) => c.hp < c.maxHp * 0.5);
		if (dmg && h.coins >= 20) {
			if (goTo(g.trainX + dmg.off, 0) < 1) inp.cmds.push({ t: "repair" });
		} else {
			const c = g.coins.find((c) => Math.abs(c.y) < 12);
			if (c) goTo(c.x, c.y); else goTo(g.trainX - 10, 0);
		}
	}
	if (g.phase === "build") inp.cmds.push({ t: "route", pick: 0 });
	let best = Infinity;
	for (const e of g.enemies) {
		const d = Math.hypot(e.x - h.x, e.y - h.y);
		if (d < best) { best = d; inp.ax = e.x; inp.ay = e.y; }
	}
	inp.fire = best < 22;
	inp.ability = best < 12;
	inp.ult = h.ult >= 1;
	return inp;
}

function play(seed: number, bot: boolean, maxTicks = 30 * 60 * 20) {
	const g = new Game(seed);
	g.addPlayer("p1", "One");
	for (let i = 0; i < maxTicks && g.phase !== "won" && g.phase !== "lost"; i++) {
		g.step(bot ? new Map([["p1", botInput(g, "p1")]]) : inputs("p1"));
	}
	return g;
}

describe("the train", () => {
	it("rolls forward and carries heroes standing on it", () => {
		const g = new Game(1);
		const h = g.addPlayer("p1", "One");
		const x0 = h.x, t0 = g.trainX;
		for (let i = 0; i < 30; i++) g.step(inputs("p1"));
		expect(g.trainX - t0).toBeCloseTo(TRAIN.speed, 1);
		expect(h.x - x0).toBeCloseTo(TRAIN.speed, 1);
	});

	it("leaves behind a hero on the ground", () => {
		const g = new Game(1);
		const h = g.addPlayer("p1", "One");
		h.y = 10;
		const x0 = h.x;
		for (let i = 0; i < 30; i++) g.step(inputs("p1"));
		expect(h.x).toBeCloseTo(x0, 5);
	});
});

describe("match rules", () => {
	it("replays exactly from the same seed and inputs", () => {
		const a = play(7, true, 30 * 60);
		const b = play(7, true, 30 * 60);
		expect(a.enemies.map((e) => [e.x, e.y, e.hp])).toEqual(b.enemies.map((e) => [e.x, e.y, e.hp]));
		expect(a.heroes[0].coins).toBe(b.heroes[0].coins);
		expect(a.loco.hp).toBe(b.loco.hp);
	});

	it("building needs the hero at the pad and enough coins", () => {
		const g = new Game(1);
		const h = g.addPlayer("p1", "One");
		h.y = 8;
		g.step(inputs("p1", { cmds: [{ t: "build", pad: 0, kind: "blaster" }] }));
		expect(g.towers[0]).toBeNull();
		h.x = g.padPos(0).x;
		h.y = 0;
		g.step(inputs("p1", { cmds: [{ t: "build", pad: 0, kind: "blaster" }] }));
		expect(g.towers[0]?.kind).toBe("blaster");
		expect(h.coins).toBe(START_COINS - TOWER.blaster.cost[0]);
		h.coins = 0;
		g.step(inputs("p1", { cmds: [{ t: "upgrade", pad: 0 }] }));
		expect(g.towers[0]?.lvl).toBe(0);
	});

	it("a kill drops coins worth the enemy's value, and walking over them collects them", () => {
		const g = new Game(1);
		const h = g.addPlayer("p1", "One");
		g.step(inputs("p1", { cmds: [{ t: "ready" }] }));
		g.step(inputs("p1"));
		while (!g.enemies.length) g.step(inputs("p1"));
		const e = g.enemies[0];
		h.y = 8;
		e.x = h.x + 2; e.y = h.y; e.px = e.x; e.py = e.y; e.hp = 1;
		const before = h.coins;
		for (let i = 0; i < 30 && e.alive; i++) g.step(inputs("p1", { ax: e.x, ay: e.y, fire: true }));
		expect(e.alive).toBe(false);
		for (let i = 0; i < 30; i++) g.step(inputs("p1"));
		expect(h.coins - before).toBe(ENEMY[e.kind].coins);
	});

	it("a player who does nothing loses", () => {
		expect(play(3, false).phase).toBe("lost");
	});

	it("a simple bot that builds and shoots gets well into the match", () => {
		expect(play(3, true).wave).toBeGreaterThanOrEqual(Math.min(4, WAVES));
	});

	it("players vote on the route at a junction", () => {
		const g = new Game(2);
		const h = g.addPlayer("p1", "One");
		g.step(inputs("p1", { cmds: [{ t: "ready" }] }));
		g.step(inputs("p1"));
		while (g.phase === "wave") { g.step(inputs("p1")); for (const e of g.enemies) e.alive = false; }
		expect(g.phase).toBe("build");
		expect(g.routeOptions.length).toBe(2);
		const wanted = g.routeOptions[1];
		g.step(inputs("p1", { cmds: [{ t: "route", pick: 1 }] }));
		expect(h.vote).toBe(1);
		g.step(inputs("p1", { cmds: [{ t: "ready" }] }));
		g.step(inputs("p1"));
		expect(g.route).toBe(wanted);
	});
});

describe("the swarm adapts", () => {
	it("hardens against the damage that hurt it most", () => {
		const g = new Game(4);
		g.addPlayer("p1", "One");
		g.step(inputs("p1", { cmds: [{ t: "ready" }] }));
		g.step(inputs("p1"));
		// burn everything with a flamer on every pad until the wave ends
		g.pads.forEach((_, i) => (g.towers[i] = { pad: i, kind: "flamer", lvl: 2, cd: 0, aim: 0, firing: false, manned: false, spent: 0, owner: "p1" }));
		for (let i = 0; i < 30 * 120 && g.phase === "wave"; i++) {
			for (const e of g.enemies) { e.x = g.padPos(0).x + 3; e.y = 2.5; }
			g.step(inputs("p1"));
		}
		expect(g.resist.fire).toBeCloseTo(ADAPT.step, 5);
		expect(g.resist.kinetic).toBe(0);
	});
});

describe("combos", () => {
	it("fire on a frozen enemy bursts into steam", () => {
		const g = new Game(5);
		g.addPlayer("p1", "One");
		g.step(inputs("p1", { cmds: [{ t: "ready" }] }));
		g.step(inputs("p1"));
		while (g.enemies.length < 3) g.step(inputs("p1"));
		g.towers[0] = { pad: 0, kind: "frost", lvl: 0, cd: 0, aim: 0, firing: false, manned: false, spent: 0, owner: "p1" };
		g.towers[1] = { pad: 1, kind: "flamer", lvl: 0, cd: 0, aim: 0, firing: false, manned: false, spent: 0, owner: "p1" };
		let steamed = false;
		for (let i = 0; i < 60 && !steamed; i++) {
			for (const e of g.enemies) { e.x = g.padPos(0).x - 1.5; e.y = 3; e.hp = 1e6; }
			g.step(inputs("p1"));
			steamed = g.events.some((ev) => ev.t === "steam");
		}
		expect(steamed).toBe(true);
	});

	it("two heroes' strikes landing together set off a twin strike", () => {
		const g = new Game(6);
		const a = g.addPlayer("a", "A"), b = g.addPlayer("b", "B");
		a.ult = b.ult = 1;
		const tx = g.trainX, ty = 20;
		g.step(new Map([["a", { ...idleInput(), ult: true, ax: tx, ay: ty }], ["b", { ...idleInput(), ult: true, ax: tx + 3, ay: ty }]]));
		let twin = false;
		for (let i = 0; i < 60 && !twin; i++) { g.step(new Map()); twin = g.events.some((ev) => ev.t === "twin"); }
		expect(twin).toBe(true);
	});

	it("a kill streak pays out bonus coins", () => {
		const g = new Game(7);
		const h = g.addPlayer("p1", "One");
		g.step(inputs("p1", { cmds: [{ t: "ready" }] }));
		g.step(inputs("p1"));
		h.streak = COMBO.streaks[0].at - 1;
		h.lastKill = g.t;
		while (!g.enemies.length) { h.lastKill = g.t; g.step(inputs("p1")); }
		const e = g.enemies[0];
		h.y = 8;
		e.x = h.x + 3; e.y = h.y; e.hp = 1;
		const before = h.coins;
		let streak = false;
		for (let i = 0; i < 20 && !streak; i++) { g.step(inputs("p1", { ax: e.x, ay: e.y, fire: true })); streak = g.events.some((ev) => ev.t === "streak"); }
		expect(streak).toBe(true);
		expect(h.coins - before).toBeGreaterThanOrEqual(COMBO.streaks[0].coins);
	});
});

describe("weapons", () => {
	it("the gun upgrades one level at a time for coins", () => {
		const g = new Game(8);
		const h = g.addPlayer("p1", "One");
		h.coins = GUN[1].cost - 1;
		g.step(inputs("p1", { cmds: [{ t: "gun" }] }));
		expect(h.gun).toBe(0);
		h.coins = GUN[1].cost + GUN[2].cost;
		g.step(inputs("p1", { cmds: [{ t: "gun" }] }));
		g.step(inputs("p1", { cmds: [{ t: "gun" }] }));
		expect(h.gun).toBe(2);
		expect(h.coins).toBe(0);
		// a twin rifle fires two bullets per shot
		g.step(inputs("p1", { fire: true, ax: h.x, ay: h.y + 10 }));
		expect(g.bullets.length).toBe(2);
	});

	it("piercing bullets go through enemies in a row", () => {
		const g = new Game(9);
		const h = g.addPlayer("p1", "One");
		h.gun = GUN.findIndex((x) => x.pierce >= 2);
		g.step(inputs("p1", { cmds: [{ t: "ready" }] }));
		g.step(inputs("p1"));
		while (g.enemies.length < 3) g.step(inputs("p1"));
		h.y = 10;
		const row = g.enemies.slice(0, 3);
		row.forEach((e, i) => { e.x = h.x + 4 + i * 2; e.y = h.y; e.hp = 1e6; e.maxHp = 1e6; });
		for (let i = 0; i < 6; i++) {
			row.forEach((e, k) => { e.x = h.x + 4 + k * 2; e.y = h.y; });
			g.step(inputs("p1", { fire: true, ax: h.x + 20, ay: h.y }));
		}
		for (const e of row) expect(e.hp).toBeLessThan(1e6);
	});

	it("a ballista bolt hits every enemy on its line and cracks armour", () => {
		const g = new Game(10);
		g.addPlayer("p1", "One");
		g.step(inputs("p1", { cmds: [{ t: "ready" }] }));
		g.step(inputs("p1"));
		while (g.enemies.length < 3) g.step(inputs("p1"));
		g.towers[0] = { pad: 0, kind: "ballista", lvl: 0, cd: 0, aim: 0, firing: false, manned: false, spent: 0, owner: "p1" };
		const p = g.padPos(0);
		const row = g.enemies.slice(0, 3);
		row.forEach((e, i) => { e.x = p.x; e.y = 6 + i * 3; e.hp = 1e6; e.maxHp = 1e6; });
		row[2].kind = "brute";
		g.step(inputs("p1"));
		expect(g.events.some((ev) => ev.t === "bolt")).toBe(true);
		for (const e of row) expect(e.hp).toBeLessThan(1e6);
		expect(1e6 - row[2].hp).toBeCloseTo(BALLISTA.dmg[0] * BALLISTA.armour, 0);
	});
});

describe("the front of the train", () => {
	it("has a pad on the engine for a tower", () => {
		const g = new Game(11);
		const h = g.addPlayer("p1", "One");
		const nose = g.pads.findIndex((p) => p.car === 0);
		expect(nose).toBeGreaterThanOrEqual(0);
		expect(g.padPos(nose).x).toBeGreaterThan(g.trainX);
		h.x = g.padPos(nose).x; h.y = 0;
		g.step(inputs("p1", { cmds: [{ t: "build", pad: nose, kind: "blaster" }] }));
		expect(g.towers[nose]?.kind).toBe("blaster");
	});

	it("the plough hurts what it shoves", () => {
		const g = new Game(12);
		g.addPlayer("p1", "One");
		g.step(inputs("p1", { cmds: [{ t: "ready" }] }));
		g.step(inputs("p1"));
		while (!g.enemies.length) g.step(inputs("p1"));
		const e = g.enemies[0];
		e.hp = e.maxHp = 1e6;
		for (let i = 0; i < 30; i++) {
			e.x = g.trainX + g.cars[0].len / 2 + e.r - 0.2; e.y = 0;
			g.step(inputs("p1"));
		}
		expect(e.hp).toBeLessThan(1e6);
	});
});

describe("coins", () => {
	it("bigger enemies drop fewer, bigger coins", () => {
		const g = new Game(13);
		g.addPlayer("p1", "One");
		g.step(inputs("p1", { cmds: [{ t: "ready" }] }));
		g.step(inputs("p1"));
		while (!g.enemies.length) g.step(inputs("p1"));
		const e = g.enemies[0];
		e.kind = "brood";
		e.hp = 1;
		e.x = g.trainX; e.y = 30;
		const before = g.coins.length;
		g.strikes.push({ id: 999, x: e.x, y: e.y, at: g.t, owner: "p1" });
		g.step(inputs("p1"));
		const dropped = g.coins.slice(before);
		expect(dropped.reduce((s, c) => s + c.v, 0)).toBe(ENEMY.brood.coins);
		expect(dropped.length).toBeLessThanOrEqual(5);
		expect(Math.min(...dropped.map((c) => c.v))).toBeGreaterThanOrEqual(10);
	});
});

// clears the current wave at once, as if the team killed everything
function clearWave(g: Game) {
	while (g.phase === "wave") {
		for (const e of g.enemies) e.hp = 0, e.alive = false;
		g.enemies.length = 0;
		g.step(new Map());
	}
}
function startWave(g: Game, id = "p1") {
	g.step(inputs(id, { cmds: [{ t: "ready" }] }));
	g.step(inputs(id));
}

describe("dash, speed lever and calling waves", () => {
	it("a dash moves fast and can't be hurt", () => {
		const g = new Game(20);
		const h = g.addPlayer("p1", "One");
		h.y = 10;
		const x0 = h.x;
		g.step(inputs("p1", { mx: 1, dash: true }));
		const hp = h.hp;
		(g as unknown as { hurtHero(h: unknown, d: number): void }).hurtHero(h, 50);
		expect(h.hp).toBe(hp);
		for (let i = 0; i < 5; i++) g.step(inputs("p1", { mx: 1 }));
		expect(h.x - x0).toBeGreaterThan(HERO.dashSpeed * HERO.dashTime * 0.8);
		expect(h.dashCd).toBeGreaterThan(0);
	});

	it("the speed lever on the engine changes how fast the train goes", () => {
		const g = new Game(21);
		const h = g.addPlayer("p1", "One");
		h.y = 10;
		g.step(inputs("p1", { cmds: [{ t: "throttle", level: 2 }] }));
		expect(g.throttle).toBe(1);
		h.x = g.trainX + 2; h.y = 0;
		g.step(inputs("p1", { cmds: [{ t: "throttle", level: 2 }] }));
		expect(g.throttle).toBe(2);
		const x0 = g.trainX;
		g.step(inputs("p1"));
		expect(g.trainX - x0).toBeCloseTo(TRAIN.speed * THROTTLE[2] / 30, 5);
	});

	it("the next wave can be called early for a bonus, stacking the swarms", () => {
		const g = new Game(22);
		const h = g.addPlayer("p1", "One");
		startWave(g);
		g.step(inputs("p1", { cmds: [{ t: "early" }] }));
		expect(g.wave).toBe(1); // not while the wave is still arriving
		while (!g.canCallEarly()) g.step(inputs("p1"));
		const coins = h.coins, alive = g.enemies.length;
		g.step(inputs("p1", { cmds: [{ t: "early" }] }));
		expect(g.wave).toBe(2);
		expect(h.coins).toBeGreaterThanOrEqual(coins + EARLY_BONUS(1));
		expect(g.enemies.length).toBeGreaterThan(0);
		expect(g.remaining).toBeGreaterThan(alive);
		expect(h.offer.length).toBe(3);
	});
});

describe("upgrade cards and stats", () => {
	it("each wave cleared deals three cards; picking one changes your stats", () => {
		const g = new Game(23);
		const h = g.addPlayer("p1", "One");
		startWave(g);
		clearWave(g);
		expect(h.offer.length).toBe(3);
		h.offer = ["power", "rapid", "boots"];
		const before = g.heroStats(h).dmg;
		g.step(inputs("p1", { cmds: [{ t: "perk", pick: 0 }] }));
		expect(h.offer.length).toBe(0);
		expect(g.heroStats(h).dmg).toBeCloseTo(before * 1.25, 5);
	});

	it("crits hit harder and are reported", () => {
		const g = new Game(24);
		const h = g.addPlayer("p1", "One");
		h.perks.crit = 3;
		h.y = 8;
		startWave(g);
		while (!g.enemies.length) g.step(inputs("p1"));
		const e = g.enemies[0];
		e.hp = e.maxHp = 1e6;
		let crit = false;
		for (let i = 0; i < 90 && !crit; i++) {
			e.x = h.x + 3; e.y = h.y;
			g.step(inputs("p1", { fire: true, ax: e.x, ay: e.y }));
			crit = g.events.some((ev) => ev.t === "crit");
		}
		expect(crit).toBe(true);
	});
});

describe("crates, wagons, bosses", () => {
	it("walking into a crate opens it", () => {
		const g = new Game(25);
		const h = g.addPlayer("p1", "One");
		while (!g.crates.length) g.step(inputs("p1"));
		const c = g.crates[0];
		h.x = c.x; h.y = c.y;
		g.step(inputs("p1"));
		expect(g.crates.includes(c)).toBe(false);
		expect(g.events.some((ev) => ev.t === "crate")).toBe(true);
	});

	it("taking a Depot couples a new wagon with pads", () => {
		const g = new Game(26);
		g.addPlayer("p1", "One");
		for (let w = 0; w < 2; w++) { startWave(g); clearWave(g); }
		const depot = g.routeOptions.findIndex((r) => r.wagon);
		expect(depot).toBeGreaterThanOrEqual(0);
		const cars = g.cars.length, pads = g.pads.length;
		g.step(inputs("p1", { cmds: [{ t: "route", pick: depot }, { t: "ready" }] }));
		g.step(inputs("p1"));
		expect(g.cars.length).toBe(cars + 1);
		expect(g.pads.length).toBeGreaterThan(pads);
		expect(g.towers.length).toBe(g.pads.length);
	});

	it("the Sandworm comes from behind and bites the last wagon", () => {
		const g = new Game(27);
		g.addPlayer("p1", "One");
		g.wave = 6;
		startWave(g);
		let worm = g.enemies.find((e) => e.kind === "worm");
		for (let i = 0; i < 30 * 20 && !worm; i++) { g.step(inputs("p1")); worm = g.enemies.find((e) => e.kind === "worm"); }
		expect(worm).toBeTruthy();
		const last = g.cars[g.cars.length - 1];
		expect(worm!.x).toBeLessThan(g.trainX + last.off);
		const hp = last.hp;
		for (let i = 0; i < 30 * 40 && last.hp === hp; i++) g.step(inputs("p1"));
		expect(last.hp).toBeLessThan(hp);
	});

	it("the train is fully restored after a boss wave", () => {
		const g = new Game(28);
		g.addPlayer("p1", "One");
		g.wave = 4;
		startWave(g);
		g.cars[1].hp = 0; g.cars[1].alive = false; g.loco.hp = 100;
		clearWave(g);
		expect(g.cars.every((c) => c.alive && c.hp === c.maxHp)).toBe(true);
	});
});
