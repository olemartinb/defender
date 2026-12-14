// Impostor: everyone's phone shows the same secret word, except one player's, who only
// knows the category. Players take turns typing a one-word clue, then vote on who the
// impostor is. A caught impostor can still win by guessing the word.
import type { Card, Stage } from "../net/party";
import { IMPOSTOR, shuffled } from "./content";
import { PartyGame } from "./partygame";
import type { Ctx, GameDef, Member } from "./room";

const ROUNDS = 3;
const REVEAL_MS = 15000;
const CLUE_MS = 30000;
const VOTE_MS = 60000;
const GUESS_MS = 25000;
const RESULT_MS = 9000;

type Phase = "reveal" | "clue" | "vote" | "guess" | "result" | "final";

export const IMPOSTOR_GAME: GameDef = {
	id: "impostor",
	name: "Impostor",
	blurb: "One of you doesn't know the secret word. Find them",
	min: 3,
	max: 10,
	make: (ctx, now) => new Impostor(ctx, now),
};

export class Impostor extends PartyGame {
	phase: Phase = "reveal";
	round = 0;
	until = 0;
	order: string[] = []; // this round's players, in clue order
	impostor = "";
	category = "";
	word = "";
	options: string[] = []; // the impostor's guesses to pick from
	ready = new Set<string>();
	clues: { id: string; word: string }[] = [];
	turn = 0; // clues given so far
	perPlayer = 1;
	votes = new Map<string, string>();
	accused: string | null = null;
	guess = "";
	scores = new Map<string, number>();
	gained = new Map<string, number>();
	private usedWords = new Set<string>();
	private wasImpostor = new Map<string, number>();

	constructor(ctx: Ctx, now: number) {
		super(ctx);
		this.newRound(now);
	}

	private name(id: string) {
		return this.ctx.members().find((m) => m.id === id)?.name ?? "?";
	}

	private member(id: string) {
		return this.ctx.members().find((m) => m.id === id);
	}

	private inRound(id: string) {
		return this.order.includes(id);
	}

	private alive() {
		return this.order.filter((id) => this.member(id)?.connected);
	}

	private newRound(now: number) {
		const players = this.playing();
		if (players.length < IMPOSTOR_GAME.min) { this.finish(); return; }
		this.round++;
		this.order = shuffled(players.map((m) => m.id), this.ctx.rand);
		// the impostor: someone who has been it the least
		const least = Math.min(...this.order.map((id) => this.wasImpostor.get(id) ?? 0));
		const pool = this.order.filter((id) => (this.wasImpostor.get(id) ?? 0) === least);
		this.impostor = pool[Math.floor(this.ctx.rand() * pool.length)];
		this.wasImpostor.set(this.impostor, least + 1);
		const cats = IMPOSTOR[this.lang];
		const cat = cats[Math.floor(this.ctx.rand() * cats.length)];
		this.category = cat.name;
		const fresh = cat.words.filter((w) => !this.usedWords.has(w));
		this.word = (fresh.length ? fresh : cat.words)[Math.floor(this.ctx.rand() * (fresh.length || cat.words.length))];
		this.usedWords.add(this.word);
		this.options = shuffled([this.word, ...shuffled(cat.words.filter((w) => w !== this.word), this.ctx.rand).slice(0, 7)], this.ctx.rand);
		this.ready.clear();
		this.clues = [];
		this.turn = 0;
		this.perPlayer = this.order.length <= 4 ? 2 : 1;
		this.votes.clear();
		this.accused = null;
		this.guess = "";
		this.gained.clear();
		this.phase = "reveal";
		this.until = now + REVEAL_MS;
		this.dirty = true;
	}

	private finish() {
		this.phase = "final";
		this.over = true;
		this.dirty = true;
	}

	private get speaker(): string | null {
		const total = this.order.length * this.perPlayer;
		if (this.turn >= total) return null;
		return this.order[this.turn % this.order.length];
	}

