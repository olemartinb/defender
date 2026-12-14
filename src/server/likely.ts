// Most likely to: the screen asks "Who's most likely to …", everyone votes for a player
// on their phone, and the votes are revealed. You score by voting with the majority.
import type { Card, Stage } from "../net/party";
import { LIKELY, shuffled } from "./content";
import { PartyGame } from "./partygame";
import type { Ctx, GameDef, Member } from "./room";

const ROUNDS = 8;
const VOTE_MS = 25000;
const REVEAL_MS = 8000;

export const LIKELY_GAME: GameDef = {
	id: "likely",
	name: "Most likely to",
	blurb: "Who's most likely to… Vote, then see what everyone thinks",
	min: 3,
	max: 12,
	make: (ctx, now) => new Likely(ctx, now),
};

export class Likely extends PartyGame {
	phase: "vote" | "reveal" | "final" = "vote";
	round = 0;
	until = 0;
	prompt = "";
	order: string[] = [];
	votes = new Map<string, string>();
	top: string[] = [];
	scores = new Map<string, number>();
	titles = new Map<string, number>(); // prompts each player "won"
	private prompts: string[];

	constructor(ctx: Ctx, now: number) {
		super(ctx);
		this.prompts = shuffled(LIKELY[ctx.lang], ctx.rand);
		this.next(now);
	}

	private member(id: string) {
		return this.ctx.members().find((m) => m.id === id);
	}

	private name(id: string) {
		return this.member(id)?.name ?? "?";
	}

	private next(now: number) {
		const players = this.playing();
		if (players.length < LIKELY_GAME.min || this.round >= ROUNDS || !this.prompts.length) {
			this.phase = "final";
			this.over = true;
			this.dirty = true;
			return;
		}
		this.round++;
		this.order = players.map((m) => m.id);
		this.prompt = this.prompts.shift()!;
		this.votes.clear();
		this.top = [];
		this.phase = "vote";
		this.until = now + VOTE_MS;
		this.dirty = true;
	}

	private reveal(now: number) {
		const counts = this.counts();
		const most = Math.max(0, ...counts.values());
		this.top = most > 0 ? [...counts].filter(([, n]) => n === most).map(([id]) => id) : [];
		for (const id of this.top) this.titles.set(id, (this.titles.get(id) ?? 0) + 1);
		// reading the room: a point for voting with the majority
		for (const [voter, target] of this.votes) if (this.top.includes(target)) this.scores.set(voter, (this.scores.get(voter) ?? 0) + 1);
		this.phase = "reveal";
		this.until = now + REVEAL_MS;
		this.dirty = true;
	}

	private counts() {
		const counts = new Map<string, number>();
		for (const [voter, target] of this.votes) if (this.member(voter)?.connected) counts.set(target, (counts.get(target) ?? 0) + 1);
		return counts;
	}

	protected update(now: number) {
		if (this.phase === "vote") {
			const voters = this.order.filter((id) => this.member(id)?.connected);
			if (now >= this.until || voters.every((id) => this.votes.has(id))) this.reveal(now);
		} else if (this.phase === "reveal" && now >= this.until) this.next(now);
	}

	message(m: Member, msg: { t: string; [k: string]: unknown }, now: number) {
		if (msg.t !== "pick" || typeof msg.id !== "string") return;
		if (msg.id === "next" && this.phase === "reveal") { this.until = now; return; }
		if (this.phase === "vote" && this.order.includes(m.id) && msg.id.startsWith("vote:")) {
			const target = msg.id.slice(5);
			if (this.order.includes(target)) { this.votes.set(m.id, target); this.dirty = true; }
		}
	}

	private get lead() {
		return this.tr("Who's most likely to…", "Hvem er mest sannsynlig til å …");
	}

