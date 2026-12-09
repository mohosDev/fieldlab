// Procedural training site: a two-storey villa in a garden.
// Every mesh carries userData.mat = a key of MATERIALS, which drives the laser physics.
import * as THREE from 'three';
import { MATERIALS } from '../scan/physics';

const tex = (name: string, repeat: number) => {
  const t = new THREE.TextureLoader().load(`/textures/${name}_diff.jpg`);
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

export function buildSite() {
  const site = new THREE.Group();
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
    // floor slab
    box(W, 0.2, D, floor ? 'wood' : 'tile', 0, fy - 0.05, 0).userData.ground = !floor;
  }
  box(W, 0.2, D, 'concrete', 0, 2 * H - 0.1, 0);
  // gable roof
  const roof = new THREE.Shape([new THREE.Vector2(-W / 2 - 0.5, 0), new THREE.Vector2(W / 2 + 0.5, 0), new THREE.Vector2(0, 2.6)]);
  const roofGeo = new THREE.ExtrudeGeometry(roof, { depth: D + 1, bevelEnabled: false }).translate(0, 2 * H, -(D + 1) / 2);
  add(roofGeo, 'rooftile');
  // interior wall + stairs to make indoor scanning interesting
  box(T, H, 4, 'plaster', 1.5, 0, -2.25);
  for (let i = 0; i < 12; i++) box(1.0, 0.25 * (i + 1), 0.28, 'wood', -4.8, 0, -3.6 + i * 0.28);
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
export function bakeForScan(site: THREE.Object3D) {
  const keys = Object.keys(MATERIALS);
  const pos: number[] = [], idx: number[] = [], triMat: number[] = [];
  const v = new THREE.Vector3();
  site.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || !m.userData.mat) return;
    const g = m.geometry; const p = g.attributes.position;
    const base = pos.length / 3;
    for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld); pos.push(v.x, v.y, v.z); }
    const id = keys.indexOf(m.userData.mat);
    const ix = g.index ? Array.from(g.index.array) : [...Array(p.count).keys()];
    for (let i = 0; i < ix.length; i += 3) { idx.push(base + ix[i], base + ix[i + 1], base + ix[i + 2]); triMat.push(id); }
  });
  return { positions: new Float32Array(pos), index: new Uint32Array(idx), triMat: new Uint8Array(triMat), keys };
}
