// A room on the server: everyone who joined with its code, a lobby where they pick a
// game, and the game being played. Phones are controllers; screens (a TV, a PC) show the
// game and can play too. The room has no network code: the Durable Object in worker/
// feeds it messages and sends out what tick() returns, and the tests drive it directly.
import { HERO_COLORS } from "../client/colors";
import type { Card, Choice, GameInfo, Lang, LobbyView, Member as MemberView } from "../net/party";

export const MAX_MEMBERS = 12; // players and screens together
const GONE_MS = 60000; // away this long during a game: out of the room
const LOBBY_MS = 1000; // the lobby is re-sent this often, in case a message went missing

export interface Member {
	id: string;
	name: string;
	phone: boolean;
	connected: boolean;
	goneAt: number;
	plays: boolean; // phones always; screens once they ask
	slot: number;
}

export const colorOf = (m: { slot: number }) => HERO_COLORS[m.slot % HERO_COLORS.length];

// what a game gets from the room
export interface Ctx {
	send(to: string, msg: object): void; // to a member
	raw(to: string, json: string): void; // to a member, or "@view" for every screen
	members(): Member[];
	lang: Lang;
	rand(): number;
}

export interface GameServer {
	readonly over: boolean;
	join(m: Member, now: number): void; // arrived or came back mid-game, or a screen started playing
	leave(m: Member, now: number): void;
	message(m: Member, msg: { t: string; [k: string]: unknown }, now: number): void;
	tick(now: number): void;
}

export interface GameDef extends GameInfo {
	make(ctx: Ctx, now: number): GameServer;
}

export interface Out {
	to: string; // a member id, or "@view"
	msg: string;
}

export class Room {
	members = new Map<string, Member>();
	game: GameServer | null = null;
	gameId: string;
	lang: Lang = "en";
	private out: Out[] = [];
	private lobbySent = -1e9;
	private lobbyDirty = true;
	private cardSent = new Map<string, string>();
	private ctx: Ctx;

	constructor(readonly games: GameDef[], private rand: () => number = Math.random) {
		this.gameId = games[0].id;
		const room = this;
		this.ctx = {
			send: (to, msg) => this.out.push({ to, msg: JSON.stringify(msg) }),
			raw: (to, json) => this.out.push({ to, msg: json }),
			members: () => [...this.members.values()],
			get lang() { return room.lang; },
			rand: () => this.rand(),
		};
	}

	get connected() {
		let n = 0;
		for (const m of this.members.values()) if (m.connected) n++;
		return n;
	}

	get def() {
		return this.games.find((g) => g.id === this.gameId)!;
	}

	private players() {
		return [...this.members.values()].filter((m) => m.connected && m.plays);
	}

	private freeSlot() {
		const used = new Set([...this.members.values()].filter((m) => m.plays).map((m) => m.slot));
		let s = 0;
		while (used.has(s)) s++;
		return s;
	}

	// false: the room is full
	join(id: string, name: string, phone: boolean, now: number): boolean {
		name = (name || "Player").replace(/[^\p{L}\p{N} _.-]/gu, "").slice(0, 12) || "Player";
		let m = this.members.get(id);
		if (!m) {
			if (this.members.size >= MAX_MEMBERS) return false;
			m = { id, name, phone, connected: true, goneAt: now, plays: phone, slot: -1 };
			this.members.set(id, m);
		}
		m.connected = true;
		m.name = name;
		m.phone = phone;
		if (phone) m.plays = true;
		if (m.plays && m.slot < 0) m.slot = this.freeSlot();
		this.cardSent.delete(id);
		this.lobbyDirty = true;
		this.game?.join(m, now);
		return true;
	}

	leave(id: string, now: number) {
		const m = this.members.get(id);
		if (!m) return;
		m.connected = false;
		m.goneAt = now;
		this.lobbyDirty = true;
		if (this.game) this.game.leave(m, now);
		else this.members.delete(id);
	}

	message(id: string, msg: unknown, now: number) {
		const m = this.members.get(id);
		if (!m || !msg || typeof msg !== "object") return;
		const t = msg as { t: string; id?: unknown; [k: string]: unknown };
		if (t.t === "join") {
			// a screen wants to play
			if (!m.plays) {
				m.plays = true;
				m.slot = this.freeSlot();
				this.lobbyDirty = true;
				this.game?.join(m, now);
			}
			return;
		}
		const pick = t.t === "pick" && typeof t.id === "string" ? t.id : t.t === "start" ? "start" : t.t === "again" ? "again" : null;
		if (!this.game) {
			if (pick === null) return;
			if (pick.startsWith("game:") && this.games.some((g) => g.id === pick.slice(5))) this.gameId = pick.slice(5);
			else if (pick === "lang:en" || pick === "lang:no") this.lang = pick.slice(5) as Lang;
			else if (pick === "start") this.start(now);
			this.lobbyDirty = true;
			return;
		}
		// after a game, anyone can go again or back; a screen can always end the game
		if (pick === "lobby" && (this.game.over || !m.phone)) { this.toLobby(); return; }
		if (pick === "again" && this.game.over) { this.start(now); return; }
		this.game.message(m, t, now);
	}

	private start(now: number) {
		const def = this.def;
		const n = this.players().length;
		if (n < def.min) return;
		this.cardSent.clear();
		this.game = def.make(this.ctx, now);
	}

	private toLobby() {
		this.game = null;
		for (const m of [...this.members.values()]) if (!m.connected) this.members.delete(m.id);
		this.cardSent.clear();
		this.lobbyDirty = true;
	}

	tick(now: number): Out[] {
		if (this.game) {
			this.game.tick(now);
			// long gone: out of the room (the game already let them go)
			for (const m of [...this.members.values()]) if (!m.connected && now - m.goneAt > GONE_MS) this.members.delete(m.id);
		} else if (this.lobbyDirty || now - this.lobbySent >= LOBBY_MS) {
			this.sendLobby(now);
		}
		const out = this.out;
		this.out = [];
		return out;
	}

	private info(): GameInfo[] {
		return this.games.map(({ id, name, blurb, min, max }) => ({ id, name, blurb, min, max }));
	}

	private sendLobby(now: number) {
		const resend = now - this.lobbySent >= LOBBY_MS;
		this.lobbySent = now;
		this.lobbyDirty = false;
		const members: MemberView[] = [...this.members.values()].filter((m) => m.connected).map((m) => ({ id: m.id, name: m.name, color: colorOf(m), phone: m.phone, plays: m.plays }));
		const view: LobbyView = { t: "lobby", members, game: this.gameId, games: this.info(), lang: this.lang };
		this.ctx.raw("@view", JSON.stringify(view));
		const def = this.def;
		const n = this.players().length;
		const choices: Choice[] = this.games.map((g) => ({ id: `game:${g.id}`, label: g.name, sub: g.blurb, on: g.id === def.id }));
		choices.push({ id: this.lang === "en" ? "lang:no" : "lang:en", label: this.lang === "en" ? "Words: English" : "Ord: norsk", sub: "Tap to switch language" });
		choices.push({ id: "start", label: n < def.min ? `Needs ${def.min} players` : `Start ${def.name}`, off: n < def.min });
		for (const m of this.members.values()) {
			if (!m.connected || !m.phone) continue;
			const card: Card = { t: "card", title: "You're in", big: m.name, color: colorOf(m), text: `${n} ${n === 1 ? "player" : "players"} · pick a game, anyone can start`, choices };
			const json = JSON.stringify(card);
			if (!resend && this.cardSent.get(m.id) === json) continue;
			this.cardSent.set(m.id, json);
			this.ctx.raw(m.id, json);
		}
	}
}