	protected stage(now: number): Stage {
		const t = (en: string, no: string) => this.tr(en, no);
		const game = t("Most likely to", "Mest sannsynlig");
		const sub = `${t("Round", "Runde")} ${this.round}/${ROUNDS}`;
		const members = this.order.map((id) => this.member(id)).filter((m): m is Member => !!m);
		if (this.phase === "vote") {
			return { t: "stage", game, title: this.lead, big: this.prompt, sub, timer: this.secs(this.until, now), players: members.map((m) => this.chip(m, { done: this.votes.has(m.id), dim: !m.connected })) };
		}
		if (this.phase === "reveal") {
			const counts = this.counts();
			const bars = [...counts].sort((a, b) => b[1] - a[1]).map(([id, n]) => ({ label: this.name(id), value: n, color: this.member(id) ? this.chip(this.member(id)!).color : undefined, mark: this.top.includes(id) ? "★" : undefined }));
			const names = listNames(this.top.map((id) => this.name(id)));
			return {
				t: "stage", game, title: names ? t(`${names}!`, `${names}!`) : t("Nobody voted", "Ingen stemte"), big: this.prompt, sub: `${this.lead} · ${sub}`, timer: this.secs(this.until, now), bars,
				players: members.map((m) => this.chip(m, { score: this.scores.get(m.id) ?? 0 })),
				actions: [{ id: "next", label: this.round >= ROUNDS ? t("Final scores", "Resultater") : t("Next question", "Neste spørsmål") }],
			};
		}
		const ids = [...new Set([...this.order, ...this.scores.keys()])];
		const bars = ids.map((id) => ({ label: this.name(id), value: this.scores.get(id) ?? 0, color: this.member(id) ? this.chip(this.member(id)!).color : undefined, mark: (this.titles.get(id) ?? 0) > 0 ? t(`${this.titles.get(id)} titles`, `${this.titles.get(id)} titler`) : undefined })).sort((a, b) => b.value - a.value);
		const best = bars[0];
		return { t: "stage", game, title: best && best.value > 0 ? t(`${best.label} reads the room best!`, `${best.label} leser rommet best!`) : t("Game over", "Ferdig"), sub: t("A point for every vote with the majority", "Ett poeng for hver stemme med flertallet"), bars, actions: this.endChoices() };
	}

	protected card(m: Member, now: number): Card {
		const t = (en: string, no: string) => this.tr(en, no);
		const color = this.chip(m).color;
		if (this.phase === "final") return { t: "card", title: t("Game over", "Ferdig"), big: t(`${this.scores.get(m.id) ?? 0} points`, `${this.scores.get(m.id) ?? 0} poeng`), color, choices: this.endChoices() };
		if (!this.order.includes(m.id)) return { t: "card", title: game(this), color, wait: t("You're in from the next question", "Du er med fra neste spørsmål") };
		if (this.phase === "vote") {
			return {
				t: "card", title: `${this.lead} · ${this.secs(this.until, now)} s`, big: this.prompt, color,
				choices: this.order.filter((id) => this.member(id)?.connected).map((id) => ({ id: `vote:${id}`, label: id === m.id ? t(`${this.name(id)} (you)`, `${this.name(id)} (deg)`) : this.name(id), on: this.votes.get(m.id) === id, color: this.chip(this.member(id)!).color })),
			};
		}
		const mine = this.votes.get(m.id);
		const right = mine !== undefined && this.top.includes(mine);
		return {
			t: "card", title: right ? t("+1 · you read the room", "+1 · du leste rommet") : t("No point this time", "Ingen poeng denne gangen"), big: listNames(this.top.map((id) => this.name(id))) || "–", color,
			text: mine ? t(`You voted ${this.name(mine)}`, `Du stemte på ${this.name(mine)}`) : t("You didn't vote", "Du stemte ikke"), choices: [{ id: "next", label: t("Next", "Videre") }],
		};
	}
}

const game = (g: Likely) => (g.lang === "no" ? "Mest sannsynlig" : "Most likely to");

/** "A", "A & B", "A, B & C". */
function listNames(n: string[]): string {
	return n.length < 2 ? (n[0] ?? "") : `${n.slice(0, -1).join(", ")} & ${n[n.length - 1]}`;
}
