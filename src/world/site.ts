// Procedural training site: a two-storey villa in a garden.
// Every mesh carries userData.mat = a key of MATERIALS, which drives the laser physics.
import * as THREE from 'three';
import { MATERIALS } from '../core/physics';

const tex = (name: string, repeat: number) => {
  const t = new THREE.TextureLoader().load(`textures/${name}_diff.jpg`);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
};

const look: Record<string, THREE.MeshStandardMaterialParameters> = {
  plaster: { color: 0xe9e2d0, roughness: 0.9 },
  brick: { color: 0xa0583c, roughness: 0.95 },
  concrete: { color: 0xbdbab2, roughness: 0.9 },
  asphalt: { color: 0x3a3a3a, roughness: 1 },
  grass: { color: 0x7fa65a, roughness: 1 },
  foliage: { color: 0x3f7a35, roughness: 1, flatShading: true },
  bark: { color: 0x5a4130, roughness: 1 },
  glass: { color: 0x9fc4d6, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.35 },
  metal: { color: 0xb8bcc2, roughness: 0.3, metalness: 0.9 },
  paint: { color: 0x2b4c7e, roughness: 0.35, metalness: 0.3 },
  tile: { color: 0xd8d4cc, roughness: 0.6 },
  wood: { color: 0x8a6440, roughness: 0.8 },
  rooftile: { color: 0x9b3f2c, roughness: 0.85 },
  dark: { color: 0x111111, roughness: 0.6 },
  target: { color: 0xffffff, roughness: 0.9 },
};

/** A door the operator can open (E). Closed doors block walking and the laser; open ones do neither. */
/** axis 'z': the door sits in a wall of constant z (spans x a0…a1); axis 'x': wall of constant x (spans z). */
export interface Door { name: string; axis: 'x' | 'z'; c: number; a0: number; a1: number; h: number; open: boolean; pivot: THREE.Object3D }

