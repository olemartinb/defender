// The host side of party mode: this screen runs the match, phones join a relay room
// on the server and send their sticks and button presses here. PC players join the same
// room, send their keyboard and mouse one step at a time and get snapshots back.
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
	pc: boolean; // a PC player with its own screen
	steps: PcStep[]; // its inputs, oldest first, one per step
	last: PcStep | null;
	ack: number; // the newest of its steps the match has used
}

export interface PcStep {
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
		let m: { from: string; join?: string; view?: boolean; leave?: number; m?: PadMsg; pads?: { id: string; name: string; view?: boolean }[] };
		try { m = JSON.parse(raw); } catch { return; }
		if (m.pads) {
			// the room's list after we (re)connect
			for (const p of m.pads) this.join(p.id, p.name, !!p.view);
			return;
		}
		if (m.join !== undefined) { this.join(m.from, m.join, !!m.view); return; }
		const pad = this.pads.get(m.from);
		if (m.leave) {
			if (pad) { pad.connected = false; pad.goneAt = performance.now(); pad.mx = pad.my = 0; pad.aim = false; pad.steps = []; pad.last = null; this.onChange(); }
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
		else if (msg.t === "p" && typeof msg.s === "number") {
			const step: PcStep = {
				s: msg.s, mx: clamp(msg.mx), my: clamp(msg.my), ax: num(msg.ax), ay: num(msg.ay), fire: !!msg.f,
				ability: !!msg.a, ult: !!msg.u, dash: !!msg.d, cmds: Array.isArray(msg.c) ? msg.c.filter((c) => c && typeof c === "object").slice(0, 4) : [],
			};
			pad.pc = true;
			pad.steps.push(step);
			// a long backlog (a stalled tab, a slow link): fold the oldest into the next
			while (pad.steps.length > 8) {
				const old = pad.steps.shift()!, next = pad.steps[0];
				next.ability ||= old.ability; next.ult ||= old.ult; next.dash ||= old.dash;
				next.cmds = old.cmds.concat(next.cmds).slice(0, 8);
			}
		}
	}

	// the next step of a PC player's input for the match, and which one it was
	takeStep(pad: Pad): PcStep | null {
		const step = pad.steps.shift();
		if (step) {
			pad.last = step;
			pad.ack = step.s;
			return step;
		}
		// nothing new arrived in time: keep running and aiming the same way
		return pad.last ? { ...pad.last, ability: false, ult: false, dash: false, cmds: [] } : null;
	}

	get viewers() {
		for (const p of this.pads.values()) if (p.connected && p.pc) return true;
		return false;
	}

	sendView(json: string) {
		if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(`@view|${json}`);
	}

	private join(id: string, name: string, pc: boolean) {
		name = (name || "Player").replace(/[^\p{L}\p{N} _.-]/gu, "").slice(0, 12) || "Player";
		const pad = this.pads.get(id);
		if (pad) { pad.connected = true; pad.name = name; pad.pc = pc; }
		else this.pads.set(id, { id, name, connected: true, goneAt: 0, mx: 0, my: 0, dx: 0, dy: 0, aim: false, grenade: false, ult: false, dash: false, cmds: [], start: false, pc, steps: [], last: null, ack: 0 });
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

const num = (v: unknown) => (typeof v === "number" && isFinite(v) ? Math.max(-1e6, Math.min(1e6, v)) : 0);
const clamp = (v: unknown) => (typeof v === "number" && isFinite(v) ? Math.max(-1, Math.min(1, v)) : 0);