	private startClues(now: number) {
		this.phase = "clue";
		this.skipGone();
		this.until = now + CLUE_MS;
		this.dirty = true;
		if (this.speaker === null) this.startVote(now);
	}

	// players who left lose their turn
	private skipGone() {
		while (this.speaker !== null && !this.member(this.speaker)?.connected) this.turn++;
	}

	private giveClue(id: string, word: string, now: number) {
		this.clues.push({ id, word });
		this.turn++;
		this.skipGone();
		this.dirty = true;
		if (this.speaker === null) this.startVote(now);
		else this.until = now + CLUE_MS;
	}

	private startVote(now: number) {
		this.phase = "vote";
		this.until = now + VOTE_MS;
		this.dirty = true;
	}

	private tally(now: number) {
		const counts = new Map<string, number>();
		for (const [voter, target] of this.votes) if (this.member(voter)?.connected) counts.set(target, (counts.get(target) ?? 0) + 1);
		const top = Math.max(0, ...counts.values());
		const leaders = [...counts].filter(([, n]) => n === top).map(([id]) => id);
		this.accused = top > 0 && leaders.length === 1 ? leaders[0] : null;
		if (this.accused === this.impostor && this.member(this.impostor)?.connected) {
			this.phase = "guess";
			this.until = now + GUESS_MS;
		} else this.score(now);
		this.dirty = true;
	}

	private score(now: number) {
		const caught = this.accused === this.impostor;
		const guessed = caught && this.guess === this.word;
		const add = (id: string, n: number) => {
			if (!n) return;
			this.scores.set(id, (this.scores.get(id) ?? 0) + n);
			this.gained.set(id, (this.gained.get(id) ?? 0) + n);
		};
		if (!caught) add(this.impostor, 3);
		else if (guessed) add(this.impostor, 2);
		for (const [voter, target] of this.votes) if (voter !== this.impostor && target === this.impostor) add(voter, caught && !guessed ? 2 : 1);
		this.phase = "result";
		this.until = now + RESULT_MS;
		this.dirty = true;
	}

	protected update(now: number) {
		if (this.phase === "final") return;
		// the impostor walked out: no point carrying on with this word
		if (this.phase !== "result" && !this.member(this.impostor)?.connected) { this.accused = null; this.phase = "result"; this.until = now + RESULT_MS; this.dirty = true; return; }
		const everyone = (set: { has(id: string): boolean }) => this.alive().every((id) => set.has(id));
		switch (this.phase) {
			case "reveal":
				if (now >= this.until || everyone(this.ready)) this.startClues(now);
				break;
			case "clue":
				if (now >= this.until && this.speaker) this.giveClue(this.speaker, "…", now);
				break;
			case "vote":
				if (now >= this.until || everyone(this.votes)) this.tally(now);
				break;
			case "guess":
				if (now >= this.until) this.score(now);
				break;
			case "result":
				if (now >= this.until) { if (this.round >= ROUNDS) this.finish(); else this.newRound(now); }
				break;
		}
	}

	message(m: Member, msg: { t: string; [k: string]: unknown }, now: number) {
		if (msg.t === "pick" && msg.id === "next" && this.phase === "result") { this.until = now; return; }
		if (!this.inRound(m.id)) return;
		if (msg.t === "pick" && typeof msg.id === "string") {
			const id = msg.id;
			if (this.phase === "reveal" && id === "ready") { this.ready.add(m.id); this.dirty = true; }
			else if (this.phase === "vote" && id.startsWith("vote:")) {
				const target = id.slice(5);
				if (target !== m.id && this.inRound(target)) { this.votes.set(m.id, target); this.dirty = true; }
			} else if (this.phase === "guess" && m.id === this.impostor && id.startsWith("guess:")) {
				const word = id.slice(6);
				if (this.options.includes(word)) { this.guess = word; this.score(now); }
			}
		} else if (msg.t === "text" && msg.id === "clue" && this.phase === "clue" && this.speaker === m.id && typeof msg.value === "string") {
			const word = msg.value.replace(/\s+/g, " ").trim().slice(0, 24);
			if (word) this.giveClue(m.id, word, now);
		}
	}

