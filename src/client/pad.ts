// A phone as a controller. In the lobby and the word games it shows the card the room
// sends (cardview.ts); in Defender it is a gamepad: two thumb zones and the buttons the
// room says you can use. The room runs the game; the big screen shows it.
import type { Command } from "../sim/game";
import { roomUrl, type HostMsg, type PadMsg, type PadStatus } from "./context";
import { HERO_COLORS } from "./colors";
import { CARD_CSS, CardView } from "./cardview";
import type { Card } from "../net/party";
import { blockZoom } from "./nozoom";

blockZoom();

const $ = (id: string) => document.getElementById(id)!;
const params = new URLSearchParams(location.search);
const store = (k: string, v?: string) => {
	try {
		if (v === undefined) return localStorage.getItem(k) ?? "";
		localStorage.setItem(k, v);
	} catch { /* private mode */ }
	return v ?? "";
};

// on a computer with a mouse, the join link plays on this screen instead
if (!("ontouchstart" in window) && matchMedia("(pointer: fine)").matches) {
	const r = (params.get("r") ?? "").toUpperCase();
	location.replace(`./${/^[A-Z]{4}$/.test(r) ? `?join=${r}` : "?join"}`);
}

let pid = store("defender.pid");
if (!pid) pid = store("defender.pid", Math.random().toString(36).slice(2, 10));
($("code") as HTMLInputElement).value = (params.get("r") ?? "").toUpperCase().slice(0, 4);
($("name") as HTMLInputElement).value = store("defender.name");
if (($("code") as HTMLInputElement).value) ($("name") as HTMLInputElement).focus();

const css = document.createElement("style");
css.textContent = CARD_CSS;
document.head.append(css);
const cardView = new CardView($("party"), (m) => send(m as unknown as PadMsg));
let mode: "card" | "pad" = "card";
function setMode(m: "card" | "pad") {
	mode = m;
	$("party").hidden = m !== "card";
	$("pad").hidden = m !== "pad";
}

let ws: WebSocket | null = null;
let code = "";
let name = "";
let status: PadStatus | null = null;
let full = false;

$("joinForm").addEventListener("submit", (e) => {
	e.preventDefault();
	code = ($("code") as HTMLInputElement).value.trim().toUpperCase();
	name = ($("name") as HTMLInputElement).value.trim().slice(0, 12) || "Player";
	if (!/^[A-Z]{4}$/.test(code)) { $("err").textContent = "The code is the 4 letters on the big screen"; return; }
	store("defender.name", name);
	history.replaceState(null, "", `?r=${code}`);
	$("join").hidden = true;
	setMode("card");
	document.documentElement.requestFullscreen?.().catch(() => {});
	(navigator as Navigator & { wakeLock?: { request(t: string): Promise<unknown> } }).wakeLock?.request("screen").catch(() => {});
	connect();
});

function connect() {
	cover("Connecting…");
	const s = new WebSocket(roomUrl(code, "pad", pid, name));
	ws = s;
	s.onopen = () => cover("Connected", "Waiting for the room…");
	s.onclose = () => {
		if (full) return;
		cover("Reconnecting…", "Check that the big screen is still open");
		setTimeout(connect, 1200);
	};
	s.onmessage = (e) => {
		let m: HostMsg | Card;
		try { m = JSON.parse(String(e.data)); } catch { return; }
		if (m.t === "card") {
			if (mode !== "card") { setMode("card"); navigator.vibrate?.(30); }
			if (!$("cover").hidden) cover("");
			cardView.show(m);
		} else if (m.t === "s") { if (mode !== "pad") setMode("pad"); show(m); }
		else if (m.t === "buzz") { navigator.vibrate?.(m.ms); if (m.text) say(m.text, true); }
		else if (m.t === "full") { full = true; cover("The game is full", "Try again in the next game."); s.close(); }
		else if (m.t === "nohost") { full = true; cover("No game with that code", "Check the code on the big screen, then reload this page"); }
	};
}

function send(m: PadMsg) {
	if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m));
}

function cover(text: string, sub = "") {
	const el = $("cover");
	el.hidden = !text;
	el.innerHTML = "";
	const d = document.createElement("div");
	d.append(text);
	if (sub) { const s = document.createElement("small"); s.textContent = sub; d.append(s); }
	el.append(d);
}

let msgTimer = 0;
function say(text: string, bad = false) {
	const el = $("msg");
	el.textContent = text;
	el.className = bad ? "bad" : "";
	el.style.opacity = "1";
	clearTimeout(msgTimer);
	msgTimer = window.setTimeout(() => (el.style.opacity = "0"), 1800);
}

