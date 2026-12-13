// The map: a square walled compound with a gate in each wall, open dunes around it,
// and a grid with a route map (flow field) that leads every enemy to the Core.
import { CORE_R, GATE_HP, WALL_HP } from "./tuning";

export const HALF = 50; // the map runs from -HALF to HALF on both axes
export const N = HALF * 2; // grid cells per side, 1 m each
export const WALL_IN = 15; // the compound's inside runs from -15 to 15
export const GATE_HALF = 3;
export const SPAWN_EDGE = HALF - 2;

export interface Vec {
	x: number;
	y: number;
}

export type StructKind = "wall" | "gate";

export interface Struct {
	id: number;
	kind: StructKind;
	cells: number[];
	x: number; // centre
	y: number;
	w: number; // size along x and y, for drawing
	h: number;
	hp: number;
	maxHp: number;
	alive: boolean;
}

export const PADS: Vec[] = [
	{ x: -11, y: -11 }, { x: 11, y: -11 }, { x: -11, y: 11 }, { x: 11, y: 11 },
	{ x: -6.5, y: -12 }, { x: 6.5, y: -12 }, { x: -6.5, y: 12 }, { x: 6.5, y: 12 },
	{ x: -12, y: -6.5 }, { x: -12, y: 6.5 }, { x: 12, y: -6.5 }, { x: 12, y: 6.5 },
	{ x: -6, y: -6 }, { x: 6, y: -6 }, { x: -6, y: 6 }, { x: 6, y: 6 },
];

export const cellCoord = (v: number) => Math.min(N - 1, Math.max(0, Math.floor(v + HALF)));
export const cellAt = (x: number, y: number) => cellCoord(y) * N + cellCoord(x);
export const cellCenter = (i: number) => i - HALF + 0.5;
export const cellX = (c: number) => cellCenter(c % N);
export const cellY = (c: number) => cellCenter(Math.floor(c / N));

const LO = cellCoord(-WALL_IN - 0.5); // wall row/column on the low side
const HI = cellCoord(WALL_IN + 0.5);

// Builds the walls and gates. Each side: three wall sections, a gate, three wall sections.
export function buildStructs(): Struct[] {
	const out: Struct[] = [];
	const along: number[] = [];
	for (let k = LO; k <= HI; k++) along.push(k);
	const sideRanges = (from: number, to: number) => {
		// cut the run [from..to] into sections, with the gate in the middle
		const ranges: { kind: StructKind; ks: number[] }[] = [];
		const ks = along.filter((k) => k >= from && k <= to);
		const isGate = (k: number) => Math.abs(cellCenter(k)) < GATE_HALF;
		const before = ks.filter((k) => !isGate(k) && cellCenter(k) < 0);
		const gate = ks.filter(isGate);
		const after = ks.filter((k) => !isGate(k) && cellCenter(k) > 0);
		const chunk = (arr: number[]) => {
			const n = 3, size = Math.ceil(arr.length / n);
			for (let i = 0; i < arr.length; i += size) ranges.push({ kind: "wall", ks: arr.slice(i, i + size) });
		};
		chunk(before);
		ranges.push({ kind: "gate", ks: gate });
		chunk(after);
		return ranges;
	};
	// horizontal walls (south and north) own the corners
	for (const j of [LO, HI]) {
		for (const r of sideRanges(LO, HI)) out.push(makeStruct(out.length, r.kind, r.ks.map((i) => j * N + i)));
	}
	// vertical walls (west and east) skip the corners
	for (const i of [LO, HI]) {
		for (const r of sideRanges(LO + 1, HI - 1)) out.push(makeStruct(out.length, r.kind, r.ks.map((j) => j * N + i)));
	}
	return out;
}

function makeStruct(id: number, kind: StructKind, cells: number[]): Struct {
	const xs = cells.map(cellX), ys = cells.map(cellY);
	const minX = Math.min(...xs) - 0.5, maxX = Math.max(...xs) + 0.5;
	const minY = Math.min(...ys) - 0.5, maxY = Math.max(...ys) + 0.5;
	const maxHp = kind === "gate" ? GATE_HP : WALL_HP;
	return { id, kind, cells, x: (minX + maxX) / 2, y: (minY + maxY) / 2, w: maxX - minX, h: maxY - minY, hp: maxHp, maxHp, alive: true };
}