	protected stage(now: number): Stage {
		const t = (en: string, no: string) => this.tr(en, no);
		const game = "Impostor";
		const clueOf = (id: string) => this.clues.filter((c) => c.id === id).map((c) => c.word).join(" · ");
		const chips = (extra: (m: Member) => object = () => ({})) =>
			this.order.map((id) => this.member(id)).filter((m): m is Member => !!m).map((m) => this.chip(m, { note: clueOf(m.id) || undefined, dim: !m.connected, ...extra(m) }));
		const timer = this.secs(this.until, now);
		const round = `${t("Round", "Runde")} ${this.round}/${ROUNDS} · ${t("Category", "Kategori")}: ${this.category}`;
		switch (this.phase) {
			case "reveal":
				return { t: "stage", game, title: t("Look at your phone", "Se på telefonen"), sub: t("Everyone has the secret word… except the impostor", "Alle har det hemmelige ordet … bortsett fra impostoren"), big: this.category, timer, players: chips((m) => ({ done: this.ready.has(m.id) })) };
			case "clue": {
				const who = this.speaker ? this.name(this.speaker) : "";
				return { t: "stage", game, title: t(`${who}, give a clue`, `${who}, gi et hint`), sub: round, timer, players: chips((m) => ({ mark: m.id === this.speaker ? "✎" : undefined })) };
			}
			case "vote":
				return { t: "stage", game, title: t("Who is the impostor?", "Hvem er impostoren?"), sub: t("Talk it over, then vote on your phone", "Diskuter, og stem på telefonen"), timer, players: chips((m) => ({ done: this.votes.has(m.id) })) };
			case "guess":
				return { t: "stage", game, title: t(`Caught! ${this.name(this.impostor)} was the impostor`, `Avslørt! ${this.name(this.impostor)} var impostoren`), sub: t("But if they guess the word, they still win…", "Men gjetter de ordet, vinner de likevel …"), timer, players: chips() };
			case "result": {
				const caught = this.accused === this.impostor;
				const guessed = caught && this.guess === this.word;
				const imp = this.name(this.impostor);
				const title = !this.member(this.impostor)?.connected ? t(`${imp} left the game`, `${imp} forlot spillet`)
					: !caught ? t(`${imp} got away with it!`, `${imp} slapp unna!`)
					: guessed ? t(`${imp} was caught, but guessed the word!`, `${imp} ble tatt, men gjettet ordet!`)
					: t(`Caught! ${imp} was the impostor`, `Avslørt! ${imp} var impostoren`);
				const counts = new Map<string, number>();
				for (const target of this.votes.values()) counts.set(target, (counts.get(target) ?? 0) + 1);
				const bars = [...counts].sort((a, b) => b[1] - a[1]).map(([id, n]) => ({ label: this.name(id), value: n, color: this.member(id) ? this.chip(this.member(id)!).color : undefined, mark: id === this.impostor ? "Impostor" : undefined }));
				return {
					t: "stage", game, title, sub: t(`The word was`, `Ordet var`), big: this.word, timer, bars,
					players: chips((m) => ({ score: this.scores.get(m.id) ?? 0, mark: this.gained.get(m.id) ? `+${this.gained.get(m.id)}` : undefined })),
					actions: [{ id: "next", label: this.round >= ROUNDS ? t("Final scores", "Resultater") : t("Next round", "Neste runde") }],
				};
			}
			case "final": {
				const ids = [...new Set([...this.scores.keys(), ...this.order])];
				const bars = ids.map((id) => ({ label: this.name(id), value: this.scores.get(id) ?? 0, color: this.member(id) ? this.chip(this.member(id)!).color : undefined })).sort((a, b) => b.value - a.value);
				const best = bars[0];
				return { t: "stage", game, title: best && best.value > 0 ? t(`${best.label} wins!`, `${best.label} vinner!`) : t("Game over", "Ferdig"), sub: t("Final scores", "Resultater"), bars, actions: this.endChoices() };
			}
		}
	}

