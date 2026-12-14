// A screen's link to a room (a TV, or a PC player's own screen). The room runs the game:
// in Defender it sends snapshots, which this draws a moment behind, blending between the
// two around that moment, and predicts our own hero from our keys so it moves at once.
// Everything else (the lobby, a word game's stage and our card) goes to onMsg.
import { Game, type Command, type GameEvent, type PlayerInput } from "../sim/game";
import { DT } from "../sim/tuning";
import { mirror, type Snap } from "../net/snap";
import type { Card, LobbyView, Stage } from "../net/party";
import { roomUrl, type HostMsg, type PadMsg } from "./context";

const DELAY = 0.11; // seconds our view runs behind the newest snapshot

export type RoomMsg = Exclude<HostMsg, { t: "s" }> | LobbyView | Stage | Card;

export class RoomLink {
	game = new Game(1);
	online = false;
	ever = false; // got at least one snapshot
	onEvents: (ev: GameEvent[]) => void = () => {};
	onNewMatch: () => void = () => {};
	onMsg: (m: RoomMsg) => void = () => {};
	onState: () => void = () => {};
	private snaps: Snap[] = [];
	private match = "";
	private rt = 0; // the moment being drawn, in match seconds
	private seq = 0;
	private pending: { s: number; mx: number; my: number }[] = [];
	private ws: WebSocket | null = null;
	private closed = false;

	// host: this screen made the room, and remakes it if the server forgot it
	// play: join in as a player straight away
	constructor(readonly code: string, readonly id: string, readonly name: string, readonly host: boolean, private play: boolean) {
		this.connect(host ? "new" : "");
	}

	get latest(): Snap | null {
		return this.snaps[this.snaps.length - 1] ?? null;
	}

	private connect(create: "" | "new" | "re") {
		const ws = new WebSocket(roomUrl(this.code, "view", this.id, this.name, create));
		this.ws = ws;
		ws.onopen = () => {
			this.online = true;
			if (this.play) this.send({ t: "join" });
			this.onState();
		};
		ws.onclose = () => {
			this.online = false;
			this.onState();
			if (!this.closed) setTimeout(() => this.connect(this.host ? "re" : ""), 1200);
		};
		ws.onmessage = (e) => this.receive(String(e.data));
	}

	close() {
		this.closed = true;
		this.ws?.close();
	}

	private receive(raw: string) {
		let m: Snap | RoomMsg;
		try { m = JSON.parse(raw); } catch { return; }
		if (m.t !== "snap") {
			if (m.t === "nohost" || m.t === "taken" || m.t === "full") this.closed = true;
			this.onMsg(m);
			return;
		}
		if (m.m !== this.match) {
			this.match = m.m;
			this.snaps = [];
			this.game = new Game(1);
			this.rt = m.time - DELAY;
			this.pending = [];
			this.ever = true;
			this.snaps.push(m);
			this.onNewMatch();
			return;
		}
		const last = this.latest;
		if (last && m.time <= last.time) {
			// the host's clock stood still (lobby, pause, a hit-stop): keep its events, take the new state
			m.ev = last.ev.concat(m.ev);
			this.snaps[this.snaps.length - 1] = m;
		} else this.snaps.push(m);
		if (this.snaps.length > 40) this.snaps.shift();
	}

	// move the view on and rebuild the game state for this frame
	update(dt: number): boolean {
		const newest = this.latest;
		if (!newest) return false;
		const target = newest.time - DELAY;
		this.rt += dt;
		if (Math.abs(this.rt - target) > 0.6) this.rt = target;
		else this.rt += (target - this.rt) * Math.min(1, dt * 2);
		this.rt = Math.min(this.rt, newest.time);
		const s = this.snaps;
		let i = 0;
		while (i + 1 < s.length && s[i + 1].time <= this.rt) i++;
		const a = s[i], b = s[i + 1] ?? a;
		const f = b === a ? 1 : Math.max(0, Math.min(1, (this.rt - a.time) / (b.time - a.time)));
		mirror(this.game, a, b, f);
		// play each snapshot's events as the view reaches it
		for (const x of s) {
			if (x.time > this.rt) break;
			if (x.ev.length) { const ev = x.ev; x.ev = []; this.onEvents(ev); }
		}
		if (i > 0) s.splice(0, i);
		return true;
	}

	// a screen that starts playing mid-game
	joinIn() {
		this.play = true;
		this.send({ t: "join" });
	}

	send(m: PadMsg | { t: "pick"; id: string } | { t: "text"; id: string; value: string }) {
		if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m));
	}

	// one step of keyboard and mouse
	sendInput(inp: PlayerInput) {
		const s = ++this.seq;
		this.pending.push({ s, mx: inp.mx, my: inp.my });
		if (this.pending.length > 90) this.pending.shift();
		const c: Command[] | undefined = inp.cmds.length ? inp.cmds : undefined;
		this.send({ t: "p", s, mx: inp.mx, my: inp.my, ax: inp.ax, ay: inp.ay, f: inp.fire ? 1 : 0, a: inp.ability ? 1 : 0, u: inp.ult ? 1 : 0, d: inp.dash ? 1 : 0, c });
	}

	// where our own hero is now: its newest position from the host, plus the steps the
	// host hasn't had yet
	predict(speed: number): { x: number; y: number } | null {
		const h = this.latest?.heroes.find((x) => x.id === this.id);
		if (!h || !h.alive) return null;
		this.pending = this.pending.filter((p) => p.s > h.ack);
		let x = h.x, y = h.y;
		for (const p of this.pending) {
			let mx = Math.max(-1, Math.min(1, p.mx)), my = Math.max(-1, Math.min(1, p.my));
			const l = Math.hypot(mx, my);
			if (l > 1) { mx /= l; my /= l; }
			x += mx * speed * DT;
			y = Math.max(-60, Math.min(60, y + my * speed * DT));
		}
		return { x, y };
	}
}
