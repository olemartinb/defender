// Small synthesized sound effects: no files to download.
export class Sfx {
	private ctx: AudioContext | null = null;
	private master: GainNode | null = null;
	private noise: AudioBuffer | null = null;
	private last = new Map<string, number>();
	muted = false;

	start() {
		if (this.ctx) { void this.ctx.resume(); return; }
		try {
			this.ctx = new AudioContext();
			this.master = this.ctx.createGain();
			this.master.gain.value = 0.5;
			this.master.connect(this.ctx.destination);
			const len = this.ctx.sampleRate * 0.5;
			this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
			const d = this.noise.getChannelData(0);
			for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
		} catch {
			this.ctx = null;
		}
	}

	setMuted(m: boolean) {
		this.muted = m;
		if (this.master) this.master.gain.value = m ? 0 : 0.5;
	}

	suspend() { void this.ctx?.suspend(); }
	resume() { void this.ctx?.resume(); }

	// limits how often one sound can start, so a crowd doesn't turn into noise
	private gate(name: string, gapMs: number) {
		const now = performance.now();
		if (now - (this.last.get(name) ?? 0) < gapMs) return false;
		this.last.set(name, now);
		return true;
	}

	private tone(type: OscillatorType, f0: number, f1: number, dur: number, vol: number, delay = 0) {
		const c = this.ctx, m = this.master;
		if (!c || !m || this.muted) return;
		const t = c.currentTime + delay;
		const o = c.createOscillator(), g = c.createGain();
		o.type = type;
		o.frequency.setValueAtTime(f0, t);
		o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
		g.gain.setValueAtTime(vol, t);
		g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
		o.connect(g).connect(m);
		o.start(t);
		o.stop(t + dur + 0.02);
	}

	private burst(dur: number, vol: number, freq: number, q = 1) {
		const c = this.ctx, m = this.master;
		if (!c || !m || !this.noise || this.muted) return;
		const t = c.currentTime;
		const s = c.createBufferSource();
		s.buffer = this.noise;
		const f = c.createBiquadFilter();
		f.type = "lowpass";
		f.frequency.setValueAtTime(freq, t);
		f.frequency.exponentialRampToValueAtTime(Math.max(40, freq * 0.15), t + dur);
		f.Q.value = q;
		const g = c.createGain();
		g.gain.setValueAtTime(vol, t);
		g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
		s.connect(f).connect(g).connect(m);
		s.start(t);
		s.stop(t + dur);
	}

	shot() { if (this.gate("shot", 60)) { this.tone("square", 900, 320, 0.05, 0.05); this.burst(0.04, 0.06, 4000); } }
	tower() { if (this.gate("tower", 70)) this.tone("sawtooth", 1300, 500, 0.05, 0.03); }
	death() { if (this.gate("death", 45)) this.burst(0.12, 0.12, 1800, 4); }
	boom(big: boolean) {
		this.burst(big ? 1.1 : 0.5, big ? 0.6 : 0.35, big ? 1500 : 1100);
		this.tone("sine", big ? 120 : 160, 35, big ? 0.9 : 0.4, big ? 0.5 : 0.3);
	}
	// bigger coins ring lower and longer, gems chime
	coin(v = 1) {
		if (!this.gate("coin", 40)) return;
		if (v >= 10) { [1320, 1760, 2200, 2640].forEach((f, i) => this.tone("sine", f, f, 0.14, 0.09, i * 0.05)); return; }
		const base = v >= 5 ? 880 : v >= 2 ? 1050 : 1250;
		this.tone("triangle", base, base, 0.06, 0.08);
		this.tone("triangle", base * 1.5, base * 1.5, v >= 5 ? 0.2 : 0.09, 0.07, 0.05);
		if (v >= 5) this.tone("triangle", base * 2, base * 2, 0.2, 0.06, 0.1);
	}
	build() { [520, 660, 880].forEach((f, i) => this.tone("triangle", f, f, 0.12, 0.12, i * 0.06)); }
	denied() { this.tone("square", 200, 140, 0.15, 0.08); }
	wave(boss: boolean) {
		this.tone("sawtooth", boss ? 82 : 110, boss ? 70 : 104, 1.1, 0.22);
		this.tone("sawtooth", boss ? 123 : 165, boss ? 104 : 156, 1.1, 0.14);
	}
	cleared() { [660, 880, 1100, 1320].forEach((f, i) => this.tone("triangle", f, f, 0.18, 0.12, i * 0.08)); }
	hurt() { if (this.gate("hurt", 250)) this.tone("sine", 220, 90, 0.18, 0.25); }
	breach() { this.burst(0.8, 0.4, 700); this.tone("sawtooth", 140, 60, 0.6, 0.15); }
	pulse() { if (this.gate("pulse", 120)) this.tone("sine", 1500, 600, 0.25, 0.05); }
	strike() { this.tone("sine", 2000, 300, 0.9, 0.12); }
}
