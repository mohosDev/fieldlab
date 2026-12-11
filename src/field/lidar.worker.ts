import { headRotation, rayCount } from '../core/slam/lidar-pattern';
// Spinning-LiDAR worker: one sweep per message, cast from the TRUE sensor pose,
// returned in the sensor frame so the main thread can place it with the drifting SLAM estimate.
import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { MATERIALS, returnProbability, intensity, noiseFactor, rng, gauss } from '../core/physics';
import type { SlamSpec } from '../devices/catalog';

let bvh: MeshBVH; let triangleMaterials: Uint8Array; let keys: string[]; let colors: Record<string, number>;
let textures: Record<string, { pixels: Uint8ClampedArray; width: number; height: number; u: number; v: number }> = {};
const post = (m: unknown, t?: Transferable[]) => (self as unknown as Worker).postMessage(m, t ?? []);

self.onmessage = (e: MessageEvent) => {
  const m = e.data;
  if (m.type === 'init') {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(m.positions, 3));
    g.setIndex(new THREE.BufferAttribute(m.index, 1));
    if (m.uv) g.setAttribute('uv', new THREE.BufferAttribute(m.uv, 2));
    keys = m.keys;
    triangleMaterials = m.triMat; colors = m.colors;
    bvh = new MeshBVH(g, { indirect: true });
    post({ type: 'ready' });
  } else if (m.type === 'textures') textures = m.textures;
  else if (m.type === 'sweep') sweep(m.seq, m.pose, m.spec, m.doors ?? [], m.people ?? [], m.colorize);
};

const ray = new THREE.Ray(), dir = new THREE.Vector3();
export interface DoorVolume { x: number; z: number; yaw: number; width: number; height: number }
export interface Person { x: number; z: number; r: number; h: number }

const doorRay = new THREE.Ray(), doorBox = new THREE.Box3(), doorPoint = new THREE.Vector3();

/** Nearest hit of a ray with a door leaf or a moving person. */
function dynamicHit(o: THREE.Vector3, d: THREE.Vector3, doors: DoorVolume[], people: Person[], far: number) {
  let best: { t: number; person: boolean; nx: number; ny: number; nz: number } | null = null;
  for (const dr of doors) {
    const c = Math.cos(dr.yaw), s = Math.sin(dr.yaw), x = o.x - dr.x, z = o.z - dr.z;
    doorRay.origin.set(c * x - s * z, o.y, s * x + c * z);
    doorRay.direction.set(c * d.x - s * d.z, d.y, s * d.x + c * d.z);
    doorBox.min.set(0, 0, -.025); doorBox.max.set(dr.width, dr.height, .025);
    if (!doorRay.intersectBox(doorBox, doorPoint)) continue;
    const t = doorPoint.distanceTo(doorRay.origin);
    if (t > far || (best && t > best.t)) continue;
    const edge = Math.min(Math.abs(doorPoint.x), Math.abs(doorPoint.x - dr.width)) < 1e-5;
    const horizontal = Math.min(Math.abs(doorPoint.y), Math.abs(doorPoint.y - dr.height)) < 1e-5;
    best = { t, person: false, nx: horizontal ? 0 : edge ? c : s, ny: Number(horizontal), nz: horizontal ? 0 : edge ? -s : c };
  }
  for (const p of people) {
    const ox = o.x - p.x, oz = o.z - p.z, A = d.x * d.x + d.z * d.z; if (A < 1e-9) continue;
    const B = 2 * (ox * d.x + oz * d.z), C = ox * ox + oz * oz - p.r * p.r, D = B * B - 4 * A * C; if (D < 0) continue;
    const t = (-B - Math.sqrt(D)) / (2 * A); if (t <= 0 || t > far || (best && t > best.t)) continue;
    const y = o.y + d.y * t; if (y < 0 || y > p.h) continue;
    best = { t, person: true, nx: (ox + d.x * t) / p.r, ny: 0, nz: (oz + d.z * t) / p.r };
  }
  return best;
}