	protected card(m: Member, now: number): Card {
		const t = (en: string, no: string) => this.tr(en, no);
		const color = this.chip(m).color;
		if (this.phase === "final") {
			const me = this.scores.get(m.id) ?? 0;
			return { t: "card", title: t("Game over", "Ferdig"), big: t(`${me} points`, `${me} poeng`), color, choices: this.endChoices() };
		}
		if (!this.inRound(m.id)) return { t: "card", title: "Impostor", color, wait: t("You're in from the next round", "Du er med fra neste runde") };
		const imp = m.id === this.impostor;
		const secret = imp ? t("You're the impostor", "Du er impostoren") : this.word;
		const hint = imp ? t(`Category: ${this.category}. Blend in!`, `Kategori: ${this.category}. Gli inn!`) : t(`Category: ${this.category}`, `Kategori: ${this.category}`);
		const timer = this.secs(this.until, now);
		switch (this.phase) {
			case "reveal":
				return {
					t: "card", title: imp ? t("Shh…", "Hysj …") : t("The secret word", "Det hemmelige ordet"), big: secret, color, text: imp ? t(`Category: ${this.category}. Nobody knows you don't know the word. Blend in!`, `Kategori: ${this.category}. Ingen vet at du ikke kan ordet. Gli inn!`) : t(`Category: ${this.category}. One of you doesn't know it.`, `Kategori: ${this.category}. En av dere vet det ikke.`),
					choices: this.ready.has(m.id) ? undefined : [{ id: "ready", label: t("Got it", "Skjønner") }], wait: this.ready.has(m.id) ? t("Waiting for the others…", "Venter på de andre …") : undefined,
				};
			case "clue":
				if (this.speaker === m.id) {
					return {
						t: "card", title: t(`Your turn · ${timer} s`, `Din tur · ${timer} s`), big: secret, color,
						text: imp ? t("Fake it: give a clue that fits the category", "Bløff: gi et hint som passer kategorien") : t("One word that shows you know it, without giving it away", "Ett ord som viser at du kan det, uten å avsløre det"),
						input: { id: "clue", placeholder: t("Your clue", "Ditt hint"), max: 24 },
					};
				}
				return { t: "card", title: hint, big: secret, color, wait: t(`${this.speaker ? this.name(this.speaker) : ""} is giving a clue`, `${this.speaker ? this.name(this.speaker) : ""} gir et hint`) };
			case "vote":
				return {
					t: "card", title: t(`Who's the impostor? · ${timer} s`, `Hvem er impostoren? · ${timer} s`), color, text: imp ? t("Vote for someone else!", "Stem på en annen!") : t(`Your word: ${this.word}`, `Ditt ord: ${this.word}`),
					choices: this.order.filter((id) => id !== m.id && this.member(id)?.connected).map((id) => ({ id: `vote:${id}`, label: this.name(id), on: this.votes.get(m.id) === id, color: this.chip(this.member(id)!).color })),
				};
			case "guess":
				if (imp) return { t: "card", title: t(`Guess the word · ${timer} s`, `Gjett ordet · ${timer} s`), color, text: t(`Category: ${this.category}`, `Kategori: ${this.category}`), choices: this.options.map((w) => ({ id: `guess:${w}`, label: w })) };
				return { t: "card", title: t("Caught them!", "Avslørt!"), big: this.word, color, wait: t(`${this.name(this.impostor)} is guessing the word…`, `${this.name(this.impostor)} gjetter ordet …`) };
			case "result": {
				const got = this.gained.get(m.id) ?? 0;
				return { t: "card", title: got ? t(`+${got} points`, `+${got} poeng`) : t("No points this time", "Ingen poeng denne gangen"), big: this.word, color, text: t(`${this.name(this.impostor)} was the impostor`, `${this.name(this.impostor)} var impostoren`), choices: [{ id: "next", label: t("Next", "Videre") }] };
			}
		}
	}
}
