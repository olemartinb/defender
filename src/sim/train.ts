// The train: a locomotive pulling wagons along y = 0, always rolling towards +x.
// Car and pad positions are offsets from the locomotive's middle (trainX).
import { TRAIN, type WagonType } from "./tuning";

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
	type: WagonType; // what the wagon does; the engine is "flat"
}

export interface Pad {
	car: number;
	off: number; // relative to trainX
}

export function buildCars(): Car[] {
	const cars: Car[] = [{ id: 0, kind: "loco", off: 0, len: TRAIN.locoLen, hp: TRAIN.locoHp, maxHp: TRAIN.locoHp, alive: true, type: "flat" }];
	let back = -TRAIN.locoLen / 2;
	for (let i = 0; i < TRAIN.wagons; i++) {
		const mid = back - TRAIN.gap - TRAIN.wagonLen / 2;
		cars.push({ id: i + 1, kind: "wagon", off: mid, len: TRAIN.wagonLen, hp: TRAIN.wagonHp, maxHp: TRAIN.wagonHp, alive: true, type: "flat" });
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

// a new wagon coupled on at the back, and its pads
export function coupleWagon(cars: Car[], type: WagonType): { car: Car; pads: Pad[] } {
	const last = cars[cars.length - 1];
	const off = last.off - last.len / 2 - TRAIN.gap - TRAIN.wagonLen / 2;
	const car: Car = { id: cars.length, kind: "wagon", off, len: TRAIN.wagonLen, hp: TRAIN.wagonHp, maxHp: TRAIN.wagonHp, alive: true, type };
	cars.push(car);
	const offs = type === "turret" ? [2.3, 0, -2.3] : [TRAIN.padOffset, -TRAIN.padOffset];
	return { car, pads: offs.map((o) => ({ car: car.id, off: off + o })) };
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
