// Draws the match with Three.js. It only reads the game state; it never changes it.
// The sim's (x, y) ground plane maps to Three's (x, -z), so "up" on screen is +y.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Game, GameEvent } from "../sim/game";
import { BOOMER, COIN_LIFE, coinTier, DAMAGE_KINDS, DT, HERO, TOWER, TRAIN, type EnemyKind, type TowerKind } from "../sim/tuning";

import { HERO_COLORS } from "./colors";
export { HERO_COLORS };
const DECK = 1.25; // height of the wagon decks
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const THROTTLE_SMOKE = [0.6, 1, 2.2];

type Part = [THREE.BufferGeometry, number, THREE.Matrix4?];

// merges simple shapes into one geometry with a colour per part, for instanced drawing
function model(parts: Part[]): THREE.BufferGeometry {
	const geos = parts.map(([g, color, m]) => {
		const geo = (g.index ? g.toNonIndexed() : g.clone()) as THREE.BufferGeometry;
		if (m) geo.applyMatrix4(m);
		const c = new THREE.Color(color);
		const n = geo.attributes.position.count;
		const arr = new Float32Array(n * 3);
		for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
		geo.setAttribute("color", new THREE.BufferAttribute(arr, 3));
		geo.deleteAttribute("uv");
		return geo;
	});
	return mergeGeometries(geos)!;
}

const M = (x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1, ry = 0, rz = 0) => {
	const m = new THREE.Matrix4();
	m.compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, ry, rz)), new THREE.Vector3(sx, sy, sz));
	return m;
};

function enemyModels(): Record<EnemyKind, THREE.BufferGeometry> {
	const sph = new THREE.SphereGeometry(1, 10, 8);
	const ico = new THREE.IcosahedronGeometry(1, 0);
	const box = new THREE.BoxGeometry(1, 1, 1);
	const leg = (x: number, side: number): Part => [box, 0x2a0a10, M(x, -0.12, side * 0.42, 0.07, 0.07, 0.5, side * 0.5)];
	return {
		skitter: model([
			[sph, 0x8b1e2d, M(0, 0, 0, 0.55, 0.32, 0.42)],
			[sph, 0x4a0f18, M(0.45, 0.05, 0, 0.24, 0.2, 0.24)],
			[sph, 0xffd23f, M(0.64, 0.12, 0.1, 0.06, 0.06, 0.06)],
			[sph, 0xffd23f, M(0.64, 0.12, -0.1, 0.06, 0.06, 0.06)],
			leg(0.2, 1), leg(0.2, -1), leg(-0.15, 1), leg(-0.15, -1),
		]),
		brute: model([
			[ico, 0x5b2a6b, M(0, 0, 0, 1.0, 0.8, 0.9)],
			[box, 0x8a8f98, M(-0.05, 0.55, 0, 1.2, 0.35, 1.1)],
			[box, 0x6d727b, M(0.75, 0.15, 0, 0.35, 0.6, 0.9)],
			[ico, 0xe8e0d0, M(0.6, 0.55, 0.45, 0.12, 0.35, 0.12)],
			[ico, 0xe8e0d0, M(0.6, 0.55, -0.45, 0.12, 0.35, 0.12)],
			[sph, 0xff3b3b, M(0.95, 0.25, 0.2, 0.08, 0.08, 0.08)],
			[sph, 0xff3b3b, M(0.95, 0.25, -0.2, 0.08, 0.08, 0.08)],
		]),
		spitter: model([
			[sph, 0x3f7a22, M(0, 0, 0, 0.55, 0.4, 0.45)],
			[sph, 0xa6e34a, M(-0.3, 0.35, 0, 0.38, 0.38, 0.38)],
			[box, 0x2c5418, M(0.55, 0.05, 0, 0.45, 0.16, 0.16)],
			[sph, 0xffffff, M(0.35, 0.2, 0.18, 0.07, 0.07, 0.07)],
			[sph, 0xffffff, M(0.35, 0.2, -0.18, 0.07, 0.07, 0.07)],
		]),
		boomer: model([
			[sph, 0xff7a1a, M(0, 0, 0, 0.6, 0.55, 0.6)],
			[box, 0x3a1608, M(0, 0.1, 0, 0.62, 0.12, 1.25)],
			[box, 0x3a1608, M(0, 0.1, 0, 1.25, 0.12, 0.62)],
			[sph, 0xfff0a0, M(0, 0.55, 0, 0.18, 0.18, 0.18)],
		]),
		brood: model([
			[sph, 0x3b1450, M(0, 0, 0, 2.2, 1.3, 1.7)],
			[sph, 0x2a0d38, M(1.9, 0.2, 0, 0.8, 0.7, 0.8)],
			[sph, 0xff7ab6, M(-0.9, 1.0, 0.7, 0.5, 0.45, 0.5)],
			[sph, 0xff7ab6, M(-0.6, 1.1, -0.6, 0.55, 0.5, 0.55)],
			[sph, 0xff7ab6, M(-1.6, 0.7, 0, 0.45, 0.4, 0.45)],
			[sph, 0xffd23f, M(2.5, 0.45, 0.3, 0.13, 0.13, 0.13)],
			[sph, 0xffd23f, M(2.5, 0.45, -0.3, 0.13, 0.13, 0.13)],
			[box, 0x1d0828, M(0.8, -0.5, 1.4, 0.2, 0.2, 1.4, 0.4)],
			[box, 0x1d0828, M(0.8, -0.5, -1.4, 0.2, 0.2, 1.4, -0.4)],
			[box, 0x1d0828, M(-0.6, -0.5, 1.5, 0.2, 0.2, 1.4, -0.2)],
			[box, 0x1d0828, M(-0.6, -0.5, -1.5, 0.2, 0.2, 1.4, 0.2)],
		]),
		// the Sandworm's head: a ring of teeth around a dark maw, facing +x
		worm: model([
			[sph, 0xc48a52, M(0, 0, 0, 1.6, 1.25, 1.25)],
			[sph, 0x2a0a10, M(1.35, 0.05, 0, 0.35, 0.9, 0.9)],
			...Array.from({ length: 8 }, (_, i): Part => {
				const a = (i / 8) * Math.PI * 2;
				return [ico, 0xf2e6cf, M(1.35, Math.sin(a) * 0.85, Math.cos(a) * 0.85, 0.35, 0.16, 0.16)];
			}),
			[box, 0x8a5a32, M(-0.4, 0.95, 0, 1.6, 0.25, 0.3)],
		]),
	};
}

const COIN_COLOR = [0xb8582a, 0xf2f6fa, 0xffcf3a];
const COIN_SIZE = [0.95, 1.15, 1.5];
const ENEMY_Y: Record<EnemyKind, number> = { skitter: 0.4, brute: 0.85, spitter: 0.5, boomer: 0.6, brood: 1.4, worm: 1.1 };
const ENEMY_BASE_R: Record<EnemyKind, number> = { skitter: 0.45, brute: 0.95, spitter: 0.55, boomer: 0.6, brood: 2, worm: 2.2 };
const ENEMY_CAP: Record<EnemyKind, number> = { skitter: 600, brute: 80, spitter: 100, boomer: 100, brood: 6, worm: 4 };
const WORM_SEGS = 12;
const LOOT_COLOR = { coins: 0xc89bff, gun: 0xffcf3a, strike: 0xff5a3a, repair: 0x8affc0 };
// how the Swarm looks once it has hardened against each kind of damage
const ADAPT_TINT = { kinetic: [0.7, 0.78, 0.95], fire: [1.5, 0.75, 0.35], frost: [0.8, 1.15, 1.45], blast: [0.5, 0.45, 0.45], pierce: [1.3, 1.2, 0.6] };

interface Particle {
	x: number; y: number; z: number;
	vx: number; vy: number; vz: number;
	life: number; max: number; size: number;
	r: number; g: number; b: number;
	grav: number;
}

interface Fx {
	mesh: THREE.Mesh;
	life: number;
	max: number;
	r: number;
	kind: "flash" | "ring";
}

export interface DrawOpts {
	localId: string | null; // the hero this screen belongs to, if any
	aim: { x: number; y: number } | null;
	party: boolean; // one shared screen for everyone: frame all heroes and show names
	now: number;
}

export class Renderer {
	readonly gl: THREE.WebGLRenderer;
	private scene = new THREE.Scene();
	readonly camera = new THREE.PerspectiveCamera(40, 1, 1, 500);
	private sun: THREE.DirectionalLight;
	private camTarget = new THREE.Vector3();
	private camDist = 1;
	private shake = 0;
	private reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
	high = true;

