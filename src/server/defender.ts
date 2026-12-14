// Defender inside a room: the server runs the match 30 times a second, sends every screen
// a snapshot about 15 times a second and every phone a short status about 8 times a second.
import { Game, idleInput, type Command, type GameEvent, type PlayerInput } from "../sim/game";
import { trainSpan } from "../sim/train";
import { DT, GUN, HERO, WAVES } from "../sim/tuning";
import { cards, contextButtons, earlyOffer, gunOffer, statLine, type PadMsg, type PadStatus } from "../client/context";
import { SNAP_MS, encodeSnap, netEvents } from "../net/snap";
import type { Card } from "../net/party";
import type { Ctx, GameDef, GameServer, Member } from "./room";

export const MAX_PLAYERS = 6;
const GONE_MS = 30000; // a player away this long loses their hero
const STATUS_MS = 120;
const OVER_MS = 1000;

interface Step {
	s: number;
	mx: number;
	my: number;
	ax: number;
	ay: number;
	fire: boolean;
	ability: boolean;
	ult: boolean;
	dash: boolean;
	cmds: Command[];
}

// one player's input
interface Ctl {
	// a phone's sticks and presses
	mx: number;
	my: number;
	dx: number;
	dy: number;
	aim: boolean;
	grenade: boolean;
	ult: boolean;
	dash: boolean;
	cmds: Command[];
	// a screen's keyboard and mouse, one step at a time
	steps: Step[];
	last: Step | null;
	ack: number;
	hp: number; // last health sent to the phone, for the buzz
}

const ctl = (): Ctl => ({ mx: 0, my: 0, dx: 0, dy: 0, aim: false, grenade: false, ult: false, dash: false, cmds: [], steps: [], last: null, ack: 0, hp: 1 });

export const DEFENDER: GameDef = {
	id: "defender",
	name: "Defender",
	blurb: "Co-op: guard the train through 10 waves of the Swarm",
	min: 1,
	max: MAX_PLAYERS,
	make: (ctx, now) => new DefenderGame(ctx, now),
};

export class DefenderGame implements GameServer {
	game: Game;
	id: string;
	private ctls = new Map<string, Ctl>();
	private acc = 0;
	private last = -1;
	private lastSnap = -1e9;
	private lastStatus = -1e9;
	private lastOver = -1e9;
	private events: GameEvent[] = [];

	constructor(private ctx: Ctx, now: number) {
		this.game = new Game((ctx.rand() * 2 ** 31) | 0);
		this.id = Math.floor(ctx.rand() * 36 ** 6).toString(36);
		const players = ctx.members().filter((m) => m.connected && m.plays).sort((a, b) => a.slot - b.slot);
		for (const m of players) this.join(m, now);
	}

	get over() {
		return this.game.phase === "won" || this.game.phase === "lost";
	}

	join(m: Member, _now: number) {
		if (!m.plays) return;
		if (!this.ctls.has(m.id)) this.ctls.set(m.id, ctl());
		const c = this.ctls.get(m.id)!;
		c.steps = [];
		c.last = null;
		if (this.game.heroes.some((h) => h.id === m.id) || this.over) return;
		if (this.game.heroes.length >= MAX_PLAYERS) { this.ctx.send(m.id, { t: "full" }); return; }
		this.game.addPlayer(m.id, m.name);
		this.lastSnap = -1e9; // a snapshot straight away for the newcomer
	}

	leave(m: Member, _now: number) {
		const c = this.ctls.get(m.id);
		if (!c) return;
		c.mx = c.my = 0;
		c.aim = false;
		c.steps = [];
		c.last = null;
	}