function sweep(seq: number, pose: { x: number; y: number; z: number; yaw: number }, s: SlamSpec, doors: DoorVolume[], people: Person[], colorize: boolean) {
  const rand = rng(seq * 7919 + 3);
  const out = new Float32Array(rayCount(s) * 4);
  const dyn = new Uint8Array(rayCount(s));
  const rgb = colorize ? new Uint8Array(rayCount(s) * 3) : undefined;
  const setColor = (index: number, key: string, uv?: THREE.Vector2) => {
    if (!rgb) return;
    const packed = colors[key] ?? 0xaaaaaa;
    const texture = textures[key];
    let texel = -1;
    if (texture && uv) {
      const u = uv.x * texture.u, v = uv.y * texture.v;
      const x = Math.floor((u - Math.floor(u)) * texture.width);
      const y = texture.height - 1 - Math.floor((v - Math.floor(v)) * texture.height);
      texel = (y * texture.width + x) * 4;
    }
    for (let channel = 0; channel < 3; channel++) {
      const base = packed >> (16 - channel * 8) & 255;
      rgb[index * 3 + channel] = texel < 0 ? base : Math.round(base * texture.pixels[texel + channel] / 255);
    }
  };
  // geometric constraint: information of horizontal surface normals (ICP degeneracy test)
  let ixx = 0, ixz = 0, izz = 0;
  const addN = (nx: number, nz: number) => { const l = Math.hypot(nx, nz); if (l < 0.7) return; nx /= l; nz /= l; ixx += nx * nx; ixz += nx * nz; izz += nz * nz; };
  const co = Math.cos(pose.yaw), si = Math.sin(pose.yaw);
  let n = 0, sumR = 0;
  const elStep = (s.vFov[1] - s.vFov[0]) / s.channels;
  const phase = rand(); // rotating head: channels land at new elevations every sweep
  const heads = s.heads ?? [{ yawDeg: 0, pitchDeg: 0, origin: [0, 0, 0] as [number, number, number] }];
  const local = new THREE.Vector3();
  for (const head of heads) {
   const rotation = headRotation(head);
   const [ox, oy, oz] = head.origin;
   for (let c = 0; c < s.channels; c++) {
    const el = (s.vFov[0] + (c + phase) * elStep) * Math.PI / 180;
    for (let a = 0; a < s.azSamples; a++) {
      const az = (((a + rand()) / s.azSamples) - .5) * (s.hFov ?? 360) * Math.PI / 180;
      local.set(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)).applyQuaternion(rotation);
      const lx = local.x, ly = local.y, lz = local.z;
      dir.set(lx * co + lz * si, ly, -lx * si + lz * co);
      ray.origin.set(pose.x + ox * co + oz * si, pose.y + oy, pose.z - ox * si + oz * co); ray.direction.copy(dir);
      let travelled = 0;
      const dh = dynamicHit(ray.origin, dir, doors, people, s.maxRange);
      for (let b = 0; b < 3; b++) {
        const hit = bvh.raycastFirst(ray, THREE.DoubleSide, Math.max(0, s.minRange - travelled), s.maxRange - travelled);
        if (dh && dh.t > s.minRange && (!hit || dh.t < travelled + hit.distance)) {
          const mat = MATERIALS[dh.person ? 'paint' : 'wood'], cosInc = Math.abs(dh.nx * dir.x + dh.ny * dir.y + dh.nz * dir.z);
          if (rand() > returnProbability(mat, cosInc, dh.t, s.maxRange)) break;
          const r = dh.t + gauss(rand) * s.rangeNoiseM * noiseFactor(mat, cosInc);
          out[4 * n] = ox + lx * r; out[4 * n + 1] = oy + ly * r; out[4 * n + 2] = oz + lz * r; out[4 * n + 3] = intensity(mat, cosInc, dh.t);
          setColor(n, dh.person ? 'paint' : 'wood');
          dyn[n] = dh.person ? 1 : 2;
          n++; sumR += dh.t; break;
        }
        if (!hit) break;
        const d = travelled + hit.distance;
        const key = keys[triangleMaterials[hit.faceIndex!]];
        const mat = MATERIALS[key];
        const cosInc = Math.abs(hit.face!.normal.dot(dir));
        if (mat.transparency > 0 && rand() < mat.transparency) { travelled = d + 0.01; ray.origin.copy(hit.point).addScaledVector(dir, 0.01); continue; }
        if (rand() > returnProbability(mat, cosInc, d, s.maxRange)) break;
        const r = d + gauss(rand) * s.rangeNoiseM * noiseFactor(mat, cosInc);
        out[4 * n] = ox + lx * r; out[4 * n + 1] = oy + ly * r; out[4 * n + 2] = oz + lz * r; out[4 * n + 3] = intensity(mat, cosInc, d);
        setColor(n, key, hit.uv);
        addN(hit.face!.normal.x, hit.face!.normal.z);
        n++; sumR += d; break;
      }
    }
  }
  }
  const data = out.slice(0, n * 4), flags = dyn.slice(0, n);
  // eigenvalues of the 2×2 normal information matrix → how well horizontal motion is constrained (0 = corridor-like)
  const tr = ixx + izz, det = ixx * izz - ixz * ixz, disc = Math.sqrt(Math.max(0, tr * tr / 4 - det));
  const cond = tr > 0 ? (tr / 2 - disc) / (tr / 2 + disc) : 0;
  const rgbData = rgb?.slice(0, n * 3);
  post({ type: 'sweep', seq, data, dyn: flags, rgb: rgbData, count: n, meanRange: n ? sumR / n : 0, rays: rayCount(s), cond, walls: tr }, [data.buffer, flags.buffer, ...(rgbData ? [rgbData.buffer] : [])]);
}
