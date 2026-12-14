import { describe, expect, it } from "vitest";
import { GAMES } from "../src/server/games";
import { Room, type Out } from "../src/server/room";
import { DefenderGame } from "../src/server/defender";
import { Impostor } from "../src/server/impostor";
import { Likely } from "../src/server/likely";
import type { Card, LobbyView, Stage } from "../src/net/party";

function seeded(seed: number) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; }; }

// a room plus everything it sent, by recipient
function setup(phones: string[], screens: string[] = ["tv"]) {
	const room = new Room(GAMES, seeded(7));
	let now = 1000;
	const inbox = new Map<string, unknown[]>();
	const take = (out: Out[]) => { for (const o of out) { const l = inbox.get(o.to) ?? []; l.push(JSON.parse(o.msg)); inbox.set(o.to, l); } };
	for (const s of screens) room.join(s, "Screen", false, now);
	for (const p of phones) room.join(p, p, true, now);
	const run = (ms: number) => { const end = now + ms; while (now < end) { now += 33; take(room.tick(now)); } };
	const last = <T>(to: string, t: string) => [...(inbox.get(to) ?? [])].reverse().find((m) => (m as { t: string }).t === t) as T | undefined;
	const send = (id: string, msg: object) => room.message(id, msg, now);
	return { room, run, last, send, inbox, now: () => now };
}

describe("room lobby", () => {
	it("shows the lobby to screens and a card to phones, and switches games and language", () => {
		const r = setup(["ola", "kari"]);
		r.run(100);
		const lobby = r.last<LobbyView>("@view", "lobby")!;
		expect(lobby.members.filter((m) => m.plays).map((m) => m.name)).toEqual(["ola", "kari"]);
		expect(lobby.games.map((g) => g.id)).toEqual(["defender", "impostor", "likely"]);
		const card = r.last<Card>("ola", "card")!;
		expect(card.choices!.some((c) => c.id === "start")).toBe(true);
		r.send("kari", { t: "pick", id: "game:likely" });
		r.send("tv", { t: "pick", id: "lang:no" });
		r.run(100);
		const l2 = r.last<LobbyView>("@view", "lobby")!;
		expect(l2.game).toBe("likely");
		expect(l2.lang).toBe("no");
		// two players are too few for Most likely to
		r.send("ola", { t: "pick", id: "start" });
		expect(r.room.game).toBeNull();
	});

	it("starts Defender with every phone as a hero and lets a screen join in", () => {
		const r = setup(["ola", "kari"]);
		r.send("ola", { t: "pick", id: "start" });
		expect(r.room.game).toBeInstanceOf(DefenderGame);
		const g = (r.room.game as DefenderGame).game;
		expect(g.heroes.map((h) => h.id)).toEqual(["ola", "kari"]);
		r.send("tv", { t: "join" });
		expect(g.heroes.length).toBe(3);
		// a phone pushes its stick right: its hero moves
		const x0 = g.heroes[0].x;
		r.send("ola", { t: "i", mx: 1, my: 0, dx: 0, dy: 0, aim: false });
		r.run(1000);
		expect(g.heroes[0].x).toBeGreaterThan(x0 + 5);
		expect(r.last<{ t: string }>("@view", "snap")).toBeTruthy();
		expect(r.last<{ t: string; coins: number }>("ola", "s")!.coins).toBeGreaterThan(0);
		// the screen's keys, one step at a time
		const tvx = g.heroes[2].x;
		for (let s = 1; s <= 30; s++) r.send("tv", { t: "p", s, mx: 1, my: 0, ax: 0, ay: 0, f: 0, a: 0, u: 0, d: 0 });
		r.run(1100);
		expect(g.heroes[2].x).toBeGreaterThan(tvx + 5);
	});

	it("goes back to the lobby after a lost match", () => {
		const r = setup(["ola"]);
		r.send("ola", { t: "pick", id: "start" });
		const dg = r.room.game as DefenderGame;
		// (the sim's own loss is tested in game.test.ts)
		dg.game.phase = "lost";
		r.run(500);
		expect(dg.over).toBe(true);
		expect(r.last<Card>("ola", "card")!.choices!.map((c) => c.id)).toEqual(["again", "lobby"]);
		r.send("ola", { t: "pick", id: "lobby" });
		expect(r.room.game).toBeNull();
	});
});

