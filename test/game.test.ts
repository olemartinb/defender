import { describe, expect, it } from "vitest";
import { Game, idleInput, type PlayerInput } from "../src/sim/game";
import { N, PADS, cellAt, cellX, cellY } from "../src/sim/map";
import { ENEMY, START_COINS, TOWER, WAVES } from "../src/sim/tuning";

const inputs = (id: string, inp: Partial<PlayerInput> = {}) => new Map([[id, { ...idleInput(), ...inp }]]);

// a simple stand-in player: builds blasters on the nearest free pads and shoots the nearest enemy
function botInput(g: Game, id: string): PlayerInput {
	const h = g.heroes.find((x) => x.id === id)!;
	const inp = idleInput();
	const free = PADS.map((p, i) => ({ p, i })).filter(({ i }) => !g.towers[i]);
	if (free.length && h.coins >= TOWER.blaster.cost[0]) {
		free.sort((a, b) => Math.hypot(a.p.x - h.x, a.p.y - h.y) - Math.hypot(b.p.x - h.x, b.p.y - h.y));
		const { p, i } = free[0];
		const d = Math.hypot(p.x - h.x, p.y - h.y);
		if (d < 2) inp.cmds.push({ t: "build", pad: i, kind: i % 3 === 0 ? "flamer" : "blaster" });
		else { inp.mx = (p.x - h.x) / d; inp.my = (p.y - h.y) / d; }
	}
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

describe("map and routes", () => {
	it("every open cell on the edge has a route that ends at the Core or at a structure", () => {
		const g = new Game(1);
		g.step(inputs("x"));
		for (const start of [cellAt(-48, -48), cellAt(48, 0), cellAt(0, 48), cellAt(-48, 20)]) {
			let c = start, steps = 0;
			while (g.field.next[c] >= 0 && steps < N * 4) { c = g.field.next[c]; steps++; }
			expect(steps).toBeLessThan(N * 4);
			expect(Math.hypot(cellX(c), cellY(c))).toBeLessThan(4);
		}
	});

	it("routes prefer gates over walls", () => {
		const g = new Game(1);
		g.step(inputs("x"));
		// walk from the middle of the south edge: the route should pass through the south gate (x near 0)
		let c = cellAt(0.5, -48);
		const xs: number[] = [];
		while (g.field.next[c] >= 0) { c = g.field.next[c]; if (Math.abs(cellY(c) + 15.5) < 0.6) xs.push(cellX(c)); }
		expect(xs.length).toBeGreaterThan(0);
		expect(Math.abs(xs[0])).toBeLessThan(3);
	});
});

describe("match rules", () => {
	it("replays exactly from the same seed and inputs", () => {
		const a = play(7, true, 30 * 60);
		const b = play(7, true, 30 * 60);
		expect(a.enemies.map((e) => [e.x, e.y, e.hp])).toEqual(b.enemies.map((e) => [e.x, e.y, e.hp]));
		expect(a.heroes[0].coins).toBe(b.heroes[0].coins);
		expect(a.core.hp).toBe(b.core.hp);
	});

	it("building needs the hero on the pad and enough coins", () => {
		const g = new Game(1);
		const h = g.addPlayer("p1", "One");
		g.step(inputs("p1", { cmds: [{ t: "build", pad: 0, kind: "blaster" }] }));
		expect(g.towers[0]).toBeNull();
		h.x = PADS[0].x;
		h.y = PADS[0].y;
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
		g.step(inputs("p1", { cmds: [{ t: "ready" }] })); // wave 1 starts
		// park a skitter in front of the hero and shoot it
		const e = g.enemies[0] ?? (() => { for (let i = 0; i < 90 && !g.enemies.length; i++) g.step(inputs("p1")); return g.enemies[0]; })();
		e.x = h.x + 3; e.y = h.y; e.px = e.x; e.py = e.y; e.hp = 1;
		const before = h.coins;
		for (let i = 0; i < 30 && e.alive; i++) g.step(inputs("p1", { ax: e.x, ay: e.y, fire: true }));
		expect(e.alive).toBe(false);
		for (let i = 0; i < 30; i++) g.step(inputs("p1"));
		expect(h.coins - before).toBe(ENEMY[e.kind].coins);
	});

	it("a player who does nothing loses", () => {
		const g = play(3, false);
		expect(g.phase).toBe("lost");
	});

	it("a simple bot that builds and shoots gets well into the match", () => {
		const g = play(3, true);
		expect(g.wave).toBeGreaterThanOrEqual(Math.min(5, WAVES));
	});
});