export function buildSite(world = 'villa') {
  const site = new THREE.Group();
  const doors: Door[] = []; site.userData.doors = doors;
  const mats: Record<string, THREE.Material> = {};
  for (const k of Object.keys(MATERIALS)) mats[k] = new THREE.MeshStandardMaterial(look[k]);
  (mats.grass as THREE.MeshStandardMaterial).map = tex('leafy_grass', 40);
  (mats.concrete as THREE.MeshStandardMaterial).map = tex('concrete_floor_worn_001', 2);
  (mats.asphalt as THREE.MeshStandardMaterial).map = tex('aerial_asphalt_01', 6);
  (mats.tile as THREE.MeshStandardMaterial).map = tex('floor_tiles_04', 3);
  (mats.wood as THREE.MeshStandardMaterial).map = tex('wood_floor', 2);

  const add = (geo: THREE.BufferGeometry, mat: string, x = 0, y = 0, z = 0, ry = 0) => {
    const m = new THREE.Mesh(geo, mats[mat]);
    m.position.set(x, y, z); m.rotation.y = ry;
    m.userData.mat = mat; m.castShadow = m.receiveShadow = true;
    site.add(m); return m;
  };
  const box = (w: number, h: number, d: number, mat: string, x: number, y: number, z: number, ry = 0) =>
    add(new THREE.BoxGeometry(w, h, d), mat, x, y + h / 2, z, ry);

  const door = (name: string, x: number, z: number, axis: 'x' | 'z' = 'z', w = 1.1, h = 2.2) => {
    const pivot = new THREE.Group();
    if (axis === 'z') pivot.position.set(x - w / 2, 0, z); else { pivot.position.set(x, 0, z + w / 2); pivot.rotation.y = Math.PI / 2; }
    pivot.userData.closedRy = pivot.rotation.y;
    const leaf = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.05).translate(w / 2, h / 2, 0), mats.wood);
    leaf.castShadow = true; leaf.userData.dynamic = true; pivot.add(leaf); site.add(pivot);
    const c = axis === 'z' ? z : x, m = axis === 'z' ? x : z;
    doors.push({ name, axis, c, a0: m - w / 2, a1: m + w / 2, h, open: false, pivot });
  };
  // ceiling lamps for roofed worlds (the sun can't reach in); no shadows to keep it cheap
  const lamp = (x: number, y: number, z: number, power = 18, range = 14) => { const l = new THREE.PointLight(0xfff4e0, power, range, 1.6); l.position.set(x, y, z); site.add(l); };
  const builders: Record<string, (a: Add, b: Box, d: typeof door, l: typeof lamp) => void> = { office: buildOffice, tunnel: buildTunnel, street: buildStreet, site: buildConstruction, tank: buildTank };
  if (builders[world]) { builders[world](add, box, door, lamp); site.updateMatrixWorld(true); return site; }

  // ground, driveway, street
  const ground = add(new THREE.PlaneGeometry(120, 120).rotateX(-Math.PI / 2), 'grass');
  ground.userData.ground = true;
  box(4, 0.04, 14, 'concrete', -9, 0, 13).userData.ground = true;
  box(1.4, 0.04, 8, 'concrete', 0, 0, 10).userData.ground = true;
  box(120, 0.03, 8, 'asphalt', 0, 0, 24).userData.ground = true;

  // villa shell: 12 × 9 m, two floors of 3 m, walls 0.25 m, openings for door + windows
  const W = 12, D = 9, H = 3, T = 0.25;
  const wallWithOpenings = (len: number, holes: { at: number; w: number; y0: number; h: number; glass: boolean }[], place: (m: THREE.Mesh) => void, floorY: number) => {
    // build wall as vertical strips + lintels/sills around each opening (along local X)
    let cursor = -len / 2;
    const sorted = [...holes].sort((a, b) => a.at - b.at);
    const seg = (x0: number, x1: number, y0: number, y1: number) => {
      if (x1 - x0 < 1e-3 || y1 - y0 < 1e-3) return;
      const m = add(new THREE.BoxGeometry(x1 - x0, y1 - y0, T), 'plaster');
      m.position.set((x0 + x1) / 2, floorY + (y0 + y1) / 2, 0); place(m);
    };
    for (const h of sorted) {
      const a = h.at - h.w / 2, b = h.at + h.w / 2;
      seg(cursor, a, 0, H); seg(a, b, 0, h.y0); seg(a, b, h.y0 + h.h, H);
      if (h.glass) {
        const g = add(new THREE.BoxGeometry(h.w, h.h, 0.02), 'glass');
        g.position.set(h.at, floorY + h.y0 + h.h / 2, 0); place(g);
        const f = add(new THREE.BoxGeometry(h.w + 0.1, 0.08, T + 0.04), 'paint');
        f.position.set(h.at, floorY + h.y0 - 0.04, 0); place(f);
      }
      cursor = b;
    }
    seg(cursor, len / 2, 0, H);
  };
  const win = (at: number) => ({ at, w: 1.4, y0: 0.9, h: 1.4, glass: true });
  for (const floor of [0, 1]) {
    const fy = floor * H;
    const front = floor === 0 ? [win(-3.5), { at: 0, w: 1.1, y0: 0, h: 2.2, glass: false }, win(3.5)] : [win(-3.5), win(0), win(3.5)];
    // front (+z), back (-z), sides (±x)
    wallWithOpenings(W, front, (m) => { m.position.z += D / 2; }, fy);
    wallWithOpenings(W, [win(-3), win(3)], (m) => { m.position.z -= D / 2; m.rotation.y = Math.PI; m.position.x *= -1; }, fy);
    for (const s of [1, -1]) wallWithOpenings(D - T, [win(0)], (m) => {
      const lx = m.position.x; m.rotation.y = s * Math.PI / 2; m.position.x = s * W / 2; m.position.z = -s * lx;
    }, fy);
    // floor slab (upper one has the stairwell hole: x −5.06…−1.56, z −4.5…−3.3)
    if (!floor) box(W, 0.2, D, 'tile', 0, fy - 0.05, 0).userData.ground = true;
    else {
      box(W, 0.2, 7.8, 'wood', 0, fy - 0.05, 0.6).userData.ground = true;
      box(0.94, 0.2, 1.2, 'wood', -5.53, fy - 0.05, -3.9).userData.ground = true;
      box(7.56, 0.2, 1.2, 'wood', 2.22, fy - 0.05, -3.9).userData.ground = true;
    }
  }
  box(W, 0.2, D, 'concrete', 0, 2 * H - 0.1, 0);
  // gable roof
  const roof = new THREE.Shape([new THREE.Vector2(-W / 2 - 0.5, 0), new THREE.Vector2(W / 2 + 0.5, 0), new THREE.Vector2(0, 2.6)]);
  const roofGeo = new THREE.ExtrudeGeometry(roof, { depth: D + 1, bevelEnabled: false }).translate(0, 2 * H, -(D + 1) / 2);
  add(roofGeo, 'rooftile');
  // interior wall + stairs to make indoor scanning interesting
  box(T, H, 4, 'plaster', 1.5, 0, -2.25);
  for (let i = 0; i < 12; i++) box(0.28, 0.25 * (i + 1), 1.0, 'wood', -1.84 - i * 0.28, 0, -3.85).userData.ground = true;
  door('الباب الأمامي', 0, D / 2);
  // porch, steps, balcony with metal rail
  box(3, 0.15, 1.6, 'concrete', 0, 0, D / 2 + 0.8);
  box(5, 0.15, 1.5, 'concrete', -3.5, H, D / 2 + 0.75);
  for (let i = 0; i <= 10; i++) box(0.04, 1, 0.04, 'metal', -6 + i * 0.5, H + 0.15, D / 2 + 1.45);
  box(5, 0.05, 0.05, 'metal', -3.5, H + 1.15, D / 2 + 1.45);

  // garden: boundary wall, trees, car, bench, checker targets on the facade
  for (const [x, z, w, d] of [[0, 20, 40, 0.3], [0, -16, 40, 0.3], [-20, 2, 0.3, 36], [20, 2, 0.3, 36]] as const) {
    if (z === 20) { box(16, 1.2, d, 'brick', -12, 0, z); box(16, 1.2, d, 'brick', 12, 0, z); }
    else box(w, 1.2, d, 'brick', x, 0, z);
  }
  const rand = (() => { let s = 3; return () => ((s = (s * 16807) % 2147483647) / 2147483647); })();
  for (const [x, z] of [[-14, -10], [14, -9], [12, 12], [-15, 6], [8, -13], [16, 2], [-6, -12]]) {
    const h = 2.5 + rand() * 1.5;
    add(new THREE.CylinderGeometry(0.15, 0.22, h, 8).translate(0, h / 2, 0), 'bark', x, 0, z);
    add(new THREE.IcosahedronGeometry(1.6 + rand(), 1).translate(0, h + 1, 0), 'foliage', x, 0, z);
  }
  box(1.8, 1.0, 4.4, 'paint', -9, 0.3, 14);
  box(1.6, 0.6, 2.2, 'glass', -9, 1.3, 13.8);
  for (const [x, z] of [[-8.2, 12.6], [-9.8, 12.6], [-8.2, 15.4], [-9.8, 15.4]]) add(new THREE.CylinderGeometry(0.33, 0.33, 0.22, 16).rotateZ(Math.PI / 2), 'dark', x, 0.33, z);
  box(1.6, 0.45, 0.5, 'wood', 4, 0, 6.5);

  const checker = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d')!; g.fillStyle = '#fff'; g.fillRect(0, 0, 64, 64); g.fillStyle = '#000';
    g.fillRect(0, 0, 32, 32); g.fillRect(32, 32, 32, 32);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  })();
  const tgtMat = new THREE.MeshStandardMaterial({ map: checker, roughness: 0.9 });
  for (const [x, y, z, ry] of [[-5.5, 2.2, D / 2 + 0.14, 0], [5.5, 1.4, D / 2 + 0.14, 0], [W / 2 + 0.14, 2, 2, Math.PI / 2], [-W / 2 - 0.14, 1.6, -2, -Math.PI / 2]]) {
    const t = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.3), tgtMat);
    t.position.set(x, y, z); t.rotation.y = ry; t.userData.mat = 'target'; t.userData.target = true;
    site.add(t);
  }
  site.updateMatrixWorld(true);
  return site;
}