	message(m: Member, msg: { t: string; [k: string]: unknown }, _now: number) {
		const p = this.ctls.get(m.id);
		if (!p) return;
		const t = msg as unknown as PadMsg;
		switch (t.t) {
			case "i":
				p.mx = clamp(t.mx); p.my = clamp(t.my); p.dx = clamp(t.dx); p.dy = clamp(t.dy); p.aim = !!t.aim;
				break;
			case "g": p.grenade = true; break;
			case "u": p.ult = true; break;
			case "d": p.dash = true; break;
			case "c":
				if (t.c && typeof t.c === "object" && p.cmds.length < 8) p.cmds.push(t.c);
				break;
			case "p": {
				if (typeof t.s !== "number") return;
				p.steps.push({
					s: t.s, mx: clamp(t.mx), my: clamp(t.my), ax: num(t.ax), ay: num(t.ay), fire: !!t.f, ability: !!t.a, ult: !!t.u, dash: !!t.d,
					cmds: Array.isArray(t.c) ? t.c.filter((c) => c && typeof c === "object").slice(0, 4) : [],
				});
				// a long backlog (a stalled tab, a slow link): fold the oldest into the next
				while (p.steps.length > 8) {
					const old = p.steps.shift()!, next = p.steps[0];
					next.ability ||= old.ability; next.ult ||= old.ult; next.dash ||= old.dash;
					next.cmds = old.cmds.concat(next.cmds).slice(0, 8);
				}
				break;
			}
		}
	}

	tick(now: number) {
		const dt = this.last < 0 ? 0 : Math.min(0.25, (now - this.last) / 1000);
		this.last = now;
		if (!this.over) {
			this.acc += dt;
			let steps = 0;
			while (this.acc >= DT && steps < 8) {
				this.step(now);
				this.acc -= DT;
				steps++;
			}
			if (steps === 8) this.acc = 0;
		}
		if (now - this.lastSnap >= SNAP_MS) this.snapshot(now);
		if (now - this.lastStatus >= STATUS_MS) this.statuses(now);
		if (this.over && now - this.lastOver >= OVER_MS) this.overCards(now);
	}

	private step(now: number) {
		const g = this.game;
		const members = new Map(this.ctx.members().map((m) => [m.id, m]));
		const inputs = new Map<string, PlayerInput>();
		for (const h of [...g.heroes]) {
			const m = members.get(h.id);
			const p = this.ctls.get(h.id);
			if (!m || !p || (!m.connected && now - m.goneAt > GONE_MS)) {
				g.removePlayer(h.id);
				continue;
			}
			inputs.set(h.id, m.phone ? this.phoneInput(h.id, p) : this.screenInput(p));
		}
		g.step(inputs);
		netEvents(g.events, this.events);
		this.buzz(g.events);
	}

	private phoneInput(id: string, p: Ctl): PlayerInput {
		const h = this.game.heroes.find((h) => h.id === id)!;
		const inp: PlayerInput = { mx: p.mx, my: p.my, ax: h.x + Math.cos(h.aim) * 8, ay: h.y + Math.sin(h.aim) * 8, fire: false, ability: p.grenade, ult: p.ult, dash: p.dash, cmds: p.cmds };
		if (p.aim && Math.hypot(p.dx, p.dy) > 0.25) {
			inp.ax = h.x + p.dx * 12;
			inp.ay = h.y + p.dy * 12;
			inp.fire = true;
		} else {
			// thumbs off the aim zone: aim and fire at the nearest enemy in range
			let best = HERO.range - 3;
			for (const e of this.game.enemies) {
				const d = Math.hypot(e.x - h.x, e.y - h.y) - e.r;
				if (d < best) { best = d; inp.ax = e.x; inp.ay = e.y; inp.fire = true; }
			}
		}
		p.grenade = p.ult = p.dash = false;
		p.cmds = [];
		return inp;
	}

	private screenInput(p: Ctl): PlayerInput {
		const st = p.steps.shift();
		if (st) { p.last = st; p.ack = st.s; }
		// nothing new arrived in time: keep running and aiming the same way
		const s = st ?? (p.last ? { ...p.last, ability: false, ult: false, dash: false, cmds: [] } : null);
		if (!s) return idleInput();
		return { mx: s.mx, my: s.my, ax: s.ax, ay: s.ay, fire: s.fire, ability: s.ability, ult: s.ult, dash: s.dash, cmds: s.cmds };
	}

