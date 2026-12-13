import { Game, idleInput, type PlayerInput } from "../src/sim/game";
import { TOWER } from "../src/sim/tuning";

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
