// Serves the game at defender.olemart.in and runs the party rooms.
// Files: the built game, packed in by scripts/embed.mjs. Hashed files under /assets/ are
// cached for a year; pages are always fresh.
// Rooms: one Durable Object per 4-letter code runs the match. Phones send sticks and
// button presses and get a short status back; screens (a TV, a PC: "view") get snapshots
// of the match to draw, and send keys and mouse once they play.
import { DurableObject } from "cloudflare:workers";
import files from "./generated/files.js";
import { Room as Party } from "../src/server/room.ts";
import { GAMES } from "../src/server/games.ts";

const decoded = new Map();
const bytes = (path) => {
	if (!decoded.has(path)) decoded.set(path, Uint8Array.from(atob(files[path].body), (c) => c.charCodeAt(0)));
	return decoded.get(path);
};

export default {
	async fetch(request, env) {
		const url = new URL(request.url);
		let path = url.pathname;

		const room = path.match(/^\/room\/([A-Z]{4})$/);
		if (room) {
			if (request.headers.get("Upgrade") !== "websocket") return new Response("Expected a WebSocket", { status: 426 });
			return env.ROOM.get(env.ROOM.idFromName(room[1])).fetch(request);
		}
		// short link for phones: /j/ABCD
		const join = path.match(/^\/j(?:\/([A-Za-z]{0,4}))?\/?$/);
		if (join) return Response.redirect(`${url.origin}/pad.html${join[1] ? `?r=${join[1].toUpperCase()}` : ""}`, 302);

		if (path === "/" || !files[path]) path = path.startsWith("/assets/") ? path : "/index.html";
		const f = files[path];
		if (!f) return new Response("Not found", { status: 404 });
		const cache = path.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "no-cache";
		return new Response(bytes(path), { headers: { "content-type": f.type, "cache-control": cache, "x-content-type-options": "nosniff" } });
	},
};

const MAX_SOCKETS = 16;
const TICK_MS = 1000 / 30;

// One room per code. It runs the room and its games (src/server/) while anyone is
// connected and forgets them when the last one leaves.
export class Room extends DurableObject {
	match = null; // the room's state: players, lobby, the game being played
	timer = null;

	async fetch(request) {
		const url = new URL(request.url);
		const role = url.searchParams.get("role");
		const id = (url.searchParams.get("id") ?? "").replace(/[^a-z0-9]/gi, "").slice(0, 24);
		const name = (url.searchParams.get("name") ?? "").slice(0, 24);
		const create = url.searchParams.get("create");
		if ((role !== "pad" && role !== "view") || !id) return new Response("Bad request", { status: 400 });
		const [client, server] = Object.values(new WebSocketPair());
		this.ctx.acceptWebSocket(server, [role, `p:${id}`]);
		server.serializeAttachment({ role, id });

		const live = this.match && this.match.connected > 0;
		if (create === "new" && live) return this.refuse(client, server, "taken");
		if (!this.match && !create) return this.refuse(client, server, "nohost");
		if (this.ctx.getWebSockets().length > MAX_SOCKETS) return this.refuse(client, server, "full");
		if (!this.match) this.match = new Party(GAMES);
		for (const old of this.ctx.getWebSockets(`p:${id}`)) if (old !== server) safeClose(old, 4001, "Replaced");
		if (!this.match.join(id, name, role === "pad", Date.now())) return this.refuse(client, server, "full");
		this.run();
		return new Response(null, { status: 101, webSocket: client });
	}

	refuse(client, server, t) {
		server.serializeAttachment({ refused: true });
		safeSend(server, JSON.stringify({ t }));
		safeClose(server, 4004, t);
		return new Response(null, { status: 101, webSocket: client });
	}

	run() {
		if (this.timer) return;
		this.timer = setInterval(() => this.tick(), TICK_MS);
	}

	tick() {
		if (!this.match) return;
		for (const o of this.match.tick(Date.now())) {
			for (const ws of this.ctx.getWebSockets(o.to === "@view" ? "view" : `p:${o.to}`)) safeSend(ws, o.msg);
		}
	}

	webSocketMessage(ws, msg) {
		if (typeof msg !== "string" || msg.length > 8192 || !this.match) return;
		const a = ws.deserializeAttachment();
		if (!a?.id) return;
		this.tick(); // catch the match up first, so a step lands in the right place
		let m;
		try { m = JSON.parse(msg); } catch { return; }
		this.match.message(a.id, m, Date.now());
	}

	webSocketClose(ws, code, reason) {
		this.left(ws);
		safeClose(ws, code === 1005 ? 1000 : code, reason);
	}

	webSocketError(ws) {
		this.left(ws);
	}

	left(ws) {
		const a = ws.deserializeAttachment();
		if (!this.match) return;
		const open = (o) => o !== ws && o.readyState === WebSocket.OPEN;
		// a player who reconnected already has a newer socket: not a leave
		if (a?.id && !this.ctx.getWebSockets(`p:${a.id}`).some(open)) this.match.leave(a.id, Date.now());
		// the last one out turns off the lights
		if (!this.ctx.getWebSockets().some(open)) {
			clearInterval(this.timer);
			this.timer = null;
			this.match = null;
		}
	}
}

function safeSend(ws, data) {
	try { ws.send(data); } catch { /* closing */ }
}
function safeClose(ws, code, reason) {
	try { ws.close(code, reason); } catch { /* already closed */ }
}