	// phones feel the big moments
	private buzz(events: GameEvent[]) {
		const phone = (id: string) => this.ctx.members().find((m) => m.id === id)?.phone;
		for (const ev of events) {
			if (ev.t === "gun" && phone(ev.id)) this.ctx.send(ev.id, { t: "buzz", ms: 80, text: ev.name });
			else if (ev.t === "denied" && phone(ev.id)) this.ctx.send(ev.id, { t: "buzz", ms: 60, text: ev.why });
			else if (ev.t === "streak" && phone(ev.id)) this.ctx.send(ev.id, { t: "buzz", ms: 120, text: `${ev.name}! +${ev.coins}` });
			else if (ev.t === "heroDown" && phone(ev.id)) this.ctx.send(ev.id, { t: "buzz", ms: 400, text: "You're down" });
			else if (ev.t === "crate" && phone(ev.hero)) {
				const text = { coins: "Crate: coins!", gun: "Crate: gun upgrade!", strike: "Crate: strike ready!", repair: "Crate: train repaired!" }[ev.loot];
				this.ctx.send(ev.hero, { t: "buzz", ms: 60, text });
			}
		}
	}

	private snapshot(now: number) {
		this.lastSnap = now;
		let screens = false;
		const acks = new Map<string, number>();
		const pcs: string[] = [];
		for (const m of this.ctx.members()) {
			if (m.phone) continue;
			if (m.connected) screens = true;
			acks.set(m.id, this.ctls.get(m.id)?.ack ?? 0);
			pcs.push(m.id);
		}
		if (!screens) { this.events = []; return; }
		this.ctx.raw("@view", encodeSnap(this.game, { m: this.id, running: !this.over, lobby: false, pcs, acks }, this.events));
		this.events = [];
	}

	private statuses(now: number) {
		this.lastStatus = now;
		const g = this.game;
		const running = !this.over;
		if (!running) return;
		const tail = g.trainX + trainSpan(g.cars).back;
		for (const m of this.ctx.members()) {
			const p = this.ctls.get(m.id);
			if (!m.phone || !m.connected || !p) continue;
			const h = g.heroes.find((h) => h.id === m.id);
			if (!h) continue;
			const st: PadStatus = {
				t: "s", slot: h.slot, name: h.name, lobby: false, coins: h.coins, hp: h.hp / HERO.hp, alive: h.alive,
				back: Math.max(0, Math.ceil(h.respawnAt - g.t)), phase: g.phase, wave: g.wave, timer: Math.ceil(g.timer), ready: h.ready,
				g: h.grenadeCd / HERO.grenadeCd, u: h.ult, gun: GUN[h.gun].name, gunNext: running ? gunOffer(g, h) : null,
				d: h.dashCd / g.heroStats(h).dashCd, cards: cards(h), early: running ? earlyOffer(g) : null, stats: statLine(g, h),
				btns: running ? contextButtons(g, h).map((b) => ({ label: b.label, sub: b.sub, cost: b.cost, ok: b.cost === undefined || h.coins >= b.cost, cmd: b.cmd, cls: b.cls })) : [],
				routes: running && g.phase === "build" ? g.routeOptions.map((r, i) => ({ name: r.name, blurb: r.blurb, votes: g.heroes.filter((x) => x.vote === i).length })) : [],
				vote: h.vote,
				behind: running && h.alive && h.x < tail - 10,
				end: g.phase === "won" ? "won" : g.phase === "lost" ? "lost" : "",
			};
			this.ctx.send(m.id, st);
			if (st.hp < p.hp - 0.04 && h.alive) this.ctx.send(m.id, { t: "buzz", ms: 40 });
			p.hp = st.hp;
		}
	}

	// after the match, the phones offer another go
	private overCards(now: number) {
		this.lastOver = now;
		const g = this.game;
		const won = g.phase === "won";
		const card: Card = {
			t: "card",
			title: won ? "You reached Haven!" : "The train is lost",
			text: won ? `All ${WAVES} waves survived` : `You made it to wave ${g.wave} of ${WAVES}`,
			choices: [{ id: "again", label: "Play again" }, { id: "lobby", label: "Pick another game" }],
		};
		for (const m of this.ctx.members()) if (m.phone && m.connected) this.ctx.send(m.id, card);
	}
}

const num = (v: unknown) => (typeof v === "number" && isFinite(v) ? Math.max(-1e6, Math.min(1e6, v)) : 0);
const clamp = (v: unknown) => (typeof v === "number" && isFinite(v) ? Math.max(-1, Math.min(1, v)) : 0);
