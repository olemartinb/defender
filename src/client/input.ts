// Turns keyboard, mouse, touch and gamepad into one PlayerInput per game step.
import type { Command, PlayerInput } from "../sim/game";

type Vec = { x: number; y: number };

interface Stick {
	id: number;
	ox: number;
	oy: number;
	dx: number;
	dy: number;
}

const STICK_R = 55;

export class Input {
	keys = new Set<string>();
	mouse = { x: 0, y: 0, down: false, seen: false };
	touch = false;
	private abilityLatch = false;
	private ultLatch = false;
	private dashLatch = false;
	private cmds: Command[] = [];
	private left: Stick | null = null;
	private right: Stick | null = null;
	onKey: (key: string) => void = () => {};

	constructor(el: HTMLElement, private stickL: HTMLElement, private stickR: HTMLElement) {
		addEventListener("keydown", (e) => {
			if (e.repeat) return;
			const k = e.key.toLowerCase();
			this.keys.add(k);
			if (k === "q") this.abilityLatch = true;
			if (k === "e") this.ultLatch = true;
			if (k === "shift") this.dashLatch = true;
			if ([" ", "arrowup", "arrowdown", "arrowleft", "arrowright"].includes(k)) e.preventDefault();
			this.onKey(k);
		});
		addEventListener("keyup", (e) => this.keys.delete(e.key.toLowerCase()));
		addEventListener("blur", () => { this.keys.clear(); this.mouse.down = false; });
		el.addEventListener("mousemove", (e) => { this.mouse.x = e.clientX; this.mouse.y = e.clientY; this.mouse.seen = true; });
		el.addEventListener("mousedown", (e) => { if (e.button === 0) this.mouse.down = true; if (e.button === 2) this.abilityLatch = true; });
		addEventListener("mouseup", (e) => { if (e.button === 0) this.mouse.down = false; });
		el.addEventListener("contextmenu", (e) => e.preventDefault());

		// twin thumbsticks: left half moves, right half aims and fires
		el.addEventListener("touchstart", (e) => {
			e.preventDefault();
			this.setTouch(true);
			for (const t of Array.from(e.changedTouches)) {
				const s: Stick = { id: t.identifier, ox: t.clientX, oy: t.clientY, dx: 0, dy: 0 };
				if (t.clientX < innerWidth / 2) { if (!this.left) this.left = s; }
				else if (!this.right) this.right = s;
			}
			this.showSticks();
		}, { passive: false });
		el.addEventListener("touchmove", (e) => {
			e.preventDefault();
			for (const t of Array.from(e.changedTouches)) {
				for (const s of [this.left, this.right]) {
					if (s && s.id === t.identifier) {
						let dx = t.clientX - s.ox, dy = t.clientY - s.oy;
						const d = Math.hypot(dx, dy);
						if (d > STICK_R) {
							// drag the stick's centre along so it never feels stuck
							s.ox += (dx / d) * (d - STICK_R);
							s.oy += (dy / d) * (d - STICK_R);
							dx = t.clientX - s.ox;
							dy = t.clientY - s.oy;
						}
						s.dx = dx / STICK_R;
						s.dy = dy / STICK_R;
					}
				}
			}
			this.showSticks();
		}, { passive: false });
		const end = (e: TouchEvent) => {
			for (const t of Array.from(e.changedTouches)) {
				if (this.left?.id === t.identifier) this.left = null;
				if (this.right?.id === t.identifier) this.right = null;
			}
			this.showSticks();
		};
		el.addEventListener("touchend", end);
		el.addEventListener("touchcancel", end);
		if (matchMedia("(pointer: coarse)").matches) this.setTouch(true);
	}

	private setTouch(on: boolean) {
		if (this.touch === on) return;
		this.touch = on;
		document.body.classList.toggle("touch", on);
	}

	private showSticks() {
		const place = (el: HTMLElement, s: Stick | null, side: "left" | "right") => {
			const knob = el.firstElementChild as HTMLElement;
			if (s) {
				el.style.left = `${s.ox - 65}px`;
				el.style.top = `${s.oy - 65}px`;
				el.style.right = "auto";
				el.style.bottom = "auto";
				el.style.opacity = "1";
				knob.style.transform = `translate(${s.dx * STICK_R}px, ${s.dy * STICK_R}px)`;
			} else {
				el.style.left = side === "left" ? "24px" : "auto";
				el.style.right = side === "right" ? "24px" : "auto";
				el.style.top = "auto";
				el.style.bottom = "max(24px, env(safe-area-inset-bottom))";
				el.style.opacity = "0.6";
				knob.style.transform = "";
			}
		};
		place(this.stickL, this.left, "left");
		place(this.stickR, this.right, "right");
	}

	pressAbility() { this.abilityLatch = true; }
	pressUlt() { this.ultLatch = true; }
	pressDash() { this.dashLatch = true; }
	push(c: Command) { this.cmds.push(c); }

	// one input for the next game step; presses are kept until a step takes them
	sample(hero: Vec | null, mouseWorld: Vec | null, autoTarget: () => Vec | null): PlayerInput {
		let mx = 0, my = 0;
		const k = this.keys;
		if (k.has("w") || k.has("arrowup")) my += 1;
		if (k.has("s") || k.has("arrowdown")) my -= 1;
		if (k.has("a") || k.has("arrowleft")) mx -= 1;
		if (k.has("d") || k.has("arrowright")) mx += 1;
		let ax = 0, ay = 0, fire = false;
		if (hero) { ax = hero.x; ay = hero.y + 5; }
		if (mouseWorld && this.mouse.seen && !this.touch) {
			ax = mouseWorld.x;
			ay = mouseWorld.y;
			fire = this.mouse.down || k.has(" ");
		}

		const pad = navigator.getGamepads?.().find((g) => g && g.connected);
		if (pad) {
			const dz = (v: number) => (Math.abs(v) < 0.18 ? 0 : v);
			mx += dz(pad.axes[0] ?? 0);
			my -= dz(pad.axes[1] ?? 0);
			const rx = dz(pad.axes[2] ?? 0), ry = dz(pad.axes[3] ?? 0);
			if (hero && Math.hypot(rx, ry) > 0.3) {
				ax = hero.x + rx * 10;
				ay = hero.y - ry * 10;
				fire = true;
			}
			if (pad.buttons[7]?.pressed) fire = true;
			if (pad.buttons[4]?.pressed || pad.buttons[2]?.pressed) this.abilityLatch = true;
			if (pad.buttons[5]?.pressed || pad.buttons[3]?.pressed) this.ultLatch = true;
			if (pad.buttons[1]?.pressed || pad.buttons[6]?.pressed) this.dashLatch = true;
		}

		if (this.touch) {
			if (this.left) { mx = this.left.dx; my = -this.left.dy; }
			if (hero && this.right && Math.hypot(this.right.dx, this.right.dy) > 0.25) {
				ax = hero.x + this.right.dx * 12;
				ay = hero.y - this.right.dy * 12;
				fire = true;
			} else if (hero) {
				// gentle help on phones: aim and fire at the nearest enemy in range
				const t = autoTarget();
				if (t) { ax = t.x; ay = t.y; fire = true; }
			}
		}

		const out: PlayerInput = { mx, my, ax, ay, fire, ability: this.abilityLatch, ult: this.ultLatch, dash: this.dashLatch, cmds: this.cmds };
		this.abilityLatch = false;
		this.ultLatch = false;
		this.dashLatch = false;
		this.cmds = [];
		return out;
	}
}