describe("Impostor", () => {
	it("plays a full game: clues, votes, the impostor guessing, scores", () => {
		const r = setup(["a", "b", "c", "d"]);
		r.send("a", { t: "pick", id: "game:impostor" });
		r.send("a", { t: "pick", id: "start" });
		const g = r.room.game as Impostor;
		expect(g).toBeInstanceOf(Impostor);
		for (let round = 1; round <= 3; round++) {
			r.run(100);
			expect(g.phase).toBe("reveal");
			// the impostor's card hides the word, the others show it
			const imp = g.impostor;
			for (const id of ["a", "b", "c", "d"]) {
				const c = r.last<Card>(id, "card")!;
				if (id === imp) expect(c.big).not.toBe(g.word); else expect(c.big).toBe(g.word);
			}
			for (const id of ["a", "b", "c", "d"]) r.send(id, { t: "pick", id: "ready" });
			r.run(100);
			expect(g.phase).toBe("clue");
			// 4 players: two clues each, in turn; someone out of turn is ignored
			for (let k = 0; k < 8; k++) {
				const speaker = g.order[k % 4];
				const other = g.order[(k + 1) % 4];
				r.send(other, { t: "text", id: "clue", value: "nope" });
				r.send(speaker, { t: "text", id: "clue", value: `clue${k}` });
			}
			expect(g.clues.map((c) => c.word)).toEqual(["clue0", "clue1", "clue2", "clue3", "clue4", "clue5", "clue6", "clue7"]);
			r.run(100);
			expect(g.phase).toBe("vote");
			// everyone votes for the impostor (who votes for someone else)
			const crew = g.order.filter((id) => id !== imp);
			for (const id of crew) r.send(id, { t: "pick", id: `vote:${imp}` });
			r.send(imp, { t: "pick", id: `vote:${crew[0]}` });
			r.run(100);
			expect(g.phase).toBe("guess");
			// round 1 the impostor guesses right, later rounds wrong
			const wrong = g.options.find((w) => w !== g.word)!;
			r.send(imp, { t: "pick", id: `guess:${round === 1 ? g.word : wrong}` });
			expect(g.phase).toBe("result");
			const stage = r.last<Stage>("@view", "stage");
			r.run(100);
			expect(r.last<Stage>("@view", "stage")!.big).toBe(g.word);
			expect(stage).toBeTruthy();
			r.send("b", { t: "pick", id: "next" });
			r.run(100);
		}
		expect(g.over).toBe(true);
		const total = [...g.scores.values()].reduce((a, b) => a + b, 0);
		// round 1: impostor +2, three crew +1; rounds 2 and 3: three crew +2 each
		expect(total).toBe(2 + 3 + 6 + 6);
		expect(r.last<Stage>("@view", "stage")!.actions!.map((a) => a.id)).toEqual(["again", "lobby"]);
		r.send("c", { t: "pick", id: "again" });
		expect(r.room.game).toBeInstanceOf(Impostor);
		expect(r.room.game).not.toBe(g);
	});

	it("an impostor nobody catches scores, and timeouts keep the game moving", () => {
		const r = setup(["a", "b", "c"]);
		r.send("a", { t: "pick", id: "game:impostor" });
		r.send("a", { t: "pick", id: "start" });
		const g = r.room.game as Impostor;
		const imp = g.impostor;
		// nobody does anything: reveal, every clue turn and the vote all time out
		r.run(15000 + 6 * 30000 + 60000 + 500);
		expect(g.phase).toBe("result");
		expect(g.clues.every((c) => c.word === "…")).toBe(true);
		expect(g.scores.get(imp)).toBe(3);
	});

	it("uses Norwegian words when the room is set to Norwegian", () => {
		const r = setup(["a", "b", "c"]);
		r.send("a", { t: "pick", id: "lang:no" });
		r.send("a", { t: "pick", id: "game:impostor" });
		r.send("a", { t: "pick", id: "start" });
		r.run(100);
		expect(r.last<Stage>("@view", "stage")!.title).toBe("Se på telefonen");
	});
});

describe("Most likely to", () => {
	it("plays eight questions and scores votes with the majority", () => {
		const r = setup(["a", "b", "c"]);
		r.send("a", { t: "pick", id: "game:likely" });
		r.send("a", { t: "pick", id: "start" });
		const g = r.room.game as Likely;
		for (let q = 0; q < 8; q++) {
			r.run(100);
			expect(g.phase).toBe("vote");
			const card = r.last<Card>("a", "card")!;
			expect(card.big).toBe(g.prompt);
			expect(card.choices!.length).toBe(3);
			r.send("a", { t: "pick", id: "vote:b" });
			r.send("b", { t: "pick", id: "vote:b" });
			r.send("c", { t: "pick", id: "vote:a" });
			r.run(100);
			expect(g.phase).toBe("reveal");
			expect(g.top).toEqual(["b"]);
			r.send("c", { t: "pick", id: "next" });
		}
		r.run(100);
		expect(g.over).toBe(true);
		expect(g.scores.get("a")).toBe(8);
		expect(g.scores.get("b")).toBe(8);
		expect(g.scores.get("c") ?? 0).toBe(0);
		expect(g.titles.get("b")).toBe(8);
	});

	it("a phone that joins mid-game plays from the next question", () => {
		const r = setup(["a", "b", "c"]);
		r.send("a", { t: "pick", id: "game:likely" });
		r.send("a", { t: "pick", id: "start" });
		const g = r.room.game as Likely;
		r.room.join("late", "Late", true, r.now());
		r.run(100);
		expect(r.last<Card>("late", "card")!.wait).toBeTruthy();
		r.run(25000 + 8000 + 200);
		expect(g.order).toContain("late");
	});
});