/** Bake the site into one world-space indexed geometry with a per-triangle material id (for the scan worker). */
export const scanColors = Object.fromEntries(Object.entries(look).map(([key, material]) => [key, material.color]));

export function scanTextureSamples(site: THREE.Object3D) {
  const samples: Record<string, { pixels: Uint8ClampedArray; width: number; height: number; u: number; v: number }> = {};
  const canvas = document.createElement('canvas'), paint = canvas.getContext('2d', { willReadFrequently: true });
  if (!paint) return samples;
  site.traverse(object => {
    const mesh = object as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
    const key = mesh.userData.mat;
    if (!mesh.isMesh || !key || samples[key]) return;
    const map = mesh.material.map;
    const image = map?.image as CanvasImageSource & { width: number; height: number } | undefined;
    if (!image?.width || !image.height) return;
    canvas.width = Math.min(image.width, 256); canvas.height = Math.min(image.height, 256);
    paint.drawImage(image, 0, 0, canvas.width, canvas.height);
    samples[key] = { pixels: paint.getImageData(0, 0, canvas.width, canvas.height).data,
      width: canvas.width, height: canvas.height, u: map!.repeat.x, v: map!.repeat.y };
  });
  return samples;
}

export function bakeForScan(site: THREE.Object3D) {
  const keys = Object.keys(MATERIALS);
  const pos: number[] = [], uv: number[] = [], idx: number[] = [], triMat: number[] = [];
  const v = new THREE.Vector3();
  site.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || !m.userData.mat || m.userData.dynamic) return;
    const g = m.geometry; const p = g.attributes.position;
    const base = pos.length / 3;
    const coordinates = g.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld); pos.push(v.x, v.y, v.z);
      uv.push(coordinates?.getX(i) ?? 0, coordinates?.getY(i) ?? 0);
    }
    const id = keys.indexOf(m.userData.mat);
    const ix = g.index ? Array.from(g.index.array) : [...Array(p.count).keys()];
    for (let i = 0; i < ix.length; i += 3) { idx.push(base + ix[i], base + ix[i + 1], base + ix[i + 2]); triMat.push(id); }
  });
  return { positions: new Float32Array(pos), uv: new Float32Array(uv), index: new Uint32Array(idx), triMat: new Uint8Array(triMat), keys };
}

