// The train: a locomotive pulling wagons along y = 0, always rolling towards +x.
// Car and pad positions are offsets from the locomotive's middle (trainX).
import { TRAIN } from "./tuning";

export interface Vec {
	x: number;
	y: number;
}

export type CarKind = "loco" | "wagon";

export interface Car {
	id: number;
	kind: CarKind;
	off: number; // middle of the car, relative to trainX
	len: number;
	hp: number;
	maxHp: number;
	alive: boolean;
}

export interface Pad {
	car: number;
	off: number; // relative to trainX
}

export function buildCars(): Car[] {
	const cars: Car[] = [{ id: 0, kind: "loco", off: 0, len: TRAIN.locoLen, hp: TRAIN.locoHp, maxHp: TRAIN.locoHp, alive: true }];
	let back = -TRAIN.locoLen / 2;
	for (let i = 0; i < TRAIN.wagons; i++) {
		const mid = back - TRAIN.gap - TRAIN.wagonLen / 2;
		cars.push({ id: i + 1, kind: "wagon", off: mid, len: TRAIN.wagonLen, hp: TRAIN.wagonHp, maxHp: TRAIN.wagonHp, alive: true });
		back = mid - TRAIN.wagonLen / 2;
	}
	return cars;
}

export function buildPads(cars: Car[]): Pad[] {
	const pads: Pad[] = [];
	for (const c of cars) {
		if (c.kind !== "wagon") continue;
		pads.push({ car: c.id, off: c.off + TRAIN.padOffset }, { car: c.id, off: c.off - TRAIN.padOffset });
	}
	// the nose: a pad on the engine's front deck, so the front can be defended too
	pads.push({ car: 0, off: cars[0].off + TRAIN.noseOffset });
	return pads;
}

export const HALF_W = TRAIN.width / 2;

// distance from a point to a car's rectangle (0 inside)
export function carDist(c: Car, trainX: number, x: number, y: number) {
	const dx = Math.max(Math.abs(x - (trainX + c.off)) - c.len / 2, 0);
	const dy = Math.max(Math.abs(y) - HALF_W, 0);
	return Math.hypot(dx, dy);
}

// nearest point on a car's rectangle
export function carPoint(c: Car, trainX: number, x: number, y: number): Vec {
	const cx = trainX + c.off;
	return { x: Math.max(cx - c.len / 2, Math.min(cx + c.len / 2, x)), y: Math.max(-HALF_W, Math.min(HALF_W, y)) };
}

// the whole train's length, front to back
export function trainSpan(cars: Car[]) {
	const last = cars[cars.length - 1];
	return { front: cars[0].off + cars[0].len / 2, back: last.off - last.len / 2 };
}