// ---------- sticks ----------

interface Stick { id: number; ox: number; oy: number; dx: number; dy: number }
const R = 55;
const sticks: Record<"move" | "aim", Stick | null> = { move: null, aim: null };

for (const side of ["move", "aim"] as const) {
	const zone = $(side);
	const ring = zone.querySelector(".ring") as HTMLElement, knob = zone.querySelector(".knob") as HTMLElement;
	const draw = () => {
		const s = sticks[side];
		zone.classList.toggle("on", !!s);
		if (!s) return;
		const r = zone.getBoundingClientRect();
		ring.style.left = `${s.ox - r.left}px`;
		ring.style.top = `${s.oy - r.top}px`;
		knob.style.left = `${s.ox - r.left + s.dx * R}px`;
		knob.style.top = `${s.oy - r.top + s.dy * R}px`;
	};
	zone.addEventListener("pointerdown", (e) => {
		e.preventDefault();
		if (sticks[side]) return;
		zone.setPointerCapture(e.pointerId);
		sticks[side] = { id: e.pointerId, ox: e.clientX, oy: e.clientY, dx: 0, dy: 0 };
		draw();
		pushSticks();
	});
	zone.addEventListener("pointermove", (e) => {
		const s = sticks[side];
		if (!s || s.id !== e.pointerId) return;
		let dx = e.clientX - s.ox, dy = e.clientY - s.oy;
		const d = Math.hypot(dx, dy);
		if (d > R) {
			s.ox += (dx / d) * (d - R);
			s.oy += (dy / d) * (d - R);
			dx = e.clientX - s.ox;
			dy = e.clientY - s.oy;
		}
		s.dx = dx / R;
		s.dy = dy / R;
		draw();
		pushSticks();
	});
	const end = (e: PointerEvent) => {
		if (sticks[side]?.id !== e.pointerId) return;
		sticks[side] = null;
		draw();
		pushSticks(true);
	};
	zone.addEventListener("pointerup", end);
	zone.addEventListener("pointercancel", end);
}

let lastSent = "";
let lastAt = 0;
let pending = false;
function pushSticks(now = false) {
	const m = sticks.move, a = sticks.aim;
	const r2 = (v: number) => Math.round(v * 100) / 100;
	const msg: PadMsg = { t: "i", mx: r2(m?.dx ?? 0), my: r2(-(m?.dy ?? 0)), dx: r2(a?.dx ?? 0), dy: r2(-(a?.dy ?? 0)), aim: !!a && Math.hypot(a.dx, a.dy) > 0.25 };
	const sig = JSON.stringify(msg);
	const t = performance.now();
	if (!now && t - lastAt < 45) {
		if (!pending) { pending = true; setTimeout(() => { pending = false; pushSticks(true); }, 50); }
		return;
	}
	if (sig === lastSent && t - lastAt < 500) return;
	lastSent = sig;
	lastAt = t;
	send(msg);
}
setInterval(() => { if (mode === "pad") pushSticks(true); }, 500);

// ---------- buttons ----------

const press = (id: string, fn: () => void) => $(id).addEventListener("pointerdown", (e) => { e.preventDefault(); fn(); navigator.vibrate?.(15); });
press("gren", () => send({ t: "g" }));
press("ult", () => send({ t: "u" }));
press("gunBtn", () => send({ t: "c", c: { t: "gun" } }));
press("dashBtn", () => send({ t: "d" }));
press("earlyBtn", () => send({ t: "c", c: { t: "early" } }));
$("cards").addEventListener("pointerdown", (e) => {
	const b = (e.target as HTMLElement).closest("button");
	if (!b) return;
	e.preventDefault();
	navigator.vibrate?.(25);
	send({ t: "c", c: { t: "perk", pick: Number(b.dataset.pick) } });
});
for (const id of ["ctx", "routes"]) {
	$(id).addEventListener("pointerdown", (e) => {
		const b = (e.target as HTMLElement).closest("button");
		if (!b || b.disabled) return;
		e.preventDefault();
		navigator.vibrate?.(15);
		if (b.dataset.start) send({ t: "start" });
		else send({ t: "c", c: JSON.parse(b.dataset.cmd!) as Command });
	});
}