type Add = (geo: THREE.BufferGeometry, mat: string, x?: number, y?: number, z?: number, ry?: number) => THREE.Mesh;
type Lamp = (x: number, y: number, z: number, power?: number, range?: number) => void;
type Box = (w: number, h: number, d: number, mat: string, x: number, y: number, z: number, ry?: number) => THREE.Mesh;

/**
 * Office building: lobby (west) → 50 m plain corridor → two rooms (east). One floor, flat roof.
 * The corridor is deliberately featureless between x −22 and 18: the classic SLAM degeneracy case.
 */
function buildOffice(add: Add, box: Box, door: (name: string, x: number, z: number, axis?: 'x' | 'z') => void, lamp: Lamp) {
  const H = 3, T = 0.2;
  add(new THREE.PlaneGeometry(160, 80).rotateX(-Math.PI / 2), 'asphalt').userData.ground = true;
  box(66, 0.1, 14, 'tile', -2, 0, 0).userData.ground = true;           // building floor
  box(66, 0.2, 14, 'concrete', -2, H, 0);                              // flat roof slab
  const wall = mkWall(box, H, T, 'plaster');
  for (const x of [-30, -16, -2, 12]) lamp(x, 2.6, 0); for (const z of [-3.5, 3.5]) lamp(26.5, 2.6, z);
  // outer shell x −35…31, z −7…7, entrance at the west face
  wall(-35, -7, 31, -7); wall(-35, 7, 31, 7); wall(31, -7, 31, 7); wall(-35, -7, -35, 7, [[6.45, 7.55]]);
  door('مدخل اللوبي', -35, 0, 'x');
  // lobby/corridor partition at x −25 (corridor mouth 2.4 m), corridor walls z = ±1.3 from x −25 to 22
  wall(-25, -7, -25, -1.3); wall(-25, 1.3, -25, 7);
  const officeDoors: [number, number][] = [[-10, -9], [4, 5], [14, 15]];
  wall(-25, -1.3, 22, -1.3, officeDoors.map(([a, b]) => [a + 25, b + 25]));
  wall(-25, 1.3, 22, 1.3);
  // closed office doors on the corridor (flush, plain: still featureless) — static boxes
  for (const [a, b] of officeDoors) box(b - a, 2.2, 0.05, 'wood', (a + b) / 2, 0, -1.4);
  // east rooms split by a wall at z = 0, each opening onto the corridor end
  wall(22, -7, 22, -1.3); wall(22, 1.3, 22, 7);
  wall(22, 0, 31, 0, [[1, 2.2]]);
  // lobby furniture + features near the ends only
  box(2.4, 1.1, 0.8, 'wood', -31, 0, -4);        // reception desk
  box(0.5, 0.5, 0.5, 'paint', -27, 0, 5.5);      // planter
  add(new THREE.CylinderGeometry(0.3, 0.3, 1.2, 12).translate(0, 0.6, 0), 'foliage', -27, 0.5, 5.5);
  for (const z of [-5, 5]) box(0.6, 0.9, 1.8, 'metal', -34.4, 0, z); // cabinets
  box(0.25, 0.6, 0.18, 'paint', -24.6, 1.0, -0.9);  // fire extinguisher box at corridor mouth
  box(0.25, 0.6, 0.18, 'paint', 21.6, 1.0, 0.9);
  // rooms: tables, cabinets, a column
  for (const [x, z] of [[26, -3.5], [26, 3.5]]) { box(1.6, 0.75, 0.8, 'wood', x, 0, z); box(0.5, 0.9, 0.5, 'dark', x + 1.6, 0, z); }
  box(0.5, H, 0.5, 'concrete', 29, 0, -5);
  box(1.8, 2, 0.5, 'metal', 30.5, 0, 4);
  // outside: a few cars and lamp posts so the start isn't empty
  for (const [x, z] of [[-41, -6], [-41, 6]]) box(1.8, 1.3, 4.2, 'paint', x, 0, z);
  for (const z of [-3, 3]) add(new THREE.CylinderGeometry(0.06, 0.06, 4, 8).translate(0, 2, 0), 'metal', -38, 0, z);
}