	private ground: THREE.Mesh;
	private groundTex: THREE.CanvasTexture;
	private groundColor = new THREE.Color(0xe2a86c);
	private rails: THREE.Mesh[] = [];
	private ties: THREE.InstancedMesh;
	private rocks: THREE.InstancedMesh;
	private dunes: THREE.InstancedMesh;
	private decoCell = NaN;

	private enemyMesh = {} as Record<EnemyKind, THREE.InstancedMesh>;
	private coinMesh: THREE.InstancedMesh;
	private gemMesh: THREE.InstancedMesh;
	private bulletMesh: THREE.InstancedMesh;
	private spitMesh: THREE.InstancedMesh;
	private partMesh: THREE.InstancedMesh;
	private tracerMesh: THREE.InstancedMesh;
	private grenadeMesh: THREE.InstancedMesh;
	private parts: Particle[] = [];
	private tracers: { x1: number; y1: number; x2: number; y2: number; life: number }[] = [];
	private bolts: { x1: number; y1: number; x2: number; y2: number; life: number }[] = [];
	private boltMesh: THREE.InstancedMesh;
	private fx: Fx[] = [];
	private cars: { group: THREE.Group; mats: THREE.MeshStandardMaterial[]; hp: number; flash: number }[] = [];
	private game: Game | null = null;
	private wormMesh: THREE.InstancedMesh;
	private crateMesh: THREE.InstancedMesh;
	private beamMesh: THREE.InstancedMesh;
	private overlay: HTMLCanvasElement;
	private ctx2d: CanvasRenderingContext2D;
	private labels: { x: number; y: number; z: number; text: string; color: string; size: number; life: number; max: number }[] = [];
	private hpSeen = new Map<number, { hp: number; acc: number; at: number; x: number; y: number }>();
	private localId: string | null = null;
	private party = false;
	private padRings: THREE.Mesh[] = [];
	private towerObjs: ({ key: string; group: THREE.Group; head: THREE.Object3D } | null)[] = [];
	private heroObjs = new Map<string, THREE.Group>();
	private aimRing: THREE.Mesh;
	private rangeRing: THREE.Mesh;
	private strikeRings: THREE.Mesh[] = [];
	private dummy = new THREE.Object3D();
	private tmpColor = new THREE.Color();
	private raycaster = new THREE.Raycaster();
	private groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
	private smokeT = 0;

