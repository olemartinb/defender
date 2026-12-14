// What the text games share: they say what the shared screen (a Stage) and each player's
// own screen (a Card) look like right now, and this sends them out when they change, and
// every second anyway so a reconnecting phone catches up and the timer counts down.
import type { Card, Choice, Lang, Stage, StagePlayer } from "../net/party";
import { colorOf, type Ctx, type GameServer, type Member } from "./room";

const RESEND_MS = 1000;

export abstract class PartyGame implements GameServer {
	over = false;
	protected dirty = true;
	private cardsSent = new Map<string, string>();
	private stageSent = "";
	private lastFlush = -1e9;

	constructor(protected ctx: Ctx) {}

	protected abstract stage(now: number): Stage;
	protected abstract card(m: Member, now: number): Card;
	protected abstract update(now: number): void;
	abstract message(m: Member, msg: { t: string; [k: string]: unknown }, now: number): void;

	// a line in the room's language
	protected tr(en: string, no: string) {
		return this.ctx.lang === "no" ? no : en;
	}

	get lang(): Lang {
		return this.ctx.lang;
	}

	// everyone who can play right now
	protected playing() {
		return this.ctx.members().filter((m) => m.connected && m.plays).sort((a, b) => a.slot - b.slot);
	}

	protected chip(m: Member, extra: Partial<StagePlayer> = {}): StagePlayer {
		return { name: m.name, color: colorOf(m), ...extra };
	}

	protected secs(until: number, now: number) {
		return Math.max(0, Math.ceil((until - now) / 1000));
	}

	protected endChoices(): Choice[] {
		return [{ id: "again", label: this.tr("Play again", "Spill igjen") }, { id: "lobby", label: this.tr("Pick another game", "Velg et annet spill") }];
	}

	join(m: Member, _now: number) {
		this.cardsSent.delete(m.id);
		this.dirty = true;
	}

	leave(_m: Member, _now: number) {
		this.dirty = true;
	}

	tick(now: number) {
		this.update(now);
		if (!this.dirty && now - this.lastFlush < RESEND_MS) return;
		const resend = now - this.lastFlush >= RESEND_MS;
		this.dirty = false;
		this.lastFlush = now;
		const stage = JSON.stringify(this.stage(now));
		if (resend || stage !== this.stageSent) {
			this.stageSent = stage;
			this.ctx.raw("@view", stage);
		}
		for (const m of this.ctx.members()) {
			if (!m.connected || !m.plays) continue;
			const card = JSON.stringify(this.card(m, now));
			if (!resend && this.cardsSent.get(m.id) === card) continue;
			this.cardsSent.set(m.id, card);
			this.ctx.raw(m.id, card);
		}
	}
}
