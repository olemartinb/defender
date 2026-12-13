// Draws the match with Three.js. It only reads the game state; it never changes it.
// The sim's (x, y) ground plane maps to Three's (x, -z), so "up" on screen is +y.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Game, GameEvent } from "../sim/game";
import { HALF, PADS, WALL_IN } from "../sim/map";
import { BOOMER, COIN_LIFE, CORE_R, HERO, TOWER, type EnemyKind, type TowerKind } from "../sim/tuning";

const HERO_COLORS = [0x36c9ff, 0x9cff57, 0xff5fd2, 0xffd23f];
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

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
	};
}

const ENEMY_Y: Record<EnemyKind, number> = { skitter: 0.4, brute: 0.85, spitter: 0.5, boomer: 0.6, brood: 1.4 };
const ENEMY_CAP: Record<EnemyKind, number> = { skitter: 600, brute: 80, spitter: 100, boomer: 100, brood: 6 };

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

export class Renderer {
	readonly gl: THREE.WebGLRenderer;
	private scene = new THREE.Scene();
	readonly camera = new THREE.PerspectiveCamera(40, 1, 1, 400);
	private sun: THREE.DirectionalLight;
	private camTarget = new THREE.Vector3();
	private shake = 0;
	private reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
	high = true;

	private enemyMesh = {} as Record<EnemyKind, THREE.InstancedMesh>;
	private coinMesh: THREE.InstancedMesh;
	private bulletMesh: THREE.InstancedMesh;
	private spitMesh: THREE.InstancedMesh;
	private partMesh: THREE.InstancedMesh;
	private tracerMesh: THREE.InstancedMesh;
	private grenadeMesh: THREE.InstancedMesh;
	private parts: Particle[] = [];
	private tracers: { x1: number; y1: number; x2: number; y2: number; life: number }[] = [];
	private fx: Fx[] = [];
	private structMeshes: THREE.Mesh[] = [];
	private rubble: THREE.Mesh[] = [];
	private structHp: number[] = [];
	private structFlash: number[] = [];
	private padMeshes: THREE.Mesh[] = [];
	private padRings: THREE.Mesh[] = [];
	private towerObjs: ({ key: string; group: THREE.Group; head: THREE.Object3D } | null)[] = PADS.map(() => null);
	private heroObjs = new Map<string, THREE.Group>();
	private core: THREE.Group;
	private coreGem: THREE.Mesh;
	private coreRing: THREE.Mesh;
	private aimRing: THREE.Mesh;
	private rangeRing: THREE.Mesh;
	private strikeRings: THREE.Mesh[] = [];
	private dummy = new THREE.Object3D();
	private tmpColor = new THREE.Color();
	private raycaster = new THREE.Raycaster();
	private ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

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
		s.fog = new THREE.Fog(sky, 85, 170);
		s.add(new THREE.HemisphereLight(0xfff1dc, 0x8a4a2a, 1.25));
		this.sun = new THREE.DirectionalLight(0xffe8c4, 2.3);
		this.sun.position.set(25, 50, 18);
		this.sun.castShadow = true;
		this.sun.shadow.mapSize.set(2048, 2048);
		const sc = this.sun.shadow.camera;
		sc.left = -60; sc.right = 60; sc.top = 60; sc.bottom = -60; sc.near = 1; sc.far = 160;
		this.sun.shadow.bias = -0.0008;
		s.add(this.sun, this.sun.target);

		this.buildGround();
		this.buildPads();
		this.core = this.buildCore();
		this.coreGem = this.core.getObjectByName("gem") as THREE.Mesh;
		this.coreRing = this.core.getObjectByName("ring") as THREE.Mesh;

		// crowds: one instanced mesh per enemy type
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

		const coinGeo = new THREE.CylinderGeometry(0.4, 0.4, 0.1, 14); // lies flat, tilts as it bobs so it catches the light
		this.coinMesh = new THREE.InstancedMesh(coinGeo, new THREE.MeshStandardMaterial({ color: 0xffcf3a, emissive: 0x7a5200, metalness: 0.6, roughness: 0.3 }), 900);
		this.coinMesh.count = 0;
		this.coinMesh.frustumCulled = false;
		s.add(this.coinMesh);

