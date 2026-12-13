// Serves the game at defender.olemart.in and runs the party rooms.
// Files: the built game, packed in by scripts/embed.mjs. Hashed files under /assets/ are
// cached for a year; pages are always fresh.
// Rooms: one Durable Object per 4-letter code relays messages between the host screen
// (which runs the match) and the players: phones send sticks and button presses, and
// PC players ("view") also get snapshots of the match to draw on their own screen.
import { DurableObject } from "cloudflare:workers";
import files from "./generated/files.js";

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

const MAX_PADS = 12;

export class Room extends DurableObject {
	async fetch(request) {
		const url = new URL(request.url);
		const role = url.searchParams.get("role");
		const id = (url.searchParams.get("id") ?? "").replace(/[^a-z0-9]/gi, "").slice(0, 24);
		const name = (url.searchParams.get("name") ?? "").slice(0, 24);
		const [client, server] = Object.values(new WebSocketPair());

		if (role === "host") {
			for (const old of this.ctx.getWebSockets("host")) safeClose(old, 4000, "Another screen took over");
			this.ctx.acceptWebSocket(server, ["host"]);
			server.serializeAttachment({ role: "host" });
			const pads = this.ctx.getWebSockets("pad").map((ws) => ws.deserializeAttachment()).map((a) => ({ id: a.id, name: a.name, view: !!a.view }));
			server.send(JSON.stringify({ pads }));
		} else if (role === "pad" && id) {
			for (const old of this.ctx.getWebSockets(`pad:${id}`)) safeClose(old, 4001, "Replaced");
			if (this.ctx.getWebSockets("pad").length >= MAX_PADS) return new Response("Room is full", { status: 429 });
			const view = url.searchParams.get("view") === "1";
			this.ctx.acceptWebSocket(server, view ? ["pad", `pad:${id}`, "view"] : ["pad", `pad:${id}`]);
			server.serializeAttachment({ role: "pad", id, name, view });
			const hosts = this.ctx.getWebSockets("host");
			if (!hosts.length) server.send(JSON.stringify({ t: "nohost" }));
			for (const h of hosts) safeSend(h, JSON.stringify({ from: id, join: name, view }));
		} else {
			return new Response("Bad request", { status: 400 });
		}
		return new Response(null, { status: 101, webSocket: client });
	}

	webSocketMessage(ws, msg) {
		if (typeof msg !== "string") return;
		const a = ws.deserializeAttachment();
		if (a.role === "host") {
			// "padId|json", "*|json" for every pad, or "@view|json" for the PC players' snapshots
			if (msg.length > 512 * 1024) return;
			const bar = msg.indexOf("|");
			if (bar < 0) return;
			const to = msg.slice(0, bar), body = msg.slice(bar + 1);
			const tag = to === "*" ? "pad" : to === "@view" ? "view" : `pad:${to}`;
			for (const p of this.ctx.getWebSockets(tag)) safeSend(p, body);
		} else {
			if (msg.length > 8192) return;
			let m;
			try { m = JSON.parse(msg); } catch { return; }
			const out = JSON.stringify({ from: a.id, m });
			for (const h of this.ctx.getWebSockets("host")) safeSend(h, out);
		}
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
		if (!a || a.role !== "pad") return;
		// a phone that reconnected already has a newer socket: not a leave
		if (this.ctx.getWebSockets(`pad:${a.id}`).some((o) => o !== ws && o.readyState === WebSocket.OPEN)) return;
		for (const h of this.ctx.getWebSockets("host")) safeSend(h, JSON.stringify({ from: a.id, leave: 1 }));
	}
}

function safeSend(ws, data) {
	try { ws.send(data); } catch { /* closing */ }
}
function safeClose(ws, code, reason) {
	try { ws.close(code, reason); } catch { /* already closed */ }
}