/** Straight wall from (x0,z0) to (x1,z1) with door gaps given as [from,to] along its length. */
const mkWall = (box: Box, H: number, T: number, mat: string) => (x0: number, z0: number, x1: number, z1: number, gaps: [number, number][] = []) => {
  const len = Math.hypot(x1 - x0, z1 - z0), ux = (x1 - x0) / len, uz = (z1 - z0) / len, ry = Math.atan2(-uz, ux);
  let c = 0;
  const seg = (a: number, b: number, y0 = 0, y1 = H) => { if (b - a < 0.01) return; const m = (a + b) / 2; box(b - a, y1 - y0, T, mat, x0 + ux * m, y0, z0 + uz * m, ry); };
  for (const [a, b] of [...gaps].sort((p, q) => p[0] - q[0])) { seg(c, a); seg(a, b, 2.2, H); c = b; }
  seg(c, len);
};
const pipeX = (add: Add, r: number, x0: number, x1: number, y: number, z: number, mat = 'metal') =>
  add(new THREE.CylinderGeometry(r, r, x1 - x0, 12).rotateZ(Math.PI / 2), mat, (x0 + x1) / 2, y, z);

/** Utility tunnel x −40…40, 4 m wide, 3.2 m high; pipes and trays along the walls, inspection chamber at the middle. Repetitive on purpose. */
function buildTunnel(add: Add, box: Box, _d: unknown, lamp: Lamp) {
  const H = 3.2, wall = mkWall(box, H, 0.3, 'concrete');
  add(new THREE.PlaneGeometry(140, 60).rotateX(-Math.PI / 2), 'grass').userData.ground = true;
  box(80, 0.05, 4, 'concrete', 0, 0, 0).userData.ground = true;
  box(6, 0.05, 5, 'concrete', 0, 0, 4.5).userData.ground = true;
  box(80, 0.3, 4.6, 'concrete', 0, H, 0);                       // roof
  wall(-40, -2.15, 40, -2.15); wall(-40, 2.15, 40, 2.15, [[37, 43]]); // chamber opening x −3…3
  wall(-3, 2.15, -3, 7.15); wall(3, 2.15, 3, 7.15); wall(-3, 7.15, 3, 7.15);
  box(6.6, 0.3, 5.3, 'concrete', 0, H, 4.65);
  for (const [y, r] of [[2.5, 0.2], [2.0, 0.15], [1.5, 0.2]]) pipeX(add, r, -40, 40, y, -1.7, 'paint'); // water/drain pipes
  for (const y of [2.6, 2.2, 1.8]) box(80, 0.05, 0.4, 'metal', 0, y, 1.85);                         // cable trays
  for (let x = -36; x <= 36; x += 8) { box(0.6, 0.08, 0.2, 'glass', x, H - 0.1, 0); if (x % 16 === 4 || x % 16 === -12) lamp(x, H - 0.4, 0); } // ceiling lights
  lamp(0, H - 0.4, 5);
  box(0.8, 1.6, 0.5, 'metal', 0, 0, 6.6);                                                           // pump panel in the chamber
  add(new THREE.CylinderGeometry(0.4, 0.4, 1.2, 16).translate(0, 0.6, 0), 'paint', 1.8, 0, 5.5);    // pump
  for (const x of [-44, 44]) for (const z of [-4, 4]) box(0.3, 1, 0.3, 'concrete', x, 0, z);         // entrance bollards
}

