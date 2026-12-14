// What a hero can do where they stand: build, upgrade, sell or repair. The host screen
// and the phone controllers both show these buttons.
import type { Command, Game, Hero } from "../sim/game";
import { carDist } from "../sim/train";
import { EARLY_BONUS, GUN, HERO, PERKS, REPAIR_COST, SELL_REFUND, THROTTLE_NAME, TOWER, type TowerKind } from "../sim/tuning";

export const KINDS: TowerKind[] = ["blaster", "flamer", "frost", "ballista"];
export const LABEL: Record<TowerKind, string> = { blaster: "Blaster", flamer: "Flamer", frost: "Frost", ballista: "Ballista" };
export const BLURB: Record<TowerKind, string> = { blaster: "long range", flamer: "burns crowds", frost: "slows", ballista: "pierces, cracks armour" };

export interface Btn {
	cls: string;
	label: string;
	sub: string;
	cost?: number;
	key: string;
	cmd: Command;
}

export function contextButtons(game: Game, h: Hero): Btn[] {
	if (!h.alive || game.phase === "won" || game.phase === "lost") return [];
	const out: Btn[] = [];
	const pad = game.nearestPad(h.x, h.y);
	const tw = pad >= 0 ? game.towers[pad] : null;
	if (pad >= 0 && game.padUsable(pad)) {
		if (!tw) {
			KINDS.forEach((k, i) => out.push({ cls: `t-${k}`, label: LABEL[k], sub: BLURB[k], cost: TOWER[k].cost[0], key: String(i + 1), cmd: { t: "build", pad, kind: k } }));
		} else {
			if (tw.lvl < 2) out.push({ cls: `t-${tw.kind}`, label: `Upgrade ${LABEL[tw.kind]}`, sub: `level ${tw.lvl + 2}`, cost: TOWER[tw.kind].cost[tw.lvl + 1], key: "U", cmd: { t: "upgrade", pad } });
			out.push({ cls: "", label: "Sell", sub: `+${Math.floor(tw.spent * SELL_REFUND)}`, key: "X", cmd: { t: "sell", pad } });
		}
	}
	// the speed lever in the engine's cab
	if (carDist(game.loco, game.trainX, h.x, h.y) <= HERO.repairReach) {
		const next = (game.throttle + 1) % THROTTLE_NAME.length;
		out.push({ cls: "lever", label: `Speed: ${THROTTLE_NAME[game.throttle]}`, sub: `to ${THROTTLE_NAME[next]}`, key: "T", cmd: { t: "throttle", level: next } });
	}
	const car = game.nearestDamagedCar(h.x, h.y);
	if (car) {
		const what = car.kind === "loco" ? "engine" : "wagon";
		out.push({ cls: "fix", label: car.alive ? `Repair ${what}` : `Rebuild ${what}`, sub: `${Math.round((Math.max(0, car.hp) / car.maxHp) * 100)}%`, cost: REPAIR_COST, key: "R", cmd: { t: "repair" } });
	}
	return out;
}

// the next gun upgrade, if there is one
export function gunOffer(game: Game, h: Hero) {
	const cost = game.gunCost(h);
	return cost === null ? null : { name: GUN[h.gun + 1].name, cost, ok: h.coins >= cost };
}

export function cards(h: Hero) {
	return h.offer.map((id) => {
		const p = PERKS.find((p) => p.id === id)!;
		const have = h.perks[id] ?? 0;
		return { name: p.name, text: p.text, level: have ? `${have + 1}/${p.max}` : "" };
	});
}

export function earlyOffer(game: Game) {
	return game.canCallEarly() ? { bonus: EARLY_BONUS(game.wave), next: game.wave + 1 } : null;
}

// a short line of a hero's numbers
export function statLine(game: Game, h: Hero) {
	const s = game.heroStats(h);
	const shots = s.shots > 1 ? `x${s.shots} ` : "";
	return `DMG ${Math.round(s.dmg)} ${shots}· ${s.rate.toFixed(1)}/s · Crit ${Math.round(s.crit * 100)}% · Speed ${s.speed.toFixed(1)}${s.pierce ? ` · Pierce ${s.pierce}` : ""}`;
}

// ---------- the room link ----------
// The match runs in a room on the server. Phones send sticks and presses and get a
// status back; screens (TVs, PCs) get snapshots and, once they play, send keys and mouse.
// player -> room: PadMsg; room -> phone: HostMsg; room -> screen: Snap (net/snap.ts).

export type PadMsg =
	| { t: "i"; mx: number; my: number; dx: number; dy: number; aim: boolean } // sticks; dy is up
	| { t: "g" } // grenade
	| { t: "u" } // strike
	| { t: "c"; c: Command }
	| { t: "d" } // dash
	| { t: "start" }
	| { t: "join" } // a screen wants a hero
	| { t: "again" } // back to the lobby after a match
	// a PC player's keyboard and mouse for one step: s counts up, aim is a point in the world
	| { t: "p"; s: number; mx: number; my: number; ax: number; ay: number; f: number; a: number; u: number; d: number; c?: Command[] };

export interface PadStatus {
	t: "s";
	slot: number;
	name: string;
	lobby: boolean;
	coins: number;
	hp: number; // 0..1
	alive: boolean;
	back: number; // seconds until respawn
	phase: string;
	wave: number;
	timer: number;
	ready: boolean;
	g: number; // grenade cooldown 0..1 (0 = ready)
	gun: string; // current gun
	d: number; // dash cooldown 0..1
	cards: { name: string; text: string; level: string }[];
	early: { bonus: number; next: number } | null;
	stats: string;
	gunNext: { name: string; cost: number; ok: boolean } | null;
	u: number; // strike charge 0..1
	btns: { label: string; sub: string; cost?: number; ok: boolean; cmd: Command; cls: string }[];
	routes: { name: string; blurb: string; votes: number }[];
	vote: number;
	behind: boolean;
	end: string;
}

export type HostMsg = PadStatus | { t: "buzz"; ms: number; text?: string } | { t: "full" } | { t: "nohost" } | { t: "taken" };

// create: "new" makes a room (refused if the code is taken), "re" rejoins or remakes it
export function roomUrl(code: string, role: "pad" | "view", id: string, name: string, create: "" | "new" | "re" = "") {
	const proto = location.protocol === "https:" ? "wss" : "ws";
	return `${proto}://${location.host}/room/${code}?role=${role}&id=${encodeURIComponent(id)}&name=${encodeURIComponent(name)}${create ? `&create=${create}` : ""}`;
}