	constructor(container: HTMLElement) {
		this.gl = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
		this.gl.setPixelRatio(Math.min(devicePixelRatio, 2));
		this.gl.shadowMap.enabled = true;
		this.gl.shadowMap.type = THREE.PCFSoftShadowMap;
		this.gl.outputColorSpace = THREE.SRGBColorSpace;
		this.gl.toneMapping = THREE.ACESFilmicToneMapping;
		this.gl.toneMappingExposure = 0.92;
		container.appendChild(this.gl.domElement);

		const s = this.scene;
		const sky = new THREE.Color(0xf2b27a);
		s.background = sky;
		s.fog = new THREE.Fog(sky, 85, 190);
		s.add(new THREE.HemisphereLight(0xfff1dc, 0x8a4a2a, 1.25));
		this.sun = new THREE.DirectionalLight(0xffe8c4, 2.3);
		this.sun.castShadow = true;
		this.sun.shadow.mapSize.set(2048, 2048);
		const sc = this.sun.shadow.camera;
		sc.left = -70; sc.right = 70; sc.top = 70; sc.bottom = -70; sc.near = 1; sc.far = 180;
		this.sun.shadow.bias = -0.0008;
		s.add(this.sun, this.sun.target);

		// endless desert: a ground plane that follows the camera, with a texture pinned to the world
		this.groundTex = sandTexture();
		this.ground = new THREE.Mesh(new THREE.PlaneGeometry(400, 400).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ map: this.groundTex, color: this.groundColor }));
		this.ground.receiveShadow = true;
		s.add(this.ground);
		const railGeo = new THREE.BoxGeometry(400, 0.14, 0.14);
		const railMat = new THREE.MeshStandardMaterial({ color: 0x8a8580, metalness: 0.7, roughness: 0.35 });
		for (const z of [-0.75, 0.75]) {
			const r = new THREE.Mesh(railGeo, railMat);
			r.position.set(0, 0.2, z);
			s.add(r);
			this.rails.push(r);
		}
		this.ties = new THREE.InstancedMesh(new THREE.BoxGeometry(0.4, 0.1, 2.4), new THREE.MeshLambertMaterial({ color: 0x5a3b26 }), 340);
		this.ties.receiveShadow = true;
		this.ties.frustumCulled = false;
		s.add(this.ties);
		this.rocks = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0), new THREE.MeshLambertMaterial({ color: 0xa85f37 }), 260);
		this.rocks.castShadow = true;
		this.rocks.receiveShadow = true;
		this.rocks.frustumCulled = false;
		s.add(this.rocks);
		this.dunes = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0xe9b47a }), 120);
		this.dunes.receiveShadow = true;
		this.dunes.frustumCulled = false;
		s.add(this.dunes);

		const models = enemyModels();
		const enemyMat = new THREE.MeshLambertMaterial({ vertexColors: true });
		for (const k of Object.keys(models) as EnemyKind[]) {
			const m = new THREE.InstancedMesh(models[k], enemyMat, ENEMY_CAP[k]);
			m.castShadow = true;
			m.count = 0;
			m.frustumCulled = false;
			m.setColorAt(0, new THREE.Color(1, 1, 1));
			this.enemyMesh[k] = m;
			s.add(m);
		}

		this.wormMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 14, 10), new THREE.MeshLambertMaterial({ color: 0xb07a48 }), WORM_SEGS * 4);
		this.wormMesh.castShadow = true;
		this.wormMesh.count = 0;
		this.wormMesh.frustumCulled = false;
		s.add(this.wormMesh);
		this.crateMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1.3, 1.1, 1.3), new THREE.MeshLambertMaterial({ color: 0xa8743a }), 40);
		this.crateMesh.castShadow = true;
		this.crateMesh.count = 0;
		this.crateMesh.frustumCulled = false;
		s.add(this.crateMesh);
		this.beamMesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.35, 0.35, 1, 10, 1, true), new THREE.MeshBasicMaterial({ color: 0xfff0a0, transparent: true, opacity: 0.35, depthWrite: false, side: THREE.DoubleSide }), 40);
		this.beamMesh.count = 0;
		this.beamMesh.frustumCulled = false;
		s.add(this.beamMesh);

		// floating numbers are drawn on a 2D layer over the 3D view
		this.overlay = document.createElement("canvas");
		this.overlay.style.cssText = "position:absolute;inset:0;width:100%;height:100%;pointer-events:none";
		container.appendChild(this.overlay);
		this.ctx2d = this.overlay.getContext("2d")!;

		const coinGeo = new THREE.CylinderGeometry(0.4, 0.4, 0.1, 14);
		this.coinMesh = new THREE.InstancedMesh(coinGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0x2a2010, metalness: 0.35, roughness: 0.3 }), 900);
		this.coinMesh.count = 0;
		this.coinMesh.frustumCulled = false;
		this.coinMesh.setColorAt(0, new THREE.Color(1, 1, 1));
		s.add(this.coinMesh);
		this.gemMesh = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.5, 0), new THREE.MeshStandardMaterial({ color: 0xc89bff, emissive: 0x6a2bd0, emissiveIntensity: 0.8, metalness: 0.1, roughness: 0.15, flatShading: true }), 120);
		this.gemMesh.count = 0;
		this.gemMesh.frustumCulled = false;
		s.add(this.gemMesh);

		this.bulletMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.12, 0.12), new THREE.MeshBasicMaterial({ color: 0xfff3a0 }), 600);
		this.bulletMesh.count = 0;
		this.bulletMesh.frustumCulled = false;
		s.add(this.bulletMesh);

		this.spitMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.26, 8, 6), new THREE.MeshBasicMaterial({ color: 0x9dff3a }), 150);
		this.spitMesh.count = 0;
		this.spitMesh.frustumCulled = false;
		s.add(this.spitMesh);

		this.grenadeMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.28, 10, 8), new THREE.MeshLambertMaterial({ color: 0x2e3a2a }), 32);
		this.grenadeMesh.count = 0;
		this.grenadeMesh.frustumCulled = false;
		s.add(this.grenadeMesh);

		this.tracerMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.1, 0.1), new THREE.MeshBasicMaterial({ color: 0x9fe0ff }), 128);
		this.tracerMesh.count = 0;
		this.tracerMesh.frustumCulled = false;
		s.add(this.tracerMesh);

		this.boltMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.22, 0.22), new THREE.MeshBasicMaterial({ color: 0xffe08a }), 64);
		this.boltMesh.count = 0;
		this.boltMesh.frustumCulled = false;
		s.add(this.boltMesh);

		this.partMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.95, depthWrite: false }), 3000);
		this.partMesh.count = 0;
		this.partMesh.frustumCulled = false;
		this.partMesh.setColorAt(0, new THREE.Color(1, 1, 1));
		s.add(this.partMesh);

		const ringGeo = new THREE.RingGeometry(0.85, 1, 48).rotateX(-Math.PI / 2);
		this.aimRing = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0x36c9ff, transparent: true, opacity: 0.8, depthWrite: false }));
		this.aimRing.scale.setScalar(0.6);
		s.add(this.aimRing);
		this.rangeRing = new THREE.Mesh(new THREE.RingGeometry(0.97, 1, 96).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.35, depthWrite: false }));
		this.rangeRing.visible = false;
		s.add(this.rangeRing);
		for (let i = 0; i < 8; i++) {
			const r = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0xff2d2d, transparent: true, opacity: 0.8, depthWrite: false }));
			r.visible = false;
			s.add(r);
			this.strikeRings.push(r);
		}
	}

	setQuality(high: boolean) {
		this.high = high;
		this.gl.setPixelRatio(high ? Math.min(devicePixelRatio, 2) : 1);
		this.gl.shadowMap.enabled = high;
		this.sun.castShadow = high;
		this.scene.traverse((o) => {
			const m = (o as THREE.Mesh).material as THREE.Material | undefined;
			if (m) m.needsUpdate = true;
		});
		this.resize();
	}

	resize() {
		const w = this.gl.domElement.parentElement!.clientWidth, h = this.gl.domElement.parentElement!.clientHeight;
		this.gl.setSize(w, h, false);
		const dpr = Math.min(devicePixelRatio, 2);
		this.overlay.width = w * dpr;
		this.overlay.height = h * dpr;
		this.camera.aspect = w / h;
		this.camera.updateProjectionMatrix();
	}

	// ---------- the train ----------

	private buildTrain(game: Game) {
		if (this.game !== game) {
			// a new match: clear out the old train
			for (const c of this.cars) this.scene.remove(c.group);
			for (const r of this.padRings) this.scene.remove(r);
			for (const t of this.towerObjs) if (t) this.scene.remove(t.group);
			this.cars = [];
			this.padRings = [];
			this.towerObjs = [];
			this.game = game;
		}
		if (this.cars.length === game.cars.length && this.padRings.length === game.pads.length) return;
		const steel = 0x5f6b78;
		for (const car of game.cars.slice(this.cars.length)) {
			const g = new THREE.Group();
			const mats: THREE.MeshStandardMaterial[] = [];
			const mat = (color: number, metal = 0.25) => {
				const m = new THREE.MeshStandardMaterial({ color, metalness: metal, roughness: 0.5, emissive: 0x000000 });
				mats.push(m);
				return m;
			};
			const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number) => {
				const mesh = new THREE.Mesh(geo, m);
				mesh.position.set(x, y, z);
				mesh.castShadow = true;
				mesh.receiveShadow = true;
				g.add(mesh);
				return mesh;
			};
			const W = TRAIN.width;
			const wheelGeo = new THREE.CylinderGeometry(0.45, 0.45, 0.3, 12).rotateX(Math.PI / 2);
			const wheelMat = mat(0x2b2f36, 0.7);
			const wheels = Math.max(2, Math.round(car.len / 2.6));
			for (let i = 0; i < wheels; i++) {
				const x = -car.len / 2 + 0.9 + (i * (car.len - 1.8)) / (wheels - 1);
				add(wheelGeo, wheelMat, x, 0.45, W / 2 - 0.5);
				add(wheelGeo, wheelMat, x, 0.45, -W / 2 + 0.5);
			}
			if (car.kind === "loco") {
				const body = mat(0xb8402a, 0.3);
				// chassis at deck height, like the wagons
				add(new THREE.BoxGeometry(car.len, 0.7, W), mat(0x3a3f47), 0, 0.9, 0);
				// boiler, then the cab at the back; the front deck stays open for the nose tower
				add(new THREE.CylinderGeometry(1.0, 1.0, 3.0, 16).rotateZ(Math.PI / 2), body, -0.25, DECK + 0.95, 0);
				add(new THREE.CylinderGeometry(1.03, 1.03, 0.25, 16).rotateZ(Math.PI / 2), mat(0xffcf3a, 0.5), 1.25, DECK + 0.95, 0);
				add(new THREE.CylinderGeometry(0.38, 0.5, 1.3, 10), mat(0x2b2f36), 0.6, DECK + 2.4, 0);
				add(new THREE.BoxGeometry(2.4, 2.6, W * 0.92), mat(steel), -2.6, 2.4, 0);
				add(new THREE.BoxGeometry(2.6, 0.25, W), body, -2.6, 3.8, 0);
				// low armour around the front deck
				for (const side of [-1, 1]) add(new THREE.BoxGeometry(2.4, 0.6, 0.22), mat(0x7d8a96), 2.7, DECK + 0.3, side * (W / 2 - 0.11));
				add(new THREE.BoxGeometry(0.22, 0.6, W), mat(0x7d8a96), car.len / 2 - 0.11, DECK + 0.3, 0);
				// the plough
				const plough = add(new THREE.CylinderGeometry(0.1, W * 0.55, 1.4, 3, 1).rotateZ(-Math.PI / 2).rotateX(Math.PI / 6), mat(0xffcf3a, 0.6), car.len / 2 + 0.5, 0.75, 0);
				plough.scale.set(1, 1, 1.2);
				const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.28, 10, 8), new THREE.MeshBasicMaterial({ color: 0xfff6c8 }));
				lamp.position.set(1.4, DECK + 0.95, 0);
				g.add(lamp);
				// a stripe in hero blue so the engine reads as "ours"
				add(new THREE.BoxGeometry(car.len, 0.16, W + 0.04), new THREE.MeshBasicMaterial({ color: 0x36c9ff }), 0, DECK - 0.15, 0);
			} else {
				add(new THREE.BoxGeometry(car.len, 0.7, W), mat(steel), 0, 0.9, 0);
				// armoured side walls with gaps, low enough to shoot over
				for (const side of [-1, 1]) {
					for (let i = 0; i < 3; i++) {
						add(new THREE.BoxGeometry(car.len / 3 - 0.35, 0.7, 0.22), mat(0x7d8a96), -car.len / 3 + (i * car.len) / 3, DECK + 0.35, side * (W / 2 - 0.11));
					}
				}
				// Depot wagons: a coloured band and something on the deck to tell them apart
				const band = { flat: 0, turret: 0xff5a3a, repair: 0x5cff8f, armory: 0xffcf3a }[car.type];
				if (band) add(new THREE.BoxGeometry(car.len + 0.04, 0.2, W + 0.06), new THREE.MeshBasicMaterial({ color: band }), 0, DECK - 0.2, 0);
				if (car.type === "repair") {
					add(new THREE.BoxGeometry(0.4, 1.6, 0.4), mat(0x5cff8f), 0, DECK + 0.8, W / 2 - 0.5);
					add(new THREE.BoxGeometry(1.6, 0.35, 0.4), mat(0x5cff8f), 0, DECK + 1.3, W / 2 - 0.5);
					add(new THREE.BoxGeometry(0.35, 0.35, 1.6), mat(0x5cff8f), 0, DECK + 1.3, W / 2 - 0.5);
				} else if (car.type === "armory") {
					for (const [x, z] of [[-3, -1.6], [-3, 1.6], [3, -1.6], [3, 1.6]]) add(new THREE.BoxGeometry(0.7, 0.6, 0.6), mat(0x6b7a3a), x, DECK + 0.3, z);
				}
			}
			this.scene.add(g);
			this.cars.push({ group: g, mats, hp: car.hp, flash: 0 });
		}
		const ringGeo = new THREE.RingGeometry(1.0, 1.2, 6).rotateX(-Math.PI / 2);
		const padGeo = new THREE.CylinderGeometry(1.1, 1.1, 0.08, 6);
		for (let i = this.padRings.length; i < game.pads.length; i++) {
			const pad = new THREE.Mesh(padGeo, new THREE.MeshLambertMaterial({ color: 0x4a525c }));
			const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0x36c9ff, transparent: true, opacity: 0.6 }));
			ring.add(pad);
			pad.position.y = -0.05;
			this.scene.add(ring);
			this.padRings.push(ring);
			this.towerObjs.push(null);
		}
	}

	private towerModel(kind: TowerKind, lvl: number) {
		const g = new THREE.Group();
		const col = { blaster: 0x3f8fd6, flamer: 0xe0602a, frost: 0x59d6ee, ballista: 0xc9963f }[kind];
		const dark = new THREE.MeshStandardMaterial({ color: 0x3c4148, metalness: 0.5, roughness: 0.5 });
		const main = new THREE.MeshStandardMaterial({ color: col, metalness: 0.3, roughness: 0.45 });
		const base = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 1.0, 0.7, 8), dark);
		base.position.y = 0.35;
		base.castShadow = true;
		g.add(base);
		for (let i = 0; i <= lvl; i++) {
			const pip = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 0.2), new THREE.MeshBasicMaterial({ color: 0xffcf3a }));
			const a = -Math.PI / 2 + (i - lvl / 2) * 0.5;
			pip.position.set(Math.cos(a) * 0.95, 0.5, -Math.sin(a) * 0.95);
			g.add(pip);
		}
		const head = new THREE.Group();
		head.position.y = 0.95;
		head.scale.setScalar(0.9 + lvl * 0.12);
		if (kind === "blaster") {
			const body = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.6, 0.9), main);
			const barrel = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.2, 0.2), dark);
			barrel.position.set(0.8, 0.05, 0.2);
			const barrel2 = barrel.clone();
			barrel2.position.z = -0.2;
			head.add(body, barrel, barrel2);
		} else if (kind === "flamer") {
			const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.55, 0.8, 10), main);
			const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.35, 1.0, 8).rotateZ(Math.PI / 2), dark);
			nozzle.position.x = 0.7;
			head.add(tank, nozzle);
		} else if (kind === "ballista") {
			const stock = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.3, 0.4), main);
			const bow = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.18, 2.2), dark);
			bow.position.x = 0.45;
			const tipL = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.14, 0.14), dark);
			tipL.position.set(0.25, 0, 1.05);
			tipL.rotation.y = 0.5;
			const tipR = tipL.clone();
			tipR.position.z = -1.05;
			tipR.rotation.y = -0.5;
			const bolt = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.1, 0.1), new THREE.MeshBasicMaterial({ color: 0xffe08a }));
			bolt.position.set(0.3, 0.2, 0);
			head.add(stock, bow, tipL, tipR, bolt);
		} else {
			const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.6, 0), new THREE.MeshStandardMaterial({ color: 0xbff8ff, emissive: 0x3cc8e8, emissiveIntensity: 0.9, roughness: 0.15 }));
			crystal.scale.y = 1.5;
			crystal.position.y = 0.3;
			head.add(crystal);
		}
		head.traverse((o) => { o.castShadow = true; });
		g.add(head);
		return { group: g, head };
	}

	private heroModel(slot: number, name: string, label: boolean) {
		const g = new THREE.Group();
		const color = HERO_COLORS[slot % HERO_COLORS.length];
		const suit = new THREE.MeshStandardMaterial({ color, roughness: 0.5, metalness: 0.1 });
		const dark = new THREE.MeshStandardMaterial({ color: 0x2b2f36, roughness: 0.6 });
		const body = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.5, 1.0, 10), suit);
		body.position.y = 0.75;
		const head = new THREE.Mesh(new THREE.SphereGeometry(0.34, 12, 10), new THREE.MeshStandardMaterial({ color: 0xf0f3f7, roughness: 0.3, metalness: 0.2 }));
		head.position.y = 1.5;
		const visor = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.14, 0.42), new THREE.MeshBasicMaterial({ color }));
		visor.position.set(0.26, 1.52, 0);
		const pack = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.6, 0.55), dark);
		pack.position.set(-0.45, 0.85, 0);
		const gun = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.18, 0.18), new THREE.MeshStandardMaterial({ color: 0x2b2f36, roughness: 0.6 }));
		gun.name = "gun";
		gun.position.set(0.55, 0.95, 0.3);
		const legs = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.4, 0.6), dark);
		legs.position.y = 0.2;
		const rig = new THREE.Group();
		rig.name = "rig";
		rig.add(body, head, visor, pack, gun, legs);
		rig.traverse((o) => { o.castShadow = true; });
		g.add(rig);
		const ring = new THREE.Mesh(new THREE.RingGeometry(0.75, 0.95, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85, depthWrite: false }));
		ring.position.y = 0.06;
		g.add(ring);
		if (label) {
			const tag = nameTag(name, color);
			tag.position.y = 2.6;
			g.add(tag);
		}
		this.scene.add(g);
		return g;
	}

	// ---------- scenery that scrolls past ----------

	private updateScenery(game: Game, camX: number) {
		this.ground.position.x = camX;
		this.groundTex.offset.x = camX / 16;
		this.groundColor.lerp(new THREE.Color(game.route.tint), 0.02);
		(this.ground.material as THREE.MeshLambertMaterial).color.copy(this.groundColor);
		(this.dunes.material as THREE.MeshLambertMaterial).color.copy(this.groundColor).multiplyScalar(1.05);
		for (const r of this.rails) r.position.x = camX;
		const d = this.dummy;
		const first = Math.floor((camX - 200) / 1.2);
		for (let i = 0; i < 340; i++) {
			d.position.set((first + i) * 1.2, 0.06, 0);
			d.rotation.set(0, 0, 0);
			d.scale.set(1, 1, 1);
			d.updateMatrix();
			this.ties.setMatrixAt(i, d.matrix);
		}
		this.ties.instanceMatrix.needsUpdate = true;

		// rocks and dunes come from a hash of their 10 m cell, so they stay put in the world
		const cell = Math.floor(camX / 10);
		if (cell === this.decoCell) return;
		this.decoCell = cell;
		let ri = 0, di = 0;
		for (let cx = cell - 20; cx <= cell + 20; cx++) {
			for (let cy = -9; cy <= 9; cy++) {
				const h = hash(cx, cy) & 0x7fffffff;
				const x = cx * 10 + (h % 1000) / 100, y = cy * 10 + ((h >> 10) % 1000) / 100;
				if (Math.abs(y) < 9) continue;
				if ((h >>> 20) % 3 === 0 && ri < 260) {
					const s = 0.4 + ((h >> 4) % 100) / 60;
					d.position.set(x, s * 0.3, -y);
					d.rotation.set(h % 3, (h >> 3) % 3, 0);
					d.scale.set(s, s * 0.7, s);
					d.updateMatrix();
					this.rocks.setMatrixAt(ri++, d.matrix);
				} else if ((h >>> 20) % 5 === 1 && di < 120 && Math.abs(y) > 24) {
					const s = 4 + ((h >> 6) % 100) / 12;
					d.position.set(x, -0.2, -y);
					d.rotation.set(0, h % 6, 0);
					d.scale.set(s * 1.6, s * 0.28, s);
					d.updateMatrix();
					this.dunes.setMatrixAt(di++, d.matrix);
				}
			}
		}
		this.rocks.count = ri;
		this.dunes.count = di;
		this.rocks.instanceMatrix.needsUpdate = true;
		this.dunes.instanceMatrix.needsUpdate = true;
	}

	// ---------- effects ----------

	private emit(x: number, y: number, z: number, n: number, color: number, speed: number, life: number, size: number, up = 0.5, grav = 14) {
		if (!this.high) n = Math.ceil(n / 2);
		const c = this.tmpColor.set(color);
		for (let i = 0; i < n && this.parts.length < 3000; i++) {
			const a = Math.random() * Math.PI * 2, s = speed * (0.3 + Math.random() * 0.7);
			this.parts.push({
				x, y: z, z: -y,
				vx: Math.cos(a) * s, vy: (Math.random() * 0.6 + up) * speed, vz: Math.sin(a) * s,
				life: life * (0.6 + Math.random() * 0.4), max: life, size: size * (0.6 + Math.random() * 0.6),
				r: c.r, g: c.g, b: c.b, grav,
			});
		}
	}

	private addFx(kind: Fx["kind"], x: number, y: number, r: number, color: number, life: number, h = 0) {
		let f = this.fx.find((f) => f.life <= 0 && f.kind === kind);
		if (!f) {
			const geo = kind === "flash" ? new THREE.SphereGeometry(1, 16, 12) : new THREE.RingGeometry(0.9, 1, 48).rotateX(-Math.PI / 2);
			const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false }));
			this.scene.add(mesh);
			f = { mesh, life: 0, max: 1, r: 1, kind };
			this.fx.push(f);
		}
		f.life = f.max = life;
		f.r = r;
		(f.mesh.material as THREE.MeshBasicMaterial).color.set(color);
		f.mesh.position.set(x, (kind === "flash" ? 0.6 : 0.2) + h, -y);
		f.mesh.visible = true;
	}

	onEvents(events: GameEvent[], game: Game) {
		for (const ev of events) {
			switch (ev.t) {
				case "shot":
					this.emit(ev.x, ev.y, 0.95, 1, 0xfff3a0, 2, 0.06, 0.25, 0, 0);
					break;
				case "hit":
					this.emit(ev.x, ev.y, 0.6, 3, 0xffe28a, 5, 0.18, 0.14);
					break;
				case "death": {
					const big = ev.kind === "brood" || ev.kind === "worm" ? 4 : ev.kind === "brute" ? 2 : 1;
					const col = { skitter: 0x8b1e2d, brute: 0x5b2a6b, spitter: 0x7ccf3a, boomer: 0xff7a1a, brood: 0xb34aff, worm: 0xc48a52 }[ev.kind];
					if (ev.kind === "worm") { this.addFx("flash", ev.x, ev.y, 6, 0xffd27a, 0.7); this.kick(1.2); for (let k = 0; k < 10; k++) this.emit(ev.x - k * 1.6, ev.y, 0.8, 12, 0xc48a52, 6, 0.8, 0.35); }
					this.emit(ev.x, ev.y, 0.5, 7 * big, col, 5 * Math.sqrt(big), 0.5, 0.22 * Math.sqrt(big));
					this.emit(ev.x, ev.y, 0.5, 3 * big, 0x2a0a10, 3, 0.6, 0.18);
					if (ev.kind === "brood") { this.addFx("flash", ev.x, ev.y, 5, 0xff7ab6, 0.6); this.kick(0.8); }
					break;
				}
				case "boom":
					this.addFx("flash", ev.x, ev.y, ev.r * 0.8, ev.big ? 0xffd27a : 0xff8a30, ev.big ? 0.55 : 0.35);
					this.addFx("ring", ev.x, ev.y, ev.r, 0xffb060, 0.45);
					this.emit(ev.x, ev.y, 0.5, ev.big ? 70 : 28, 0xffa030, ev.big ? 14 : 9, 0.6, 0.35);
					this.emit(ev.x, ev.y, 0.5, ev.big ? 30 : 12, 0x4a3a30, ev.big ? 6 : 4, 1.0, 0.45, 0.8, 4);
					this.kick(ev.big ? 1 : ev.r >= BOOMER.blast ? 0.45 : 0.3);
					break;
				case "steam":
					this.addFx("ring", ev.x, ev.y, ev.r, 0xffffff, 0.35);
					this.emit(ev.x, ev.y, 0.6, 16, 0xf4fbff, 4, 0.7, 0.5, 0.9, -3);
					break;
				case "twin":
					this.addFx("flash", ev.x, ev.y, ev.r * 0.7, 0xfff3c0, 0.8);
					this.addFx("ring", ev.x, ev.y, ev.r, 0xff5fd2, 0.7);
					this.addFx("ring", ev.x, ev.y, ev.r * 0.6, 0x36c9ff, 0.6);
					this.emit(ev.x, ev.y, 0.5, 160, 0xffd060, 20, 0.9, 0.45);
					this.emit(ev.x, ev.y, 0.5, 60, 0xff5fd2, 14, 1.0, 0.4);
					this.kick(1.6);
					break;
				case "pulse":
					this.addFx("ring", ev.x, ev.y, ev.r, 0x8ff4ff, 0.5, DECK);
					break;
				case "bolt": {
					this.bolts.push({ x1: ev.x1, y1: ev.y1, x2: ev.x2, y2: ev.y2, life: 0.18 });
					const n = 10;
					for (let k = 1; k <= n; k++) this.emit(lerp(ev.x1, ev.x2, k / n), lerp(ev.y1, ev.y2, k / n), DECK + 0.6, 1, 0xffd27a, 2, 0.3, 0.16, 0.3, 2);
					break;
				}
				case "gun": {
					const h = game.heroes.find((h) => h.id === ev.id);
					if (h) { this.addFx("ring", h.x, h.y, 2.5, 0xffcf3a, 0.5, game.onTrain(h.x, h.y) ? DECK : 0); this.emit(h.x, h.y, 1.2, 24, 0xffcf3a, 5, 0.6, 0.18, 1.2); }
					break;
				}
				case "crit":
					this.label(ev.x, ev.y, 2.2, `${ev.v}!`, "#ffe04a", 26, 0.8);
					break;
				case "dash": {
					const h = game.heroes.find((h) => h.id === ev.id);
					if (h) this.emit(h.x, h.y, 0.8, 14, HERO_COLORS[h.slot % HERO_COLORS.length], 3, 0.35, 0.25, 0.3, 0);
					break;
				}
				case "crate": {
					const c = LOOT_COLOR[ev.loot];
					this.addFx("flash", ev.x, ev.y, 2.2, c, 0.4);
					this.addFx("ring", ev.x, ev.y, 3, c, 0.5);
					this.emit(ev.x, ev.y, 0.8, 30, 0xa8743a, 6, 0.7, 0.25);
					this.emit(ev.x, ev.y, 1, 20, c, 5, 0.8, 0.18, 1.2);
					const text = { coins: "+30 coins", gun: "Gun up!", strike: "Strike ready!", repair: "Train repaired!" }[ev.loot];
					this.label(ev.x, ev.y, 2.5, text, `#${c.toString(16).padStart(6, "0")}`, 24, 1.4);
					break;
				}
				case "restored":
					for (const c of game.cars) { this.emit(game.trainX + c.off, 0, 1.8, 24, 0x8affc0, 4, 0.9, 0.2, 1.2); this.addFx("ring", game.trainX + c.off, 0, 4.5, 0x8affc0, 0.8, DECK); }
					break;
				case "wagon": {
					const c = game.cars[ev.id];
					this.addFx("flash", game.trainX + c.off, 0, 4, 0xffcf3a, 0.5, DECK);
					this.emit(game.trainX + c.off, 0, 1.8, 40, 0xffcf3a, 5, 0.8, 0.22, 1.2);
					break;
				}
				case "tracer":
					this.tracers.push({ x1: ev.x1, y1: ev.y1, x2: ev.x2, y2: ev.y2, life: 0.08 });
					this.emit(ev.x2, ev.y2, 0.6, 2, 0x9fe0ff, 4, 0.15, 0.14);
					break;
				case "coin": {
					const tier = coinTier(ev.v);
					if (ev.hero === this.localId || (this.party && ev.v >= 2)) this.label(ev.x, ev.y, 1.4, `+${ev.v}`, tier === 3 ? "#d8b8ff" : "#ffd84a", 14 + tier * 4, 0.7);
					this.emit(ev.x, ev.y, 0.7, 3 + tier * 5, tier === 3 ? 0xc89bff : COIN_COLOR[tier], 3 + tier, 0.3 + tier * 0.1, 0.14, 1.2);
					if (tier >= 2) this.addFx("ring", ev.x, ev.y, 1.2 + tier * 0.4, tier === 3 ? 0xc89bff : 0xffcf3a, 0.35);
					break;
				}
				case "build": case "sell": {
					const p = game.padPos(ev.pad);
					this.addFx("ring", p.x, p.y, 2, 0xffcf3a, 0.4, DECK);
					this.emit(p.x, p.y, DECK + 0.4, 14, 0xffcf3a, 4, 0.5, 0.16, 1.2);
					break;
				}
				case "towerDown": {
					const p = game.padPos(ev.pad);
					this.addFx("flash", p.x, p.y, 2.2, 0xff7040, 0.4, DECK);
					this.emit(p.x, p.y, DECK + 0.6, 20, 0x3c4148, 6, 0.8, 0.3);
					break;
				}
				case "carDown": {
					const c = game.cars[ev.id];
					this.addFx("flash", game.trainX + c.off, 0, 4, 0xff7040, 0.6, DECK);
					this.emit(game.trainX + c.off, 0, 1.5, 50, 0x6a6058, 7, 1.1, 0.45);
					this.kick(0.6);
					break;
				}
				case "carHit":
					if (this.cars[ev.id]) this.cars[ev.id].flash = 0.12;
					break;
				case "repair": {
					const c = game.cars[ev.id];
					this.emit(game.trainX + c.off, 0, 1.8, 20, 0x8affc0, 3, 0.6, 0.18, 1.2);
					break;
				}
				case "heroDown": {
					const h = game.heroes.find((h) => h.id === ev.id);
					if (h) this.emit(h.x, h.y, 1, 24, HERO_COLORS[h.slot % HERO_COLORS.length], 5, 0.8, 0.22);
					break;
				}
				case "spit":
					this.emit(ev.x, ev.y, 0.6, 2, 0x9dff3a, 2, 0.2, 0.15);
					break;
			}
		}
	}

	private kick(amount: number) {
		if (!this.reduceMotion) this.shake = Math.max(this.shake, amount);
	}

	// ---------- per frame ----------

	draw(game: Game, alpha: number, dt: number, o: DrawOpts) {
		this.buildTrain(game);
		this.localId = o.localId;
		this.party = o.party;
		const { now } = o;
		const d = this.dummy;
		const ip = (a: number, b: number) => lerp(a, b, alpha);
		const simT = game.t - (1 - alpha) * DT;
		const trainX = game.trainX - (1 - alpha) * game.speed * DT;

		// the train
		game.cars.forEach((car, i) => {
			const v = this.cars[i];
			v.group.position.set(trainX + car.off, 0, 0);
			v.group.rotation.z = car.alive ? Math.sin(now * 0.004 + i) * 0.004 : 0.05;
			if (car.hp < v.hp) v.flash = Math.max(v.flash, 0.08);
			v.hp = car.hp;
			v.flash = Math.max(0, v.flash - dt);
			const dmg = 1 - car.hp / car.maxHp;
			for (const m of v.mats) {
				m.emissive.setRGB(v.flash > 0 ? 0.55 : dmg * 0.3, 0, 0);
			}
			if (!car.alive) {
				for (const m of v.mats) m.emissive.setRGB(0.05, 0.03, 0.02);
				if (Math.random() < dt * 8) this.emit(trainX + car.off + (Math.random() - 0.5) * car.len, (Math.random() - 0.5) * 3, DECK + 0.5, 1, 0x3b3430, 1.2, 1.4, 0.7, 1.2, -1.5);
			}
		});
		// locomotive smoke
		this.smokeT += dt;
		if (this.smokeT > 0.12 / THROTTLE_SMOKE[game.throttle]) {
			this.smokeT = 0;
			this.emit(trainX + 0.6, 0, DECK + 3.1, 1, 0xb9b0a8, 1.2, 1.4, 0.45, 1.6, -1.2);
		}

		// heroes
		const seen = new Set<string>();
		let me: { x: number; y: number } | null = null;
		const alive: { x: number; y: number }[] = [];
		for (const h of game.heroes) {
			seen.add(h.id);
			let g = this.heroObjs.get(h.id);
			if (!g) { g = this.heroModel(h.slot, h.name, o.party); this.heroObjs.set(h.id, g); }
			g.visible = h.alive;
			const x = ip(h.px, h.x), y = ip(h.py, h.y);
			const onBoard = game.onTrain(x, y);
			const moving = Math.hypot(h.x - h.px - (onBoard ? game.speed * DT : 0), h.y - h.py) > 0.01;
			g.position.set(x, (onBoard ? DECK : 0) + (moving ? Math.abs(Math.sin(now * 0.018)) * 0.12 : 0), -y);
			const aimA = h.id === o.localId && o.aim && h.alive ? Math.atan2(o.aim.y - y, o.aim.x - x) : h.aim;
			g.getObjectByName("rig")!.rotation.y = aimA;
			const gun = g.getObjectByName("gun") as THREE.Mesh;
			if (gun.userData.lvl !== h.gun) {
				gun.userData.lvl = h.gun;
				gun.scale.set(1 + h.gun * 0.18, 1 + h.gun * 0.25, 1 + h.gun * 0.4);
				gun.position.x = 0.55 + h.gun * 0.08;
				const m = gun.material as THREE.MeshStandardMaterial;
				m.color.set([0x2b2f36, 0x4a5260, 0x8a6a2a, 0xb08a2a, 0xffcf3a][h.gun] ?? 0xffcf3a);
				m.emissive.set(h.gun >= 4 ? 0x5a3a00 : 0x000000);
			}
			if (h.id === o.localId) me = { x, y };
			if (h.alive) alive.push({ x, y });
		}
		for (const [id, g] of this.heroObjs) if (!seen.has(id)) { this.scene.remove(g); this.heroObjs.delete(id); }

		// the Swarm's colour shows what it has hardened against
		let top: (typeof DAMAGE_KINDS)[number] = "kinetic";
		for (const k of DAMAGE_KINDS) if (game.resist[k] > game.resist[top]) top = k;
		const level = game.resist[top] / 0.5;
		const tint = ADAPT_TINT[top].map((c) => lerp(1, c, Math.min(1, level)));

		const counts: Record<EnemyKind, number> = { skitter: 0, brute: 0, spitter: 0, boomer: 0, brood: 0, worm: 0 };
		let wi = 0;
		for (const e of game.enemies) {
			const m = this.enemyMesh[e.kind];
			const i = counts[e.kind];
			if (e.kind === "worm") {
				// the body trails behind the head, half buried in the sand
				for (let k = 1; k <= WORM_SEGS && wi < WORM_SEGS * 4; k++) {
					const sx = ip(e.px, e.x) - k * 1.55, sy = ip(e.py, e.y) + Math.sin(now * 0.004 - k * 0.7) * 0.5;
					const r = 1.5 * (1 - k / (WORM_SEGS + 4));
					d.position.set(sx, 0.35 + Math.sin(now * 0.005 - k * 0.6) * 0.35, -sy);
					d.rotation.set(0, 0, 0);
					d.scale.set(r * 1.1, r, r);
					d.updateMatrix();
					this.wormMesh.setMatrixAt(wi++, d.matrix);
				}
				if (Math.random() < dt * 20) this.emit(ip(e.px, e.x) - Math.random() * 18, (Math.random() - 0.5) * 3, 0.2, 2, 0xd9a86c, 3, 0.6, 0.3, 0.8);
			}
			if (i >= ENEMY_CAP[e.kind]) continue;
			counts[e.kind]++;
			const x = ip(e.px, e.x), y = ip(e.py, e.y);
			const wob = Math.sin(now * 0.02 + e.id * 1.7);
			const sc = e.r / ENEMY_BASE_R[e.kind];
			d.position.set(x, ENEMY_Y[e.kind] * sc + Math.abs(wob) * (e.kind === "skitter" ? 0.12 : 0.05), -y);
			d.rotation.set(0, e.face, wob * 0.08);
			const pulse = e.kind === "boomer" ? 1 + Math.sin(now * 0.025 + e.id) * 0.08 : 1;
			d.scale.set(sc * pulse, sc * (1 + wob * 0.06) * pulse, sc * pulse);
			d.updateMatrix();
			m.setMatrixAt(i, d.matrix);
			const hitAge = simT - e.flash;
			if (hitAge >= 0 && hitAge < 0.08) this.tmpColor.setRGB(3, 3, 3);
			else if (simT < e.slowUntil) this.tmpColor.setRGB(0.65, 1.1, 1.8);
			else this.tmpColor.setRGB(tint[0], tint[1], tint[2]);
			m.setColorAt(i, this.tmpColor);
		}
		this.wormMesh.count = wi;
		this.wormMesh.instanceMatrix.needsUpdate = true;
		this.trackDamage(game, ip);

		let ki = 0;
		for (const c of game.crates) {
			if (ki >= 40) break;
			d.position.set(c.x, 0.55 + Math.abs(Math.sin(now * 0.003 + c.id)) * 0.25, -c.y);
			d.rotation.set(0, now * 0.0012 + c.id, 0);
			d.scale.set(1, 1, 1);
			d.updateMatrix();
			this.crateMesh.setMatrixAt(ki, d.matrix);
			d.position.set(c.x, 6, -c.y);
			d.rotation.set(0, 0, 0);
			d.scale.set(1 + Math.sin(now * 0.006 + c.id) * 0.2, 12, 1 + Math.sin(now * 0.006 + c.id) * 0.2);
			d.updateMatrix();
			this.beamMesh.setMatrixAt(ki++, d.matrix);
		}
		this.crateMesh.count = this.beamMesh.count = ki;
		this.crateMesh.instanceMatrix.needsUpdate = true;
		this.beamMesh.instanceMatrix.needsUpdate = true;

		for (const k of Object.keys(counts) as EnemyKind[]) {
			const m = this.enemyMesh[k];
			m.count = counts[k];
			m.instanceMatrix.needsUpdate = true;
			if (m.instanceColor) m.instanceColor.needsUpdate = true;
		}

		// copper, silver, gold coins and purple gems for the big ones
		let ci = 0, gi2 = 0;
		for (const c of game.coins) {
			const age = game.t - c.born;
			if (age > COIN_LIFE - 3 && Math.floor(now / 120) % 2 === 0) continue;
			const tier = coinTier(c.v);
			const x = ip(c.px, c.x), y = -ip(c.py, c.y);
			const grow = Math.min(1, age * 6);
			if (tier === 3) {
				d.position.set(x, 0.8 + Math.sin(now * 0.005 + c.id) * 0.2, y);
				d.rotation.set(0, now * 0.004 + c.id, 0);
				d.scale.set(grow, grow * 1.4, grow);
				d.updateMatrix();
				this.gemMesh.setMatrixAt(gi2++, d.matrix);
				if (Math.random() < dt * 6) this.emit(c.x, c.y, 0.9, 1, 0xe2c8ff, 1.5, 0.5, 0.1, 1, -2);
				continue;
			}
			d.position.set(x, 0.45 + tier * 0.08 + Math.sin(now * 0.006 + c.id) * 0.12, y);
			d.rotation.set(Math.sin(now * 0.005 + c.id) * 0.5, now * 0.003 + c.id, 0.35);
			const s = grow * COIN_SIZE[tier];
			d.scale.set(s, s, s);
			d.updateMatrix();
			this.coinMesh.setColorAt(ci, this.tmpColor.set(COIN_COLOR[tier]));
			this.coinMesh.setMatrixAt(ci++, d.matrix);
		}
		this.coinMesh.count = ci;
		this.coinMesh.instanceMatrix.needsUpdate = true;
		if (this.coinMesh.instanceColor) this.coinMesh.instanceColor.needsUpdate = true;
		this.gemMesh.count = gi2;
		this.gemMesh.instanceMatrix.needsUpdate = true;

		let bi = 0;
		for (const b of game.bullets) {
			if (bi >= 600) break;
			d.position.set(ip(b.px, b.x), 1.6, -ip(b.py, b.y));
			d.rotation.set(0, Math.atan2(b.vy, b.vx), 0);
			d.scale.set(1, 1, 1);
			d.updateMatrix();
			this.bulletMesh.setMatrixAt(bi++, d.matrix);
		}
		this.bulletMesh.count = bi;
		this.bulletMesh.instanceMatrix.needsUpdate = true;
		let si = 0;
		for (const s of game.spits) {
			d.position.set(ip(s.px, s.x), 1.1, -ip(s.py, s.y));
			d.rotation.set(0, 0, 0);
			d.scale.set(1, 1, 1);
			d.updateMatrix();
			this.spitMesh.setMatrixAt(si++, d.matrix);
		}
		this.spitMesh.count = si;
		this.spitMesh.instanceMatrix.needsUpdate = true;

		let gi = 0;
		for (const g of game.grenades) {
			const t = Math.min(1, (simT - g.t0) / (g.t1 - g.t0));
			d.position.set(lerp(g.sx, g.tx, t), 1.4 + Math.sin(t * Math.PI) * 4, -lerp(g.sy, g.ty, t));
			d.rotation.set(t * 8, 0, t * 5);
			d.scale.set(1, 1, 1);
			d.updateMatrix();
			this.grenadeMesh.setMatrixAt(gi++, d.matrix);
		}
		this.grenadeMesh.count = gi;
		this.grenadeMesh.instanceMatrix.needsUpdate = true;

		this.strikeRings.forEach((r, i) => {
			const s = game.strikes[i];
			r.visible = !!s;
			if (!s) return;
			const left = Math.max(0, s.at - simT);
			r.position.set(s.x, 0.15, -s.y);
			r.scale.setScalar(HERO.ultRadius * (0.3 + 0.7 * (1 - left / HERO.ultDelay)));
			(r.material as THREE.MeshBasicMaterial).opacity = 0.5 + 0.5 * Math.abs(Math.sin(now * 0.03));
		});

		// pads and towers ride on the wagons
		let rangePad = -1;
		game.pads.forEach((pad, i) => {
			const x = trainX + pad.off;
			const ring = this.padRings[i];
			ring.position.set(x, DECK + 0.05, 0);
			const tw = game.towers[i];
			const usable = game.padUsable(i);
			ring.visible = usable;
			let near: number | null = null;
			for (const h of game.heroes) if (h.alive && Math.hypot(h.x - x, h.y) < HERO.padReach) near = HERO_COLORS[h.slot % HERO_COLORS.length];
			const mat = ring.material as THREE.MeshBasicMaterial;
			if (tw?.manned) { mat.color.set(0xffcf3a); mat.opacity = 0.7 + Math.sin(now * 0.02) * 0.3; }
			else if (near !== null) { mat.color.set(near); mat.opacity = 0.95; }
			else { mat.color.set(0x36c9ff); mat.opacity = tw ? 0.12 : 0.4 + Math.sin(now * 0.004 + i) * 0.15; }
			if (me && tw && Math.hypot(me.x - x, me.y) < HERO.padReach) rangePad = i;

			const key = tw ? `${tw.kind}${tw.lvl}` : "";
			const cur = this.towerObjs[i];
			if ((cur?.key ?? "") !== key) {
				if (cur) this.scene.remove(cur.group);
				this.towerObjs[i] = null;
				if (tw) {
					const { group, head } = this.towerModel(tw.kind, tw.lvl);
					this.scene.add(group);
					this.towerObjs[i] = { key, group, head };
				}
			}
			const obj = this.towerObjs[i];
			if (tw && obj) {
				obj.group.position.set(x, DECK, 0);
				obj.head.rotation.y = tw.kind === "frost" ? now * 0.002 : tw.aim;
				if (tw.kind === "flamer" && tw.firing && Math.random() < (this.high ? 1 : 0.5)) {
					const range = TOWER.flamer.range[tw.lvl];
					for (let k = 0; k < 3; k++) {
						const a = tw.aim + (Math.random() - 0.5) * 0.9, s = range * (1.6 + Math.random());
						this.parts.push({
							x: x + Math.cos(tw.aim) * 1.1, y: DECK + 1.0, z: -Math.sin(tw.aim) * 1.1,
							vx: Math.cos(a) * s + game.speed, vy: 0.4 + Math.random(), vz: -Math.sin(a) * s,
							life: 0.32, max: 0.32, size: 0.35 + Math.random() * 0.35,
							r: 1, g: 0.45 + Math.random() * 0.4, b: 0.1, grav: -2,
						});
					}
				}
			}
		});
		const rtw = rangePad >= 0 ? game.towers[rangePad] : null;
		this.rangeRing.visible = !!rtw;
		if (rtw) {
			this.rangeRing.position.set(trainX + game.pads[rangePad].off, 0.1, 0);
			this.rangeRing.scale.setScalar(TOWER[rtw.kind].range[rtw.lvl]);
		}

		this.aimRing.visible = !!o.aim && !!me;
		if (o.aim) this.aimRing.position.set(o.aim.x, 0.1, -o.aim.y);

		this.stepParticles(dt);
		this.stepFx(dt);

		// camera: your own hero, or everyone plus the train on a shared screen
		const mid = trainX + (game.cars[0].off + game.cars[game.cars.length - 1].off) / 2;
		let fx = mid, fy = 0, want = 1;
		if (me && !o.party) { fx = me.x; fy = me.y; }
		else if (alive.length) {
			const xs = alive.map((p) => p.x).concat([trainX + 4, trainX + game.cars[game.cars.length - 1].off]);
			const ys = alive.map((p) => p.y).concat([0]);
			fx = (Math.min(...xs) + Math.max(...xs)) / 2;
			fy = (Math.min(...ys) + Math.max(...ys)) / 2;
			const spread = Math.max((Math.max(...xs) - Math.min(...xs)) / (this.camera.aspect * 1.1), Math.max(...ys) - Math.min(...ys));
			want = Math.max(1.05, Math.min(1.9, spread / 30));
		}
		if (o.party && !me && !alive.length) want = 1.2;
		const k = 1 - Math.exp(-dt * 5);
		this.camTarget.x += (fx - this.camTarget.x) * k;
		this.camTarget.z += (Math.max(-30, Math.min(30, -fy)) - this.camTarget.z) * k;
		this.camDist += (want - this.camDist) * (1 - Math.exp(-dt * 1.5));
		const portrait = this.camera.aspect < 1;
		const dist = this.camDist * (portrait ? 1.85 : this.camera.aspect < 1.4 ? 1.1 : 1);
		this.shake = Math.max(0, this.shake - dt * 2.5);
		const sx = (Math.random() - 0.5) * this.shake, sz = (Math.random() - 0.5) * this.shake;
		this.camera.position.set(this.camTarget.x + sx, 44 * dist, this.camTarget.z + 29 * dist + sz);
		this.camera.lookAt(this.camTarget.x + sx * 0.5, 0, this.camTarget.z + sz * 0.5);
		this.sun.position.set(this.camTarget.x + 25, 60, this.camTarget.z + 18);
		this.sun.target.position.copy(this.camTarget);

		this.updateScenery(game, this.camTarget.x);
		this.gl.render(this.scene, this.camera);
		this.drawLabels(dt);
	}

	// damage numbers: every enemy's lost health, popped every quarter second
	private trackDamage(game: Game, ip: (a: number, b: number) => number) {
		const now = game.t;
		const live = new Set<number>();
		for (const e of game.enemies) {
			live.add(e.id);
			const s = this.hpSeen.get(e.id);
			const x = ip(e.px, e.x), y = ip(e.py, e.y);
			if (!s) { this.hpSeen.set(e.id, { hp: e.hp, acc: 0, at: now, x, y }); continue; }
			s.acc += Math.max(0, s.hp - e.hp);
			s.hp = e.hp;
			s.x = x;
			s.y = y;
			if (s.acc >= 1 && now - s.at > 0.25) this.popDamage(s, e.r, now);
		}
		for (const [id, s] of this.hpSeen) {
			if (live.has(id)) continue;
			if (s.acc >= 1) this.popDamage(s, 1, now);
			this.hpSeen.delete(id);
		}
	}

	private popDamage(s: { acc: number; at: number; x: number; y: number }, r: number, now: number) {
		if (this.labels.length < 90) this.label(s.x + (Math.random() - 0.5) * 0.6, s.y, 1.2 + r, String(Math.round(s.acc)), "#ffffff", s.acc >= 100 ? 20 : 15, 0.55);
		s.acc = 0;
		s.at = now;
	}

	private label(x: number, y: number, z: number, text: string, color: string, size: number, life: number) {
		this.labels.push({ x, y, z, text, color, size, life, max: life });
	}

	private drawLabels(dt: number) {
		const g = this.ctx2d, cv = this.overlay;
		g.setTransform(1, 0, 0, 1, 0, 0);
		g.clearRect(0, 0, cv.width, cv.height);
		if (!this.labels.length) return;
		const dpr = cv.width / Math.max(1, cv.clientWidth);
		g.textAlign = "center";
		g.textBaseline = "middle";
		g.lineJoin = "round";
		const v = new THREE.Vector3();
		this.labels = this.labels.filter((l) => (l.life -= dt) > 0);
		for (const l of this.labels) {
			const t = 1 - l.life / l.max;
			v.set(l.x, l.z + t * 1.6, -l.y).project(this.camera);
			if (v.z > 1) continue;
			const sx = (v.x * 0.5 + 0.5) * cv.width, sy = (-v.y * 0.5 + 0.5) * cv.height;
			const pop = t < 0.15 ? 0.7 + t * 2 : 1;
			g.globalAlpha = Math.min(1, l.life / (l.max * 0.4));
			g.font = `700 ${Math.round(l.size * pop * dpr)}px 'Chakra Petch', system-ui, sans-serif`;
			g.lineWidth = 4 * dpr;
			g.strokeStyle = "rgba(30,14,8,0.85)";
			g.strokeText(l.text, sx, sy);
			g.fillStyle = l.color;
			g.fillText(l.text, sx, sy);
		}
		g.globalAlpha = 1;
	}

	private stepParticles(dt: number) {
		const d = this.dummy;
		let n = 0;
		const keep: Particle[] = [];
		for (const p of this.parts) {
			p.life -= dt;
			if (p.life <= 0) continue;
			p.vy -= p.grav * dt;
			p.x += p.vx * dt;
			p.y = Math.max(0.05, p.y + p.vy * dt);
			p.z += p.vz * dt;
			if (p.y <= 0.05) { p.vx *= 0.8; p.vz *= 0.8; }
			const s = p.size * (p.grav < 0 ? 0.6 + (1 - p.life / p.max) : p.life / p.max);
			d.position.set(p.x, p.y, p.z);
			d.rotation.set(p.life * 7, p.life * 5, 0);
			d.scale.set(s, s, s);
			d.updateMatrix();
			this.partMesh.setMatrixAt(n, d.matrix);
			this.tmpColor.setRGB(p.r, p.g, p.b);
			this.partMesh.setColorAt(n, this.tmpColor);
			n++;
			keep.push(p);
		}
		this.parts = keep;
		this.partMesh.count = n;
		this.partMesh.instanceMatrix.needsUpdate = true;
		if (this.partMesh.instanceColor) this.partMesh.instanceColor.needsUpdate = true;

		let ti = 0;
		this.tracers = this.tracers.filter((t) => (t.life -= dt) > 0);
		for (const t of this.tracers) {
			const dx = t.x2 - t.x1, dy = t.y2 - t.y1, len = Math.hypot(dx, dy);
			d.position.set((t.x1 + t.x2) / 2, DECK + 1, -(t.y1 + t.y2) / 2);
			d.rotation.set(0, Math.atan2(dy, dx), 0);
			d.scale.set(len, 1, 1);
			d.updateMatrix();
			this.tracerMesh.setMatrixAt(ti++, d.matrix);
		}
		this.tracerMesh.count = ti;
		this.tracerMesh.instanceMatrix.needsUpdate = true;

		// ballista bolts: a fast streak that runs out along the line
		let bi = 0;
		this.bolts = this.bolts.filter((b) => (b.life -= dt) > 0);
		for (const b of this.bolts) {
			const k = 1 - b.life / 0.18;
			const dx = b.x2 - b.x1, dy = b.y2 - b.y1, len = Math.hypot(dx, dy);
			const head = Math.min(1, k * 2), tail = Math.max(0, k * 2 - 0.6);
			d.position.set(b.x1 + dx * (head + tail) / 2, DECK + 1.1, -(b.y1 + dy * (head + tail) / 2));
			d.rotation.set(0, Math.atan2(dy, dx), 0);
			d.scale.set(Math.max(0.5, len * (head - tail)), 1, 1);
			d.updateMatrix();
			this.boltMesh.setMatrixAt(bi++, d.matrix);
		}
		this.boltMesh.count = bi;
		this.boltMesh.instanceMatrix.needsUpdate = true;
	}

	private stepFx(dt: number) {
		for (const f of this.fx) {
			if (f.life <= 0) { f.mesh.visible = false; continue; }
			f.life -= dt;
			const t = 1 - Math.max(0, f.life) / f.max;
			const s = f.kind === "flash" ? f.r * (0.4 + t * 0.8) : f.r * (0.2 + t * 0.8);
			f.mesh.scale.set(s, f.kind === "flash" ? s * 0.6 : s, s);
			(f.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - t) * (f.kind === "flash" ? 0.55 : 0.9);
		}
	}

	screenToWorld(sx: number, sy: number): { x: number; y: number } | null {
		const rect = this.gl.domElement.getBoundingClientRect();
		const ndc = new THREE.Vector2(((sx - rect.left) / rect.width) * 2 - 1, -((sy - rect.top) / rect.height) * 2 + 1);
		this.raycaster.setFromCamera(ndc, this.camera);
		const p = new THREE.Vector3();
		if (!this.raycaster.ray.intersectPlane(this.groundPlane, p)) return null;
		return { x: p.x, y: -p.z };
	}
}

