// The host side of party mode: this screen runs the match, phones join a relay room
// on the server and send their sticks and button presses here.
import type { Command } from "../sim/game";
import { roomUrl, type HostMsg, type PadMsg } from "./context";

export interface Pad {
	id: string;
	name: string;
	connected: boolean;
	goneAt: number;
	mx: number;
	my: number;
	dx: number;
	dy: number;
	aim: boolean;
	grenade: boolean;
	ult: boolean;
	dash: boolean;
	cmds: Command[];
	start: boolean;
}

const LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ";

export class PartyHost {
	readonly code: string;
	pads = new Map<string, Pad>();
	online = false;
	onChange: () => void = () => {};
	private ws: WebSocket | null = null;
	private closed = false;
	private retry = 500;

	constructor() {
		this.code = Array.from({ length: 4 }, () => LETTERS[Math.floor(Math.random() * LETTERS.length)]).join("");
		this.connect();
	}

	get joinUrl() {
		return `${location.origin}/j/${this.code}`;
	}

	private connect() {
		const ws = new WebSocket(roomUrl(this.code, "host"));
		this.ws = ws;
		ws.onopen = () => { this.online = true; this.retry = 500; this.onChange(); };
		ws.onclose = () => {
			this.online = false;
			this.onChange();
			if (!this.closed) setTimeout(() => this.connect(), (this.retry = Math.min(5000, this.retry * 2)));
		};
		ws.onmessage = (e) => this.receive(String(e.data));
	}

	private receive(raw: string) {
		let m: { from: string; join?: string; leave?: number; m?: PadMsg; pads?: { id: string; name: string }[] };
		try { m = JSON.parse(raw); } catch { return; }
		if (m.pads) {
			// the room's list after we (re)connect
			for (const p of m.pads) this.join(p.id, p.name);
			return;
		}
		if (m.join !== undefined) { this.join(m.from, m.join); return; }
		const pad = this.pads.get(m.from);
		if (m.leave) {
			if (pad) { pad.connected = false; pad.goneAt = performance.now(); pad.mx = pad.my = 0; pad.aim = false; this.onChange(); }
			return;
		}
		if (!pad || !m.m) return;
		const msg = m.m;
		if (msg.t === "i") {
			pad.mx = clamp(msg.mx); pad.my = clamp(msg.my); pad.dx = clamp(msg.dx); pad.dy = clamp(msg.dy); pad.aim = !!msg.aim;
		} else if (msg.t === "g") pad.grenade = true;
		else if (msg.t === "u") pad.ult = true;
		else if (msg.t === "d") pad.dash = true;
		else if (msg.t === "c" && msg.c && typeof msg.c === "object" && pad.cmds.length < 8) pad.cmds.push(msg.c);
		else if (msg.t === "start") pad.start = true;
	}

	private join(id: string, name: string) {
		name = (name || "Player").replace(/[^\p{L}\p{N} _.-]/gu, "").slice(0, 12) || "Player";
		const pad = this.pads.get(id);
		if (pad) { pad.connected = true; pad.name = name; }
		else this.pads.set(id, { id, name, connected: true, goneAt: 0, mx: 0, my: 0, dx: 0, dy: 0, aim: false, grenade: false, ult: false, dash: false, cmds: [], start: false });
		this.onChange();
	}

	send(id: string, msg: HostMsg) {
		if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(`${id}|${JSON.stringify(msg)}`);
	}

	forget(id: string) {
		this.pads.delete(id);
		this.onChange();
	}

	close() {
		this.closed = true;
		this.ws?.close();
	}
}

const clamp = (v: unknown) => (typeof v === "number" && isFinite(v) ? Math.max(-1, Math.min(1, v)) : 0);