/** A 120 m street: two lanes, raised sidewalks, lamp posts, manholes, parked cars, façades on both sides. */
function buildStreet(add: Add, box: Box) {
  add(new THREE.PlaneGeometry(200, 80).rotateX(-Math.PI / 2), 'grass').userData.ground = true;
  box(124, 0.02, 7, 'asphalt', 0, 0, 0).userData.ground = true;
  for (const z of [-4.75, 4.75]) box(124, 0.15, 2.5, 'concrete', 0, 0, z).userData.ground = true;
  for (const z of [-3.55, 3.55]) box(124, 0.18, 0.15, 'concrete', 0, 0, z);                       // kerbs
  for (let x = -55; x <= 55; x += 5) box(2.5, 0.03, 0.12, 'target', x, 0.02, 0);                   // centre line
  for (let x = -54; x <= 54; x += 18) for (const z of [-5.6, 5.6]) {
    add(new THREE.CylinderGeometry(0.08, 0.1, 6, 8).translate(0, 3, 0), 'metal', x, 0.15, z);
    box(0.25, 0.15, 1.2, 'metal', x, 6, z - Math.sign(z) * 0.6);
  }
  for (const x of [-40, -12, 20, 46]) add(new THREE.CylinderGeometry(0.35, 0.35, 0.04, 20).translate(0, 0.03, 0), 'dark', x, 0, 1.6); // manholes
  for (const [x, z] of [[-30, -2.4], [-22, -2.4], [8, 2.4], [34, 2.4], [40, -2.4]]) { box(4.2, 0.8, 1.8, 'paint', x, 0.25, z); box(2.2, 0.6, 1.6, 'glass', x - 0.2, 1.05, z); }
  let x = -60;
  for (const [w, h] of [[14, 9], [10, 12], [16, 6], [12, 15], [18, 9], [11, 12], [15, 6], [14, 9]]) {
    for (const [z, k] of [[-10, 0], [10, 1]] as const) {
      const hh = k ? h * 0.8 + 3 : h;
      box(w - 0.6, hh, 8, k ? 'brick' : 'plaster', x + w / 2, 0, z);
      for (let wx = x + 2; wx < x + w - 1.5; wx += 3) for (let wy = 1.2; wy < hh - 1.5; wy += 3) box(1.4, 1.5, 0.08, 'glass', wx + 0.7, wy, z - Math.sign(z) * 4.02);
    }
    x += w;
  }
}

/** Stockpiles on the construction site (also the volume-extraction answer key). */
export const PILES = [{ x: -22, z: -12, r: 4, h: 3 }, { x: -16, z: 16, r: 3, h: 2.2 }, { x: 24, z: 12, r: 3.5, h: 2.6 }];
const PILE_SIDES = 18;
/** True volume of a pile as modelled: a cone over an 18-gon base. */
export const pileVolume = (p: { r: number; h: number }) => ((PILE_SIDES / 2) * p.r * p.r * Math.sin((2 * Math.PI) / PILE_SIDES) * p.h) / 3;