let sig = "";
function show(s: PadStatus) {
	const first = !status;
	status = s;
	if (first || !$("cover").hidden) cover("");
	const color = `#${HERO_COLORS[s.slot % HERO_COLORS.length].toString(16).padStart(6, "0")}`;
	document.documentElement.style.setProperty("--me", color);
	$("who").textContent = s.name;
	$("coins").textContent = String(s.coins);
	($("hp").firstElementChild as HTMLElement).style.width = `${Math.max(0, s.hp) * 100}%`;
	$("wave").textContent = s.lobby ? "Lobby" : s.phase === "build" ? `Wave ${s.wave + 1} in ${s.timer}s` : `Wave ${s.wave}`;
	$("behind").hidden = !s.behind;
	const g = $("gren"), u = $("ult");
	g.className = `btn skill${s.g <= 0 ? " ready" : ""}`;
	(g.firstElementChild as HTMLElement).style.height = `${s.g * 100}%`;
	u.className = `btn skill${s.u >= 1 ? " ready" : ""}`;
	(u.firstElementChild as HTMLElement).style.height = `${(1 - s.u) * 100}%`;
	const db = $("dashBtn");
	db.className = `btn skill${s.d <= 0 ? " ready" : ""}`;
	(db.firstElementChild as HTMLElement).style.height = `${Math.max(0, s.d) * 100}%`;
	$("stats").textContent = s.stats;
	const eb = $("earlyBtn");
	eb.hidden = !s.early;
	if (s.early) eb.textContent = `Call wave ${s.early.next} now · +${s.early.bonus}`;
	const cardSig = s.cards.map((c) => c.name).join("|");
	if ($("cards").dataset.sig !== cardSig) {
		const box = $("cards");
		box.dataset.sig = cardSig;
		box.innerHTML = "";
		s.cards.forEach((c, i) => {
			const b = document.createElement("button");
			b.className = "btn card";
			b.dataset.pick = String(i);
			const n = document.createElement("b");
			n.textContent = `${c.name}${c.level ? ` ${c.level}` : ""}`;
			const t = document.createElement("small");
			t.textContent = c.text;
			b.append(n, document.createElement("br"), t);
			box.append(b);
		});
		if (s.cards.length) navigator.vibrate?.([30, 40, 30]);
	}
	const gb = $("gunBtn");
	gb.className = `btn skill${s.gunNext?.ok ? " ready" : ""}`;
	$("gunName").textContent = s.gunNext ? "Upgrade gun" : s.gun;
	$("gunCost").textContent = s.gunNext ? ` ${s.gunNext.name} · ${s.gunNext.cost}` : " max";
	if (!s.alive) cover("You're down", `Back on the train in ${s.back} s`);
	else if (s.end) cover(s.end === "won" ? "You reached Haven!" : "The train is lost", "Look at the big screen");

	const next = JSON.stringify([s.btns, s.routes, s.vote, s.ready, s.lobby, s.phase]);
	if (next === sig) return;
	sig = next;
	const ctx = $("ctx");
	ctx.innerHTML = "";
	for (const b of s.btns) {
		const btn = document.createElement("button");
		btn.className = `btn ${b.cls}`;
		btn.disabled = !b.ok;
		btn.dataset.cmd = JSON.stringify(b.cmd);
		const t = document.createElement("b");
		t.textContent = b.label;
		const sub = document.createElement("small");
		sub.textContent = `${b.sub} `;
		btn.append(t, sub);
		if (b.cost !== undefined) { const c = document.createElement("em"); c.textContent = String(b.cost); btn.append(c); }
		ctx.append(btn);
	}
	if (!s.btns.length && !s.lobby && s.phase !== "build") {
		const hint = document.createElement("small");
		hint.style.cssText = "color:var(--dim);text-align:center;width:100%";
		hint.textContent = "Stand on a pad on a wagon to build. Stand on a damaged car to repair.";
		ctx.append(hint);
	}

	const routes = $("routes");
	routes.innerHTML = "";
	if (s.lobby) {
		const go = document.createElement("button");
		go.className = "btn ready";
		go.dataset.start = "1";
		go.textContent = "Start the game";
		routes.append(go);
	}
	s.routes.forEach((r, i) => {
		const b = document.createElement("button");
		b.className = `btn route${s.vote === i ? " picked" : ""}`;
		b.dataset.cmd = JSON.stringify({ t: "route", pick: i });
		const t = document.createElement("b");
		t.textContent = `${r.name}${r.votes ? `  ${"●".repeat(r.votes)}` : ""}`;
		const sub = document.createElement("small");
		sub.textContent = r.blurb;
		b.append(t, sub);
		routes.append(b);
	});
	if (!s.lobby && s.phase === "build" && !s.ready) {
		const go = document.createElement("button");
		go.className = "btn ready";
		go.dataset.cmd = JSON.stringify({ t: "ready" });
		go.textContent = "Ready";
		routes.append(go);
	}
}
