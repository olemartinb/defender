// What a hero can do where they stand: build, upgrade, sell or repair. The host screen
// and the phone controllers both show these buttons.
import type { Command, Game, Hero } from "../sim/game";
import { GUN, REPAIR_COST, SELL_REFUND, TOWER, type TowerKind } from "../sim/tuning";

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
	const car = game.nearestDamagedCar(h.x, h.y);
	if (car) {
		const what = car.kind === "loco" ? "engine" : "wagon";
		out.push({ cls: "fix", label: car.alive ? `Repair ${what}` : `Rebuild ${what}`, sub: `${Math.round((Math.max(0, car.hp) / car.maxHp) * 100)}%`, cost: REPAIR_COST, key: "R", cmd: { t: "repair" } });
	}
	return out;
}

// the next gun upgrade, if there is one
export function gunOffer(h: Hero) {
	const next = GUN[h.gun + 1];
	return next ? { name: next.name, cost: next.cost, ok: h.coins >= next.cost } : null;
}

// ---------- the phone link ----------
// Phones talk to the host screen through a relay room on the server.
// pad -> host: PadMsg; host -> pad: HostMsg.

export type PadMsg =
	| { t: "i"; mx: number; my: number; dx: number; dy: number; aim: boolean } // sticks; dy is up
	| { t: "g" } // grenade
	| { t: "u" } // strike
	| { t: "c"; c: Command }
	| { t: "start" };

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
	gunNext: { name: string; cost: number; ok: boolean } | null;
	u: number; // strike charge 0..1
	btns: { label: string; sub: string; cost?: number; ok: boolean; cmd: Command; cls: string }[];
	routes: { name: string; blurb: string; votes: number }[];
	vote: number;
	behind: boolean;
	end: string;
}

export type HostMsg = PadStatus | { t: "buzz"; ms: number; text?: string } | { t: "full" };

export function roomUrl(code: string, role: "host" | "pad", id = "", name = "") {
	const proto = location.protocol === "https:" ? "wss" : "ws";
	return `${proto}://${location.host}/room/${code}?role=${role}&id=${encodeURIComponent(id)}&name=${encodeURIComponent(name)}`;
}
