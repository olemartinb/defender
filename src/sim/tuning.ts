// Every gameplay number lives here, so balancing never means hunting through code.

export type TowerKind = "blaster" | "flamer" | "frost" | "ballista";
export type EnemyKind = "skitter" | "brute" | "spitter" | "boomer" | "brood";
// what kind of harm a hit does; the Swarm learns to resist whatever hurt it most
export type DamageKind = "kinetic" | "fire" | "frost" | "blast" | "pierce";
export const DAMAGE_KINDS: DamageKind[] = ["kinetic", "fire", "frost", "blast", "pierce"];

export const TICK_HZ = 30;
export const DT = 1 / TICK_HZ;

export const WAVES = 10;
export const BOSS_WAVES = [5, 10];
export const START_COINS = 100;
export const FIRST_BREAK = 25; // seconds to build before wave 1
export const BREAK = 14; // seconds between waves (the junction vote)
export const MAX_ENEMIES = 400;
export const WAVE_BONUS = (wave: number) => 15 + 4 * wave;

// the train
export const TRAIN = {
	speed: 2.2, // metres a second, always rolling
	wagons: 5,
	locoLen: 8,
	wagonLen: 7,
	gap: 1,
	width: 4.4,
	locoHp: 3000,
	wagonHp: 900,
	padOffset: 1.8, // two pads per wagon, this far either side of its middle
	noseOffset: 2.6, // one pad on the engine's front deck
	ploughDps: 70, // damage a second to anything shoved along by the plough
	leftBehind: 40, // a hero this far from the train gets a warning
	despawn: 95, // enemies this far from the train give up
};
export const JOURNEY_M = 1300; // shown as distance to Haven; the win is still clearing wave 10

export const COIN_LIFE = 15;
export const COIN_PULL = 3.5;
export const COIN_GRAB = 0.9;
export const COIN_PULL_SPEED = 16;
// coin looks by value: copper 1, silver 2-4, gold 5-9, gem 10+
export const COIN_TIERS = [1, 2, 5, 10];
export const coinTier = (v: number) => (v >= 10 ? 3 : v >= 5 ? 2 : v >= 2 ? 1 : 0);

export const REPAIR_COST = 20;
export const REPAIR_FRACTION = 0.35;
export const SELL_REFUND = 0.5;

export const HERO = {
	hp: 120,
	speed: 11.5,
	r: 0.6,
	regenDelay: 4,
	regen: 12,
	respawn: 5,
	fireRate: 9,
	bulletSpeed: 70,
	bulletDmg: 14, // the base gun; see GUN for upgrades
	range: 24,
	spread: 0.035,
	grenadeCd: 6,
	grenadeRange: 14,
	grenadeRadius: 4.2,
	grenadeDmg: 90,
	grenadeFuse: 0.55,
	ultPerKill: 0.025,
	ultRadius: 8,
	ultDmg: 450,
	ultDelay: 1,
	padReach: 2.2,
	repairReach: 1.5,
};

// the hero's gun, bought up a level at a time from anywhere
export interface GunLevel {
	name: string;
	cost: number; // to reach this level
	dmg: number;
	rate: number; // shots a second
	shots: number; // bullets per shot, fanned out
	pierce: number; // extra enemies each bullet passes through
}
export const GUN: GunLevel[] = [
	{ name: "Rifle", cost: 0, dmg: 14, rate: 9, shots: 1, pierce: 0 },
	{ name: "Heavy Rifle", cost: 50, dmg: 19, rate: 10, shots: 1, pierce: 0 },
	{ name: "Twin Rifle", cost: 90, dmg: 19, rate: 10, shots: 2, pierce: 0 },
	{ name: "Piercer", cost: 140, dmg: 23, rate: 11, shots: 2, pierce: 1 },
	{ name: "Storm Gun", cost: 200, dmg: 26, rate: 12, shots: 3, pierce: 2 },
];
export const GUN_FAN = 0.09; // radians between bullets of one shot

export interface EnemyStats {
	hp: number;
	speed: number;
	r: number;
	dps: number; // against the train
	heroDps: number;
	coins: number;
	towerMult: number; // share of tower damage it takes
	aggro: number; // turns on heroes this close (0 = never)
}

export const ENEMY: Record<EnemyKind, EnemyStats> = {
	skitter: { hp: 22, speed: 5.2, r: 0.45, dps: 9, heroDps: 9, coins: 1, towerMult: 1, aggro: 5 },
	brute: { hp: 260, speed: 2.9, r: 0.95, dps: 40, heroDps: 22, coins: 6, towerMult: 0.25, aggro: 4 },
	spitter: { hp: 50, speed: 3.6, r: 0.55, dps: 0, heroDps: 0, coins: 3, towerMult: 1, aggro: 0 },
	boomer: { hp: 40, speed: 4.6, r: 0.6, dps: 0, heroDps: 0, coins: 2, towerMult: 1, aggro: 3 },
	brood: { hp: 3200, speed: 3.0, r: 2, dps: 80, heroDps: 30, coins: 60, towerMult: 0.1, aggro: 5 },
};