/** Construction site: two-storey RC frame, foundation pit, stockpiles, scaffolding, site fence. */
function buildConstruction(add: Add, box: Box) {
  // ground as four slabs around a 10×6 m pit (x 14…24, z −14…−8), pit floor at −2 m
  const G = (w: number, d: number, x: number, z: number) => (box(w, 0.1, d, 'concrete', x, -0.1, z).userData.ground = true);
  G(100, 39, 0, 20.5); G(100, 39, 0, -33.5); G(64, 6, -18, -11); G(26, 6, 37, -11);
  box(10, 0.1, 6, 'concrete', 19, -2.1, -11).userData.ground = true;
  for (const [w, d, x, z] of [[10, 0.2, 19, -14], [10, 0.2, 19, -8], [0.2, 6, 14, -11], [0.2, 6, 24, -11]]) box(w, 2, d, 'bark', x, -2, z); // pit walls
  // RC frame: columns on a 4.5 × 4 m grid, two slabs, no walls yet
  for (let cx = -9; cx <= 9; cx += 4.5) for (let cz = -6; cz <= 6; cz += 4) box(0.4, 6.4, 0.4, 'concrete', cx, 0, cz);
  box(19, 0.05, 13, 'concrete', 0, 0, 0).userData.ground = true;
  for (const y of [3.2, 6.4]) box(19, 0.25, 13, 'concrete', 0, y - 0.25, 0);
  for (let cx = -9; cx <= 9; cx += 4.5) for (let cz = -6; cz <= 6; cz += 4) box(0.04, 1.2, 0.04, 'metal', cx, 6.4, cz); // starter bars
  // scaffolding on the south face
  for (let sx = -9; sx <= 9; sx += 2) { add(new THREE.CylinderGeometry(0.03, 0.03, 7, 6).translate(0, 3.5, 0), 'metal', sx, 0, 7.4); add(new THREE.CylinderGeometry(0.03, 0.03, 7, 6).translate(0, 3.5, 0), 'metal', sx, 0, 8.4); }
  for (const y of [2, 4, 6]) box(19, 0.05, 1, 'wood', 0, y, 7.9);
  // stockpiles and materials
  for (const { x, z, r, h } of PILES) add(new THREE.ConeGeometry(r, h, PILE_SIDES).translate(0, h / 2, 0), 'bark', x, 0, z);
  for (let i = 0; i < 4; i++) box(6, 0.3, 1.2, 'metal', 20, i * 0.3, 18 + i * 0.1);              // steel stack
  box(2.4, 2.6, 6, 'paint', -26, 0, 20);                                                          // site cabin
  // site fence
  const fence = mkWall(box, 2, 0.05, 'metal');
  fence(-34, -28, 34, -28); fence(-34, 28, -3, 28); fence(3, 28, 34, 28); fence(-34, -28, -34, 28); fence(34, -28, 34, 28);
}

/** Steel storage tank: Ø14 m, 10 m high, one manway facing +z, ladder and support columns inside. */
function buildTank(add: Add, box: Box, _d: unknown, lamp: Lamp) {
  add(new THREE.PlaneGeometry(80, 80).rotateX(-Math.PI / 2), 'concrete').userData.ground = true;
  box(14, 0.05, 14, 'metal', 0, 0, 0).userData.ground = true;
  const R = 7, N = 40, H = 10, seg = (2 * Math.PI * R) / N + 0.05;
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2, x = Math.sin(a) * R, z = Math.cos(a) * R;
    if (i === 0) { box(seg, H - 2.2, 0.12, 'metal', x, 2.2, z, a); continue; } // manway gap at +z
    box(seg, H, 0.12, 'metal', x, 0, z, a);
  }
  add(new THREE.CylinderGeometry(R + 0.2, R + 0.2, 0.15, N), 'metal', 0, H, 0);
  for (const [x, z] of [[0, 0], [3.5, -2], [-3.5, -2]]) add(new THREE.CylinderGeometry(0.15, 0.15, H, 10).translate(0, H / 2, 0), 'metal', x, 0, z);
  for (const x of [-0.25, 0.25]) box(0.05, H - 0.5, 0.05, 'metal', x - 3, 0, -6.2);               // ladder rails
  for (let y = 0.3; y < H - 0.5; y += 0.3) box(0.5, 0.03, 0.03, 'metal', -3, y, -6.2);
  for (const [x, z] of [[2, 4], [-4, 3], [5, -3]]) box(0.6, 0.02, 0.4, 'bark', x, 0.03, z);       // corrosion patches
  for (const s of [-1, 1]) box(0.12, 2.2, 0.6, 'metal', s * 0.95, 0, R + 0.3);                    // manway frame
  lamp(0, 3, 3, 30, 20); lamp(0, 8, -2, 30, 20);                                                  // inspection floodlights
}
