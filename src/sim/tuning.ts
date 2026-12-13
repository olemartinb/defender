// Every gameplay number lives here, so balancing never means hunting through code.

export type TowerKind = "blaster" | "flamer" | "frost";
export type EnemyKind = "skitter" | "brute" | "spitter" | "boomer" | "brood";

export const TICK_HZ = 30;
export const DT = 1 / TICK_HZ;

export const WAVES = 10;
export const BOSS_WAVES = [5, 10];
export const START_COINS = 100;
export const FIRST_BREAK = 25; // seconds to build before wave 1
export const BREAK = 12; // seconds between waves
export const MAX_ENEMIES = 400;
export const WAVE_BONUS = (wave: number) => 15 + 4 * wave;

export const COIN_LIFE = 15;
export const COIN_PULL = 3.5; // heroes pull coins from this far
export const COIN_GRAB = 0.9;
export const COIN_PULL_SPEED = 16;

export const CORE_HP = 2000;
export const CORE_R = 2.2;
export const GATE_HP = 900;
export const WALL_HP = 1600;
export const REPAIR_COST = 20;
export const REPAIR_FRACTION = 0.35;
export const SELL_REFUND = 0.5;

export const HERO = {
	hp: 120,
	speed: 8.5,
	r: 0.6,
	regenDelay: 4,
	regen: 12,
	respawn: 5,
	fireRate: 9,
	bulletSpeed: 70,
	bulletDmg: 11,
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
	padReach: 2.6,
	repairReach: 3,
};

export interface EnemyStats {
	hp: number;
	speed: number;
	r: number;
	dps: number; // against walls, gates, towers and the Core
	heroDps: number;
	coins: number;
	towerMult: number; // share of tower damage it takes
	aggro: number; // turns on heroes this close (0 = never)
}

export const ENEMY: Record<EnemyKind, EnemyStats> = {
	skitter: { hp: 22, speed: 5.2, r: 0.45, dps: 10, heroDps: 9, coins: 1, towerMult: 1, aggro: 4 },
	brute: { hp: 260, speed: 2.4, r: 0.95, dps: 45, heroDps: 22, coins: 6, towerMult: 0.25, aggro: 4 },
	spitter: { hp: 50, speed: 3.4, r: 0.55, dps: 6, heroDps: 0, coins: 3, towerMult: 1, aggro: 0 },
	boomer: { hp: 40, speed: 4.4, r: 0.6, dps: 0, heroDps: 0, coins: 2, towerMult: 1, aggro: 3 },
	brood: { hp: 3200, speed: 1.5, r: 2, dps: 90, heroDps: 30, coins: 60, towerMult: 0.1, aggro: 5 },
};

export const SPITTER = { range: 12, shotCd: 1.7, shotDmg: 10, shotSpeed: 14 };
export const BOOMER = { blast: 3.5, structDmg: 260, heroDmg: 30, towerDmg: 120, coreDmg: 150 };
export const BROOD = { spawnCd: 5, spawnN: 5 };
export const SLOW = { brood: 0.8, other: 1 }; // bosses shrug off most slowing

export interface TowerStats {
	cost: number[]; // build, then each upgrade
	range: number[];
	hp: number;
}

export const TOWER: Record<TowerKind, TowerStats> = {
	blaster: { cost: [30, 40, 70], range: [16, 17, 18], hp: 250 },
	flamer: { cost: [45, 55, 90], range: [8, 8.5, 9], hp: 250 },
	frost: { cost: [35, 40, 70], range: [9, 10, 11], hp: 250 },
};
export const BLASTER = { rate: [2.5, 3.2, 4.2], dmg: [16, 24, 36] };
export const FLAMER = { dps: [40, 60, 90], cone: 0.55 };
export const FROST = { period: 1, dmg: [5, 8, 12], slow: [0.5, 0.45, 0.4], slowTime: 1.6 };

// more players: more enemies, a little more health each
const COUNT_MULT = [1, 1.6, 2.2, 2.8];
const HP_MULT = [1, 1.1, 1.2, 1.3];

export interface WaveSpec {
	counts: Record<EnemyKind, number>;
	duration: number;
	hpMult: number;
}

export function waveSpec(n: number, players: number): WaveSpec {
	const p = Math.max(1, Math.min(4, players)) - 1;
	const m = COUNT_MULT[p];
	return {
		counts: {
			skitter: Math.round((18 + 12 * n) * m),
			brute: n >= 3 ? Math.round(Math.floor((n - 1) / 2) * m) : 0,
			spitter: n >= 4 ? Math.round((n - 2) * m) : 0,
			boomer: n >= 3 ? Math.round((n - 1) * m) : 0,
			brood: BOSS_WAVES.includes(n) ? (n >= 10 ? 2 : 1) : 0,
		},
		duration: 18 + n * 2,
		hpMult: (1 + 0.07 * (n - 1)) * HP_MULT[p],
	};
}