// Costs for routing: going through a structure is possible but expensive, so enemies
// prefer gates (cheaper) and open breaches (cheapest) and attack whatever blocks them.
const COST_GATE = 25;
const COST_WALL = 70;

export class Field {
	dist = new Float64Array(N * N);
	next = new Int32Array(N * N); // the neighbour cell to step into, -1 at the Core
	private heap = new MinHeap();

	compute(cellStruct: Int16Array, structs: Struct[]) {
		const { dist, next, heap } = this;
		dist.fill(Infinity);
		next.fill(-1);
		heap.clear();
		for (let c = 0; c < N * N; c++) {
			if (Math.hypot(cellX(c), cellY(c)) <= CORE_R + 0.8) {
				dist[c] = 0;
				heap.push(c, 0);
			}
		}
		const cost = (c: number) => {
			const s = cellStruct[c];
			if (s < 0 || !structs[s].alive) return 1;
			return structs[s].kind === "gate" ? COST_GATE : COST_WALL;
		};
		while (heap.size) {
			const d = heap.topPriority();
			const c = heap.pop();
			if (d > dist[c]) continue;
			const ci = c % N, cj = (c - ci) / N;
			for (let dj = -1; dj <= 1; dj++) {
				for (let di = -1; di <= 1; di++) {
					if (!di && !dj) continue;
					const ni = ci + di, nj = cj + dj;
					if (ni < 0 || nj < 0 || ni >= N || nj >= N) continue;
					const n = nj * N + ni;
					const nd = d + cost(n) * (di && dj ? Math.SQRT2 : 1);
					if (nd < dist[n]) {
						dist[n] = nd;
						heap.push(n, nd);
					}
				}
			}
		}
		// each cell points at its cheapest neighbour
		for (let c = 0; c < N * N; c++) {
			if (dist[c] === 0) continue;
			const ci = c % N, cj = (c - ci) / N;
			let best = -1, bestD = dist[c];
			for (let dj = -1; dj <= 1; dj++) {
				for (let di = -1; di <= 1; di++) {
					if (!di && !dj) continue;
					const ni = ci + di, nj = cj + dj;
					if (ni < 0 || nj < 0 || ni >= N || nj >= N) continue;
					const n = nj * N + ni;
					if (dist[n] < bestD) {
						bestD = dist[n];
						best = n;
					}
				}
			}
			next[c] = best;
		}
	}
}

class MinHeap {
	private items: number[] = [];
	private prio: number[] = [];
	get size() {
		return this.items.length;
	}
	clear() {
		this.items.length = 0;
		this.prio.length = 0;
	}
	topPriority() {
		return this.prio[0];
	}
	push(item: number, p: number) {
		const { items, prio } = this;
		let i = items.length;
		items.push(item);
		prio.push(p);
		while (i > 0) {
			const parent = (i - 1) >> 1;
			if (prio[parent] <= p) break;
			items[i] = items[parent];
			prio[i] = prio[parent];
			i = parent;
		}
		items[i] = item;
		prio[i] = p;
	}
	pop(): number {
		const { items, prio } = this;
		const top = items[0];
		const lastItem = items.pop()!;
		const lastP = prio.pop()!;
		const n = items.length;
		if (n) {
			let i = 0;
			for (;;) {
				const l = 2 * i + 1, r = l + 1;
				let m = i, mp = lastP;
				if (l < n && prio[l] < mp) { m = l; mp = prio[l]; }
				if (r < n && prio[r] < mp) { m = r; mp = prio[r]; }
				if (m === i) break;
				items[i] = items[m];
				prio[i] = prio[m];
				i = m;
			}
			items[i] = lastItem;
			prio[i] = lastP;
		}
		return top;
	}
}
