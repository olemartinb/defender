// The shared screen in a word game: the room sends a Stage (net/party.ts) about once a
// second and this lays it out: a title, a big word or question, the players with their
// clues and ticks, vote bars, and buttons for whoever sits by the screen.
import type { Stage } from "../net/party";

const hex = (c: number) => `#${c.toString(16).padStart(6, "0")}`;
const el = (tag: string, cls: string, text?: string) => {
	const e = document.createElement(tag);
	e.className = cls;
	if (text !== undefined) e.textContent = text;
	return e;
};

export function drawStage(root: HTMLElement, s: Stage, onAction: (id: string) => void) {
	// the same stage with a new time: just move the timer, so the bars don't grow again
	const sig = JSON.stringify({ ...s, timer: undefined });
	const timer = s.timer !== undefined && s.timer > 0 ? String(s.timer) : "";
	const t = root.querySelector(".s-timer") as HTMLElement | null;
	if (root.dataset.sig === sig && t) {
		t.textContent = timer;
		t.hidden = !timer;
		t.className = `s-timer${s.timer !== undefined && s.timer <= 5 ? " low" : ""}`;
		return;
	}
	root.dataset.sig = sig;
	root.innerHTML = "";
	const head = el("div", "s-head");
	head.append(el("span", "s-game", s.game));
	const tm = el("span", `s-timer${s.timer !== undefined && s.timer <= 5 ? " low" : ""}`, timer);
	tm.hidden = !timer;
	head.append(tm);
	root.append(head);
	root.append(el("h2", "s-title", s.title));
	if (s.big) root.append(el("div", "s-big", s.big));
	if (s.sub) root.append(el("p", "s-sub", s.sub));

	if (s.bars?.length) {
		const max = Math.max(1, ...s.bars.map((b) => b.value));
		const box = el("div", "s-bars");
		for (const b of s.bars) {
			const row = el("div", "s-bar");
			if (b.color !== undefined) row.style.setProperty("--c", hex(b.color));
			row.append(el("b", "", b.label));
			const track = el("div", "s-track");
			const fill = el("i", "");
			fill.style.width = `${(b.value / max) * 100}%`;
			track.append(fill);
			row.append(track, el("em", "", String(b.value)));
			if (b.mark) row.append(el("span", "s-mark", b.mark));
			box.append(row);
		}
		root.append(box);
	}

	if (s.players?.length) {
		const box = el("div", "s-players");
		for (const p of s.players) {
			const chip = el("div", `s-chip${p.done ? " done" : ""}${p.dim ? " dim" : ""}`);
			chip.style.setProperty("--c", hex(p.color));
			const name = el("b", "", p.name);
			chip.append(name);
			if (p.done) chip.append(el("span", "s-tick", "✓"));
			if (p.score !== undefined) chip.append(el("em", "", String(p.score)));
			if (p.mark) chip.append(el("span", "s-mark", p.mark));
			if (p.note) chip.append(el("small", "", p.note));
			box.append(chip);
		}
		root.append(box);
	}

	if (s.actions?.length) {
		const box = el("div", "s-actions");
		for (const a of s.actions) {
			const b = el("button", a.id === "lobby" ? "ghost" : "go", a.label) as HTMLButtonElement;
			b.addEventListener("click", () => onAction(a.id));
			box.append(b);
		}
		root.append(box);
	}
}

export const STAGE_CSS = `
#stage{position:fixed;inset:0;z-index:4;overflow:auto;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;padding:clamp(18px,4vw,48px);text-align:center;background:radial-gradient(ellipse at 50% 20%,#4a2614,#1c120d 70%)}
#stage[hidden],#stage [hidden]{display:none!important}
.s-head{position:absolute;top:18px;left:22px;right:22px;display:flex;justify-content:space-between;align-items:center}
.s-game{color:var(--dim);letter-spacing:.12em;text-transform:uppercase;font-size:14px}
.s-timer{min-width:64px;height:64px;border-radius:50%;display:grid;place-items:center;font-size:28px;font-weight:700;border:3px solid var(--gold);color:var(--gold)}
.s-timer.low{border-color:#ff5a5a;color:#ff5a5a;animation:spulse .5s infinite alternate}
@keyframes spulse{to{transform:scale(1.08)}}
.s-title{margin:0;font-size:clamp(28px,4.6vw,58px);line-height:1.1;color:#ffe3bd;max-width:24ch}
.s-big{font-size:clamp(34px,6.5vw,86px);font-weight:700;line-height:1.05;color:var(--gold);text-shadow:0 0 30px #ffcf3a55;max-width:20ch;overflow-wrap:anywhere}
.s-sub{margin:0;color:var(--dim);font-size:clamp(16px,1.8vw,22px)}
.s-players{display:flex;flex-wrap:wrap;gap:12px;justify-content:center;max-width:1100px;margin-top:10px}
.s-chip{position:relative;min-width:150px;max-width:260px;padding:12px 16px;border-radius:16px;border:3px solid var(--c);background:color-mix(in srgb,var(--c) 14%,transparent);display:flex;flex-direction:column;align-items:center;gap:4px}
.s-chip b{font-size:22px;color:var(--c)}
.s-chip small{font-size:20px;color:var(--ink)}
.s-chip em{font-style:normal;font-size:26px;font-weight:700;color:var(--gold)}
.s-chip.done{box-shadow:0 0 22px color-mix(in srgb,var(--c) 60%,transparent)}
.s-chip.dim{opacity:.4}
.s-tick{position:absolute;top:-12px;right:-10px;width:30px;height:30px;border-radius:50%;background:#5cff8f;color:#14301c;font-weight:700;display:grid;place-items:center}
.s-mark{font-size:14px;font-weight:700;color:#1c120d;background:var(--gold);border-radius:999px;padding:2px 10px}
.s-bars{display:grid;gap:10px;width:min(900px,100%);margin-top:6px}
.s-bar{display:grid;grid-template-columns:minmax(80px,180px) 1fr 48px auto;align-items:center;gap:12px;text-align:left}
.s-bar b{font-size:22px;color:var(--c,var(--ink));overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.s-track{height:28px;border-radius:14px;background:rgba(255,255,255,.08);overflow:hidden}
.s-track i{display:block;height:100%;background:var(--c,var(--accent));border-radius:14px;animation:sgrow .7s ease-out}
@keyframes sgrow{from{width:0}}
.s-bar em{font-style:normal;font-size:24px;font-weight:700;color:var(--gold);text-align:right}
.s-actions{display:flex;gap:12px;flex-wrap:wrap;justify-content:center}
.s-actions .ghost{margin-top:18px}
`;