export const SPITTER = { range: 12, shotCd: 1.7, shotDmg: 10, shotSpeed: 14 };
export const BOOMER = { blast: 3.5, trainDmg: 160, heroDmg: 30 };
export const BROOD = { spawnCd: 5, spawnN: 5 };

export interface TowerStats {
	cost: number[]; // build, then each upgrade
	range: number[];
}

export const TOWER: Record<TowerKind, TowerStats> = {
	blaster: { cost: [30, 40, 70], range: [16, 17, 18] },
	flamer: { cost: [45, 55, 90], range: [8, 8.5, 9] },
	frost: { cost: [35, 40, 70], range: [9, 10, 11] },
	ballista: { cost: [40, 50, 85], range: [20, 22, 24] },
};
export const BLASTER = { rate: [2.5, 3.2, 4.2], dmg: [16, 24, 36] };
export const FLAMER = { dps: [40, 60, 90], cone: 0.55 };
// heavy bolts that go through every enemy in a line and crack armour (Brutes, the Broodmother)
export const BALLISTA = { rate: [0.8, 1, 1.25], dmg: [45, 70, 105], width: 0.5, armour: 0.6 };
export const FROST = { period: 1, dmg: [5, 8, 12], slow: [0.5, 0.45, 0.4], slowTime: 1.6, bossSlow: 0.8 };

// combos
export const COMBO = {
	steamRadius: 2.8, // fire on a frozen enemy bursts into steam
	steamDmg: 45,
	steamCd: 1.2,
	shatter: 1.5, // blasts hit frozen enemies harder
	mannedBoost: 1.6, // a hero standing on a tower's pad makes it fire faster
	twinWindow: 2.5, // two strikes this close in time and space set off a twin strike
	twinDist: 14,
	twinRadius: 15,
	twinDmg: 700,
	streakGap: 1.6, // seconds between kills to keep a streak going
	streaks: [
		{ at: 15, coins: 10, name: "Rampage" },
		{ at: 40, coins: 25, name: "Unstoppable" },
		{ at: 80, coins: 50, name: "Swarm Breaker" },
	],
};

// the Swarm adapts: after each wave it hardens against the damage that hurt it most
export const ADAPT = { minShare: 0.4, step: 0.2, max: 0.5, decay: 0.1 };

// routes offered at each junction
export interface Route {
	id: string;
	name: string;
	blurb: string;
	count: number; // enemy count multiplier
	coins: number; // coin multiplier
	repair: number; // share of every car's health restored when you take it
	bonus: number; // coins each, up front
	tint: number; // ground colour
}
export const ROUTES: Route[] = [
	{ id: "dunes", name: "Dune Sea", blurb: "The usual", count: 1, coins: 1, repair: 0, bonus: 0, tint: 0xe2a86c },
	{ id: "canyon", name: "Bone Canyon", blurb: "More swarm, more coins", count: 1.4, coins: 1.6, repair: 0, bonus: 0, tint: 0xc77d55 },
	{ id: "oasis", name: "Oasis", blurb: "Repairs the train, smaller wave", count: 0.85, coins: 1, repair: 0.3, bonus: 0, tint: 0xb9b36d },
	{ id: "scrap", name: "Scrapyard", blurb: "+40 coins each, but Brutes", count: 1.1, coins: 1, repair: 0, bonus: 40, tint: 0x9d8d7d },
	{ id: "glass", name: "Glass Flats", blurb: "Fast and open, coins x1.3", count: 1.2, coins: 1.3, repair: 0, bonus: 0, tint: 0xd9c9a8 },
];

// more players: more enemies, a little more health each
const COUNT_MULT = [1, 1.6, 2.2, 2.8];
const HP_MULT = [1, 1.1, 1.2, 1.3];

export interface WaveSpec {
	counts: Record<EnemyKind, number>;
	duration: number;
	hpMult: number;
}

export function waveSpec(n: number, players: number, route: Route): WaveSpec {
	const p = Math.max(1, Math.min(4, players)) - 1;
	const m = COUNT_MULT[p] * route.count;
	const extraBrutes = route.id === "scrap" ? 2 : 0;
	return {
		counts: {
			skitter: Math.round((18 + 12 * n) * m),
			brute: n >= 3 || extraBrutes ? Math.round((Math.floor((n - 1) / 2) + extraBrutes) * m) : 0,
			spitter: n >= 4 ? Math.round((n - 2) * m) : 0,
			boomer: n >= 3 ? Math.round((n - 1) * m) : 0,
			brood: BOSS_WAVES.includes(n) ? (n >= 10 ? 2 : 1) : 0,
		},
		duration: 18 + n * 2,
		hpMult: (1 + 0.07 * (n - 1)) * HP_MULT[p],
	};
}
