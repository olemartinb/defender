import { describe, it } from "vitest";
import { Game, idleInput, type PlayerInput, type Command } from "../src/sim/game";
import { botInput } from "./bot";
import { TOWER } from "../src/sim/tuning";

function rnd(seed: number) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; }; }

function chaos(g: Game, id: string, r: () => number): PlayerInput {
	const inp = r() < 0.9 ? botInput(g, id) : idleInput();
	if (r() < 0.3) { inp.mx = r() * 2 - 1; inp.my = r() * 2 - 1; }
	inp.dash = r() < 0.05;
	const kinds = Object.keys(TOWER) as any[];
	const pad = Math.floor(r() * (g.pads.length + 2)) - 1;
	const cmds: Command[] = [
		{ t: "build", pad, kind: kinds[Math.floor(r() * kinds.length)] } as any,
		{ t: "upgrade", pad } as any, { t: "sell", pad } as any, { t: "repair" } as any,
		{ t: "gun" } as any, { t: "perk", pick: Math.floor(r() * 4) } as any,
		{ t: "throttle", level: Math.floor(r() * 3) } as any, { t: "early" } as any,
		{ t: "ready" } as any, { t: "route", pick: Math.floor(r() * 2) } as any,
	];
	if (r() < 0.05) inp.cmds.push(cmds[Math.floor(r() * cmds.length)]);
	return inp;
}

function check(g: Game) {
	const bad = (v: number) => !Number.isFinite(v);
	for (const h of g.heroes) if (bad(h.x) || bad(h.y) || bad(h.hp)) throw new Error("hero NaN " + JSON.stringify(h));
	for (const e of g.enemies) if (bad(e.x) || bad(e.y) || bad(e.hp)) throw new Error("enemy NaN " + e.kind);
	if (bad(g.trainX)) throw new Error("trainX NaN");
}

describe("fuzz", () => {
	for (let seed = 1; seed <= 12; seed++) {
		it("survives chaos seed " + seed, () => {
			const r = rnd(seed * 7919);
			const g = new Game(seed);
			const n = 1 + (seed % 4);
			for (let p = 0; p < n; p++) g.addPlayer("p" + p, "P" + p);
			for (let i = 0; i < 30 * 60 * 25 && g.phase !== "won" && g.phase !== "lost"; i++) {
				const m = new Map<string, PlayerInput>();
				for (const h of g.heroes) m.set(h.id, chaos(g, h.id, r));
				if (seed % 5 === 0 && i === 3000) g.removePlayer("p0");
				g.step(m);
				check(g);
			}
		}, 120000);
	}
});
