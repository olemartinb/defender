// Draws a player's private card (net/party.ts) on a phone or a PC player's screen:
// a title, a big word, some text, buttons to pick from and a text box. The room re-sends
// cards every second, so parts are only rebuilt when they change, and a half-typed
// answer survives.
import type { Card, PartyMsg } from "../net/party";

const hex = (c: number) => `#${c.toString(16).padStart(6, "0")}`;

export class CardView {
	private els: Record<"title" | "big" | "text" | "choices" | "wait", HTMLElement>;
	private form: HTMLFormElement;
	private field: HTMLInputElement;
	private choicesSig = "";
	private inputId = "";

	constructor(readonly root: HTMLElement, private send: (m: PartyMsg) => void) {
		root.classList.add("cardview");
		root.innerHTML = `<div class="c-title"></div><div class="c-big"></div><div class="c-text"></div><div class="c-choices"></div><form class="c-input" autocomplete="off"><input maxlength="24" enterkeyhint="send"><button type="submit">Send</button></form><div class="c-wait"></div>`;
		const q = (c: string) => root.querySelector(`.${c}`) as HTMLElement;
		this.els = { title: q("c-title"), big: q("c-big"), text: q("c-text"), choices: q("c-choices"), wait: q("c-wait") };
		this.form = q("c-input") as HTMLFormElement;
		this.field = this.form.querySelector("input")!;
		this.form.addEventListener("submit", (e) => {
			e.preventDefault();
			const value = this.field.value.trim();
			if (!value || !this.inputId) return;
			this.send({ t: "text", id: this.inputId, value });
			this.field.value = "";
			this.field.blur();
			navigator.vibrate?.(20);
		});
		this.els.choices.addEventListener("pointerdown", (e) => {
			const b = (e.target as HTMLElement).closest("button");
			if (!b || b.disabled) return;
			e.preventDefault();
			// show a vote or a game pick at once; the room's next card confirms it
			const id = b.dataset.id!, k = id.indexOf(":");
			if (k > 0 && !id.startsWith("lang:")) {
				for (const o of this.els.choices.querySelectorAll("button")) if (o.dataset.id!.startsWith(id.slice(0, k + 1))) o.classList.remove("on");
				b.classList.add("on");
			}
			this.send({ t: "pick", id });
			navigator.vibrate?.(20);
		});
	}

	show(card: Card) {
		const { title, big, text, wait } = this.els;
		title.textContent = card.title ?? "";
		big.textContent = card.big ?? "";
		big.hidden = !card.big;
		text.textContent = card.text ?? "";
		text.hidden = !card.text;
		wait.textContent = card.wait ?? "";
		wait.hidden = !card.wait;
		if (card.color !== undefined) this.root.style.setProperty("--me", hex(card.color));
		const sig = JSON.stringify(card.choices ?? []);
		if (sig !== this.choicesSig) {
			this.choicesSig = sig;
			const box = this.els.choices;
			box.innerHTML = "";
			for (const c of card.choices ?? []) {
				const b = document.createElement("button");
				b.type = "button";
				b.dataset.id = c.id;
				b.className = c.on ? "on" : "";
				b.disabled = !!c.off;
				if (c.color !== undefined) b.style.setProperty("--c", hex(c.color));
				const l = document.createElement("b");
				l.textContent = c.label;
				b.append(l);
				if (c.sub) { const s = document.createElement("small"); s.textContent = c.sub; b.append(s); }
				box.append(b);
			}
		}
		const id = card.input?.id ?? "";
		this.form.hidden = !card.input;
		if (card.input) {
			this.field.placeholder = card.input.placeholder;
			this.field.maxLength = card.input.max;
			if (id !== this.inputId) this.field.value = "";
		}
		this.inputId = id;
	}
}

export const CARD_CSS = `
.cardview{display:flex;flex-direction:column;gap:12px;text-align:center}
.cardview .c-title{color:var(--dim);font-size:15px;letter-spacing:.02em}
.cardview .c-big{font-size:clamp(30px,9vw,54px);font-weight:700;line-height:1.05;color:var(--me);text-shadow:0 0 24px color-mix(in srgb,var(--me) 45%,transparent);overflow-wrap:anywhere}
.cardview .c-text{color:var(--ink);font-size:16px}
.cardview .c-wait{color:var(--dim);font-size:16px;animation:cpulse 1.4s ease-in-out infinite alternate}
@keyframes cpulse{to{opacity:.5}}
.cardview .c-choices{display:grid;gap:8px}
.cardview .c-choices button{background:rgba(255,255,255,.07);border:1px solid var(--edge);border-left:6px solid var(--c,var(--edge));border-radius:14px;padding:12px 14px;min-height:54px;text-align:left;font-size:18px;touch-action:manipulation}
.cardview .c-choices button small{display:block;color:var(--dim);font-size:13px;font-weight:400}
.cardview .c-choices button.on{background:color-mix(in srgb,var(--me) 28%,transparent);border-color:var(--me);box-shadow:0 0 0 2px var(--me) inset}
.cardview .c-choices button:disabled{opacity:.45}
.cardview .c-choices button[data-id=start],.cardview .c-choices button[data-id=again],.cardview .c-choices button[data-id=ready]{background:var(--accent);color:#1c120d;border:0;text-align:center;font-weight:700}
.cardview .c-input{display:flex;gap:8px}
.cardview .c-input input{flex:1;background:rgba(255,255,255,.08);border:1px solid var(--edge);border-radius:12px;padding:12px;font-size:20px;color:var(--ink);-webkit-user-select:text;user-select:text}
.cardview .c-input button{background:var(--accent);border:0;border-radius:12px;padding:0 18px;font-weight:700;color:#1c120d;font-size:18px}
`;