		this.bulletMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.12, 0.12), new THREE.MeshBasicMaterial({ color: 0xfff3a0 }), 400);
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
		for (let i = 0; i < 6; i++) {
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
		this.camera.aspect = w / h;
		this.camera.updateProjectionMatrix();
	}

	// ---------- the world ----------

	private buildGround() {
		const size = 240, segs = 120;
		const geo = new THREE.PlaneGeometry(size, size, segs, segs).rotateX(-Math.PI / 2);
		const pos = geo.attributes.position;
		const colors = new Float32Array(pos.count * 3);
		const c = new THREE.Color();
		for (let i = 0; i < pos.count; i++) {
			const x = pos.getX(i), z = pos.getZ(i);
			const edge = Math.max(Math.abs(x), Math.abs(z));
			// dunes stay low near the fight so they never hide enemies
			const far = THREE.MathUtils.smoothstep(edge, WALL_IN + 6, HALF + 10);
			const h = (Math.sin(x * 0.09 + Math.cos(z * 0.05)) * 0.5 + Math.cos(z * 0.07 + x * 0.02) * 0.5) * (0.25 + far * 3.2) - 0.05;
			pos.setY(i, Math.max(-0.05, h * (edge < WALL_IN + 2 ? 0 : 1)));
			const n = Math.sin(x * 0.7) * Math.cos(z * 0.6) * 0.03 + Math.sin(x * 0.13 + z * 0.17) * 0.04;
			c.setHSL(0.07 + n * 0.3, 0.58, 0.56 + n + h * 0.03);
			colors.set([c.r, c.g, c.b], i * 3);
		}
		geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
		geo.computeVertexNormals();
		const ground = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true }));
		ground.receiveShadow = true;
		this.scene.add(ground);

		// the compound floor
		const floor = new THREE.Mesh(new THREE.PlaneGeometry(WALL_IN * 2, WALL_IN * 2).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0xc58652 }));
		floor.position.y = 0.02;
		floor.receiveShadow = true;
		this.scene.add(floor);
		const tiles = new THREE.GridHelper(WALL_IN * 2, 10, 0xa5683c, 0xa5683c);
		tiles.position.y = 0.04;
		(tiles.material as THREE.Material).transparent = true;
		(tiles.material as THREE.Material).opacity = 0.35;
		this.scene.add(tiles);

		// rail track north of the walls (the supply train arrives here later)
		const railY = 27;
		const rail = new THREE.BoxGeometry(HALF * 2 + 40, 0.12, 0.12);
		const railMat = new THREE.MeshLambertMaterial({ color: 0x6e5a4c });
		for (const off of [-0.7, 0.7]) {
			const r = new THREE.Mesh(rail, railMat);
			r.position.set(0, 0.12, -(railY + off));
			this.scene.add(r);
		}
		const ties = new THREE.InstancedMesh(new THREE.BoxGeometry(0.35, 0.08, 2.1), new THREE.MeshLambertMaterial({ color: 0x5a3b26 }), 120);
		for (let i = 0; i < 120; i++) {
			this.dummy.position.set(-70 + i * 1.2, 0.05, -railY);
			this.dummy.rotation.set(0, 0, 0);
			this.dummy.scale.set(1, 1, 1);
			this.dummy.updateMatrix();
			ties.setMatrixAt(i, this.dummy.matrix);
		}
		ties.receiveShadow = true;
		this.scene.add(ties);

		// rocks and scrap
		const rocks = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0), new THREE.MeshLambertMaterial({ color: 0xa85f37 }), 90);
		let seed = 11;
		const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
		for (let i = 0; i < 90; i++) {
			let x = 0, y = 0;
			do { x = (rnd() - 0.5) * 2 * (HALF + 20); y = (rnd() - 0.5) * 2 * (HALF + 20); } while (Math.max(Math.abs(x), Math.abs(y)) < WALL_IN + 8 || Math.abs(y - railY) < 3);
			const s = 0.3 + rnd() * rnd() * 2;
			this.dummy.position.set(x, s * 0.3, -y);
			this.dummy.rotation.set(rnd() * 3, rnd() * 3, rnd() * 3);
			this.dummy.scale.set(s, s * 0.7, s);
			this.dummy.updateMatrix();
			rocks.setMatrixAt(i, this.dummy.matrix);
		}
		rocks.castShadow = true;
		rocks.receiveShadow = true;
		this.scene.add(rocks);
	}

	private ensureStructs(game: Game) {
		if (this.structMeshes.length) return;
		for (const st of game.structs) {
			const isGate = st.kind === "gate";
			const h = isGate ? 2.0 : 2.6;
			const geo = new THREE.BoxGeometry(st.w, h, st.h);
			const mat = isGate
				? new THREE.MeshStandardMaterial({ color: 0x5f6b78, metalness: 0.5, roughness: 0.45, emissive: 0x000000 })
				: new THREE.MeshLambertMaterial({ color: 0xd9a46b, emissive: 0x000000 });
			const m = new THREE.Mesh(geo, mat);
			m.position.set(st.x, h / 2, -st.y);
			m.castShadow = true;
			m.receiveShadow = true;
			if (isGate) {
				// glowing stripe so gates read at a glance
				const stripe = new THREE.Mesh(new THREE.BoxGeometry(st.w + 0.02, 0.18, st.h + 0.02), new THREE.MeshBasicMaterial({ color: 0x36c9ff }));
				stripe.position.y = h * 0.25;
				m.add(stripe);
			} else {
				// crenellations
				const n = Math.max(1, Math.round(Math.max(st.w, st.h) / 1.6));
				for (let i = 0; i < n; i++) {
					const t = (i + 0.5) / n - 0.5;
					const b = new THREE.Mesh(new THREE.BoxGeometry(st.w > st.h ? 0.8 : st.w + 0.1, 0.6, st.w > st.h ? st.h + 0.1 : 0.8), mat);
					b.position.set(st.w > st.h ? t * st.w : 0, h / 2 + 0.3, st.w > st.h ? 0 : -t * st.h);
					b.castShadow = true;
					m.add(b);
				}
			}
			this.scene.add(m);
			this.structMeshes.push(m);
			const rub = new THREE.Mesh(new THREE.BoxGeometry(st.w * 0.9, 0.35, st.h * 0.9), new THREE.MeshLambertMaterial({ color: 0x8a5a3a }));
			rub.position.set(st.x, 0.18, -st.y);
			rub.visible = false;
			this.scene.add(rub);
			this.rubble.push(rub);
			this.structHp.push(st.hp);
			this.structFlash.push(0);
		}
	}

	private buildPads() {
		const geo = new THREE.CylinderGeometry(1.25, 1.35, 0.14, 6);
		const ringGeo = new THREE.RingGeometry(1.1, 1.32, 6).rotateX(-Math.PI / 2);
		for (const p of PADS) {
			const m = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: 0x9a7452 }));
			m.position.set(p.x, 0.08, -p.y);
			m.receiveShadow = true;
			this.scene.add(m);
			this.padMeshes.push(m);
			const r = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0x36c9ff, transparent: true, opacity: 0.6 }));
			r.position.set(p.x, 0.17, -p.y);
			this.scene.add(r);
			this.padRings.push(r);
		}
	}

	private buildCore() {
		const g = new THREE.Group();
		const base = new THREE.Mesh(new THREE.CylinderGeometry(CORE_R, CORE_R + 0.3, 1, 10), new THREE.MeshStandardMaterial({ color: 0x4a525c, metalness: 0.6, roughness: 0.4 }));
		base.position.y = 0.5;
		base.castShadow = true;
		base.receiveShadow = true;
		g.add(base);
		const pylonGeo = new THREE.BoxGeometry(0.35, 2.2, 0.35);
		for (let i = 0; i < 4; i++) {
			const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
			const p = new THREE.Mesh(pylonGeo, base.material);
			p.position.set(Math.cos(a) * (CORE_R - 0.4), 1.6, Math.sin(a) * (CORE_R - 0.4));
			p.castShadow = true;
			g.add(p);
		}
		const gem = new THREE.Mesh(new THREE.OctahedronGeometry(1.1, 0), new THREE.MeshStandardMaterial({ color: 0x7fffe1, emissive: 0x36c9ff, emissiveIntensity: 1.4, metalness: 0.2, roughness: 0.2 }));
		gem.name = "gem";
		gem.position.y = 2.9;
		gem.castShadow = true;
		g.add(gem);
		const ring = new THREE.Mesh(new THREE.TorusGeometry(1.7, 0.08, 8, 40), new THREE.MeshBasicMaterial({ color: 0x9ff4ff }));
		ring.name = "ring";
		ring.position.y = 2.9;
		g.add(ring);
		this.scene.add(g);
		return g;
	}

	private towerModel(kind: TowerKind, lvl: number) {
		const g = new THREE.Group();
		const col = { blaster: 0x3f8fd6, flamer: 0xe0602a, frost: 0x59d6ee }[kind];
		const dark = new THREE.MeshStandardMaterial({ color: 0x3c4148, metalness: 0.5, roughness: 0.5 });
		const main = new THREE.MeshStandardMaterial({ color: col, metalness: 0.3, roughness: 0.45 });
		const base = new THREE.Mesh(new THREE.CylinderGeometry(1.0, 1.25, 1.0, 8), dark);
		base.position.y = 0.6;
		base.castShadow = true;
		g.add(base);
		for (let i = 0; i <= lvl; i++) {
			const pip = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.22, 0.22), new THREE.MeshBasicMaterial({ color: 0xffcf3a }));
			const a = -Math.PI / 2 + (i - lvl / 2) * 0.45;
			pip.position.set(Math.cos(a) * 1.12, 0.75, -Math.sin(a) * 1.12);
			g.add(pip);
		}
		const head = new THREE.Group();
		head.position.y = 1.35;
		const s = 1 + lvl * 0.12;
		head.scale.setScalar(s);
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

	private heroModel(slot: number) {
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
		const gun = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.18, 0.18), dark);
		gun.position.set(0.55, 0.95, 0.3);
		const legs = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.4, 0.6), dark);
		legs.position.y = 0.2;
		g.add(body, head, visor, pack, gun, legs);
		g.traverse((o) => { o.castShadow = true; });
		// a soft ring under the hero so you never lose yourself in a crowd
		const ring = new THREE.Mesh(new THREE.RingGeometry(0.75, 0.95, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.8, depthWrite: false }));
		ring.position.y = 0.06;
		ring.name = "ring";
		g.add(ring);
		this.scene.add(g);
		return g;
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

	private addFx(kind: Fx["kind"], x: number, y: number, r: number, color: number, life: number) {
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
		f.mesh.position.set(x, kind === "flash" ? 0.6 : 0.2, -y);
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
					const big = ev.kind === "brood" ? 4 : ev.kind === "brute" ? 2 : 1;
					const col = { skitter: 0x8b1e2d, brute: 0x5b2a6b, spitter: 0x7ccf3a, boomer: 0xff7a1a, brood: 0xb34aff }[ev.kind];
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
				case "pulse":
					this.addFx("ring", ev.x, ev.y, ev.r, 0x8ff4ff, 0.5);
					break;
				case "tracer":
					this.tracers.push({ x1: ev.x1, y1: ev.y1, x2: ev.x2, y2: ev.y2, life: 0.08 });
					this.emit(ev.x2, ev.y2, 0.6, 2, 0x9fe0ff, 4, 0.15, 0.14);
					break;
				case "coin":
					this.emit(ev.x, ev.y, 0.7, 4, 0xffcf3a, 3, 0.3, 0.14, 1.2);
					break;
				case "build": case "sell": {
					const p = PADS[ev.pad];
					this.addFx("ring", p.x, p.y, 2.2, 0xffcf3a, 0.4);
					this.emit(p.x, p.y, 0.6, 14, 0xffcf3a, 4, 0.5, 0.16, 1.2);
					break;
				}
				case "towerDown": {
					const p = PADS[ev.pad];
					this.addFx("flash", p.x, p.y, 2.2, 0xff7040, 0.4);
					this.emit(p.x, p.y, 1, 20, 0x3c4148, 6, 0.8, 0.3);
					break;
				}
				case "structDown": {
					const st = game.structs[ev.id];
					this.emit(st.x, st.y, 1.2, 40, 0xd9a46b, 7, 1, 0.4);
					this.kick(0.5);
					break;
				}
				case "repair": {
					const st = game.structs[ev.id];
					this.emit(st.x, st.y, 1.5, 16, 0x8affc0, 3, 0.6, 0.18, 1.2);
					break;
				}
				case "heroDown": {
					const h = game.heroes.find((h) => h.id === ev.id);
					if (h) this.emit(h.x, h.y, 1, 24, HERO_COLORS[h.slot % 4], 5, 0.8, 0.22);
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

	draw(game: Game, alpha: number, dt: number, localId: string, aim: { x: number; y: number } | null, now: number) {
		this.ensureStructs(game);
		const d = this.dummy;
		const ip = (a: number, b: number) => lerp(a, b, alpha);
		const simT = game.t - (1 - alpha) / 30;

		// heroes
		const seen = new Set<string>();
		let me: { x: number; y: number } | null = null;
		for (const h of game.heroes) {
			seen.add(h.id);
			let g = this.heroObjs.get(h.id);
			if (!g) { g = this.heroModel(h.slot); this.heroObjs.set(h.id, g); }
			g.visible = h.alive;
			const x = ip(h.px, h.x), y = ip(h.py, h.y);
			const moving = Math.hypot(h.x - h.px, h.y - h.py) > 0.01;
			g.position.set(x, moving ? Math.abs(Math.sin(now * 0.018)) * 0.12 : 0, -y);
			const aimA = h.id === localId && aim && h.alive ? Math.atan2(aim.y - y, aim.x - x) : h.aim;
			g.rotation.y = aimA;
			const ring = g.getObjectByName("ring")!;
			ring.rotation.y = -aimA;
			if (h.id === localId) me = { x, y };
		}
		for (const [id, g] of this.heroObjs) if (!seen.has(id)) { this.scene.remove(g); this.heroObjs.delete(id); }

		// enemies
		const counts: Record<EnemyKind, number> = { skitter: 0, brute: 0, spitter: 0, boomer: 0, brood: 0 };
		for (const e of game.enemies) {
			const m = this.enemyMesh[e.kind];
			const i = counts[e.kind];
			if (i >= ENEMY_CAP[e.kind]) continue;
			counts[e.kind]++;
			const x = ip(e.px, e.x), y = ip(e.py, e.y);
			const wob = Math.sin(now * 0.02 + e.id * 1.7);
			const sc = e.r / { skitter: 0.45, brute: 0.95, spitter: 0.55, boomer: 0.6, brood: 2 }[e.kind];
			d.position.set(x, ENEMY_Y[e.kind] * sc + Math.abs(wob) * (e.kind === "skitter" ? 0.12 : 0.05), -y);
			d.rotation.set(0, e.face, wob * 0.08);
			const pulse = e.kind === "boomer" ? 1 + Math.sin(now * 0.025 + e.id) * 0.08 : 1;
			d.scale.set(sc * pulse, sc * (1 + wob * 0.06) * pulse, sc * pulse);
			d.updateMatrix();
			m.setMatrixAt(i, d.matrix);
			const hitAge = simT - e.flash;
			if (hitAge >= 0 && hitAge < 0.08) this.tmpColor.setRGB(3, 3, 3);
			else if (simT < e.slowUntil) this.tmpColor.setRGB(0.65, 1.1, 1.8);
			else this.tmpColor.setRGB(1, 1, 1);
			m.setColorAt(i, this.tmpColor);
		}
		for (const k of Object.keys(counts) as EnemyKind[]) {
			const m = this.enemyMesh[k];
			m.count = counts[k];
			m.instanceMatrix.needsUpdate = true;
			if (m.instanceColor) m.instanceColor.needsUpdate = true;
		}

		// coins
		let ci = 0;
		for (const c of game.coins) {
			const age = game.t - c.born;
			if (age > COIN_LIFE - 3 && Math.floor(now / 120) % 2 === 0) continue;
			d.position.set(ip(c.px, c.x), 0.45 + Math.sin(now * 0.006 + c.id) * 0.12, -ip(c.py, c.y));
			d.rotation.set(Math.sin(now * 0.005 + c.id) * 0.5, now * 0.003 + c.id, 0.35);
			const s = Math.min(1, age * 6) * (c.v > 1 ? 1.25 : 1);
			d.scale.set(s, s, s);
			d.updateMatrix();
			this.coinMesh.setMatrixAt(ci++, d.matrix);
		}
		this.coinMesh.count = ci;
		this.coinMesh.instanceMatrix.needsUpdate = true;

		// bullets and spit
		let bi = 0;
		for (const b of game.bullets) {
			d.position.set(ip(b.px, b.x), 0.95, -ip(b.py, b.y));
			d.rotation.set(0, Math.atan2(b.vy, b.vx), 0);
			d.scale.set(1, 1, 1);
			d.updateMatrix();
			this.bulletMesh.setMatrixAt(bi++, d.matrix);
		}
		this.bulletMesh.count = bi;
		this.bulletMesh.instanceMatrix.needsUpdate = true;
		let si = 0;
		for (const s of game.spits) {
			d.position.set(ip(s.px, s.x), 0.9, -ip(s.py, s.y));
			d.rotation.set(0, 0, 0);
			d.scale.set(1, 1, 1);
			d.updateMatrix();
			this.spitMesh.setMatrixAt(si++, d.matrix);
		}
		this.spitMesh.count = si;
		this.spitMesh.instanceMatrix.needsUpdate = true;

		// grenades fly in an arc
		let gi = 0;
		for (const g of game.grenades) {
			const t = Math.min(1, (simT - g.t0) / (g.t1 - g.t0));
			d.position.set(lerp(g.sx, g.tx, t), 1 + Math.sin(t * Math.PI) * 4, -lerp(g.sy, g.ty, t));
			d.rotation.set(t * 8, 0, t * 5);
			d.scale.set(1, 1, 1);
			d.updateMatrix();
			this.grenadeMesh.setMatrixAt(gi++, d.matrix);
		}
		this.grenadeMesh.count = gi;
		this.grenadeMesh.instanceMatrix.needsUpdate = true;

		// strike warnings
		this.strikeRings.forEach((r, i) => {
			const s = game.strikes[i];
			r.visible = !!s;
			if (!s) return;
			const left = Math.max(0, s.at - simT);
			r.position.set(s.x, 0.15, -s.y);
			r.scale.setScalar(HERO.ultRadius * (0.3 + 0.7 * (1 - left / HERO.ultDelay)));
			(r.material as THREE.MeshBasicMaterial).opacity = 0.5 + 0.5 * Math.abs(Math.sin(now * 0.03));
		});

		// towers
		game.towers.forEach((tw, i) => {
			const key = tw ? `${tw.kind}${tw.lvl}` : "";
			const cur = this.towerObjs[i];
			if ((cur?.key ?? "") !== key) {
				if (cur) this.scene.remove(cur.group);
				this.towerObjs[i] = null;
				if (tw) {
					const { group, head } = this.towerModel(tw.kind, tw.lvl);
					group.position.set(PADS[i].x, 0.1, -PADS[i].y);
					this.scene.add(group);
					this.towerObjs[i] = { key, group, head };
				}
			}
			const obj = this.towerObjs[i];
			if (tw && obj) {
				obj.head.rotation.y = tw.aim;
				if (tw.kind === "frost") obj.head.rotation.y = now * 0.002;
				if (tw.kind === "flamer" && tw.firing && Math.random() < (this.high ? 1 : 0.5)) {
					const p = PADS[i], range = TOWER.flamer.range[tw.lvl];
					for (let k = 0; k < 3; k++) {
						const a = tw.aim + (Math.random() - 0.5) * 0.9, s = range * (1.6 + Math.random());
						this.parts.push({
							x: p.x + Math.cos(tw.aim) * 1.1, y: 1.4, z: -(p.y + Math.sin(tw.aim) * 1.1),
							vx: Math.cos(a) * s, vy: 0.8 + Math.random(), vz: -Math.sin(a) * s,
							life: 0.32, max: 0.32, size: 0.35 + Math.random() * 0.35,
							r: 1, g: 0.45 + Math.random() * 0.4, b: 0.1, grav: -2,
						});
					}
				}
			}
		});

		// walls and gates
		game.structs.forEach((st, i) => {
			const m = this.structMeshes[i];
			m.visible = st.alive;
			this.rubble[i].visible = !st.alive;
			if (st.hp < this.structHp[i]) this.structFlash[i] = 0.15;
			this.structHp[i] = st.hp;
			this.structFlash[i] = Math.max(0, this.structFlash[i] - dt);
			const mat = m.material as THREE.MeshLambertMaterial;
			const dmg = 1 - st.hp / st.maxHp;
			mat.emissive.setRGB(this.structFlash[i] > 0 ? 0.6 : dmg * 0.35, 0, 0);
		});

		// core
		const coreFrac = game.core.hp / game.core.maxHp;
		this.coreGem.rotation.y = now * 0.001;
		this.coreGem.position.y = 2.9 + Math.sin(now * 0.002) * 0.2;
		this.coreRing.rotation.x = Math.PI / 2 + Math.sin(now * 0.0013) * 0.3;
		this.coreRing.rotation.z = now * 0.0015;
		const gm = this.coreGem.material as THREE.MeshStandardMaterial;
		gm.emissive.setRGB(lerp(1, 0.21, coreFrac), lerp(0.1, 0.79, coreFrac), lerp(0.1, 1, coreFrac));

		// pads light up when you can use them
		let nearPad = -1;
		if (me) {
			let best = HERO.padReach;
			PADS.forEach((p, i) => { const dd = Math.hypot(p.x - me!.x, p.y - me!.y); if (dd < best) { best = dd; nearPad = i; } });
		}
		this.padRings.forEach((r, i) => {
			const mat = r.material as THREE.MeshBasicMaterial;
			const has = !!game.towers[i];
			mat.color.set(i === nearPad ? 0xffcf3a : 0x36c9ff);
			mat.opacity = i === nearPad ? 0.95 : has ? 0.15 : 0.45 + Math.sin(now * 0.004 + i) * 0.15;
		});
		const tw = nearPad >= 0 ? game.towers[nearPad] : null;
		this.rangeRing.visible = !!tw;
		if (tw) {
			this.rangeRing.position.set(PADS[nearPad].x, 0.1, -PADS[nearPad].y);
			this.rangeRing.scale.setScalar(TOWER[tw.kind].range[tw.lvl]);
		}

		// aim reticle
		this.aimRing.visible = !!aim && !!me;
		if (aim) this.aimRing.position.set(aim.x, 0.1, -aim.y);

		this.stepParticles(dt);
		this.stepFx(dt);

		// camera follows the local hero
		const focus = me ?? { x: 0, y: 0 };
		const tx = Math.max(-30, Math.min(30, focus.x)), ty = Math.max(-30, Math.min(30, focus.y));
		const k = 1 - Math.exp(-dt * 6);
		this.camTarget.x += (tx - this.camTarget.x) * k;
		this.camTarget.z += (-ty - this.camTarget.z) * k;
		const portrait = this.camera.aspect < 1;
		const dist = portrait ? 1.85 : this.camera.aspect < 1.4 ? 1.1 : 1;
		this.shake = Math.max(0, this.shake - dt * 2.5);
		const sx = (Math.random() - 0.5) * this.shake, sz = (Math.random() - 0.5) * this.shake;
		this.camera.position.set(this.camTarget.x + sx, 44 * dist, this.camTarget.z + 29 * dist + sz);
		this.camera.lookAt(this.camTarget.x + sx * 0.5, 0, this.camTarget.z + sz * 0.5);
		this.sun.position.set(this.camTarget.x + 25, 50, this.camTarget.z + 18);
		this.sun.target.position.copy(this.camTarget);

		this.gl.render(this.scene, this.camera);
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
			const s = p.size * (p.life / p.max);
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
			d.position.set((t.x1 + t.x2) / 2, 1.5, -(t.y1 + t.y2) / 2);
			d.rotation.set(0, Math.atan2(dy, dx), 0);
			d.scale.set(len, 1, 1);
			d.updateMatrix();
			this.tracerMesh.setMatrixAt(ti++, d.matrix);
		}
		this.tracerMesh.count = ti;
		this.tracerMesh.instanceMatrix.needsUpdate = true;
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
		if (!this.raycaster.ray.intersectPlane(this.ground, p)) return null;
		return { x: p.x, y: -p.z };
	}
}