function hash(x: number, y: number) {
	let h = (x * 374761393 + y * 668265263) | 0;
	h = Math.imul(h ^ (h >>> 13), 1274126177);
	return (h ^ (h >>> 16)) >>> 0;
}

function sandTexture() {
	const c = document.createElement("canvas");
	c.width = c.height = 256;
	const g = c.getContext("2d")!;
	g.fillStyle = "#d9d0c4";
	g.fillRect(0, 0, 256, 256);
	for (let i = 0; i < 2600; i++) {
		const v = 200 + Math.floor(Math.random() * 55);
		g.fillStyle = `rgba(${v},${v - 8},${v - 20},0.35)`;
		g.fillRect(Math.random() * 256, Math.random() * 256, 1 + Math.random() * 3, 1 + Math.random() * 2);
	}
	// soft wind ripples
	g.strokeStyle = "rgba(160,140,120,0.18)";
	for (let y = 0; y < 256; y += 18) {
		g.beginPath();
		for (let x = 0; x <= 256; x += 8) g.lineTo(x, y + Math.sin(x / 20 + y) * 4);
		g.stroke();
	}
	const t = new THREE.CanvasTexture(c);
	t.wrapS = t.wrapT = THREE.RepeatWrapping;
	t.repeat.set(400 / 16, 400 / 16);
	t.colorSpace = THREE.SRGBColorSpace;
	return t;
}

function nameTag(name: string, color: number) {
	const c = document.createElement("canvas");
	c.width = 256;
	c.height = 64;
	const g = c.getContext("2d")!;
	g.font = "700 34px 'Chakra Petch', system-ui, sans-serif";
	g.textAlign = "center";
	g.textBaseline = "middle";
	g.lineWidth = 7;
	g.strokeStyle = "rgba(20,12,8,0.85)";
	g.strokeText(name.slice(0, 12), 128, 32);
	g.fillStyle = `#${color.toString(16).padStart(6, "0")}`;
	g.fillText(name.slice(0, 12), 128, 32);
	const tex = new THREE.CanvasTexture(c);
	tex.colorSpace = THREE.SRGBColorSpace;
	const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
	s.scale.set(4, 1, 1);
	s.renderOrder = 10;
	return s;
}

