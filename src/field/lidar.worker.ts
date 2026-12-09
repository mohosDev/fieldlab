// Spinning-LiDAR worker: one sweep per message, cast from the TRUE sensor pose,
// returned in the sensor frame so the main thread can place it with the drifting SLAM estimate.
import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { MATERIALS, returnProbability, intensity, noiseFactor, rng, gauss } from '../core/physics';
import type { SlamSpec } from '../devices/catalog';

let bvh: MeshBVH; let vertMat: Uint8Array; let keys: string[];
const post = (m: unknown, t?: Transferable[]) => (self as unknown as Worker).postMessage(m, t ?? []);

self.onmessage = (e: MessageEvent) => {
  const m = e.data;
  if (m.type === 'init') {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(m.positions, 3));
    g.setIndex(new THREE.BufferAttribute(m.index, 1));
    keys = m.keys;
    vertMat = new Uint8Array(m.positions.length / 3);
    const ix = m.index as Uint32Array, tm = m.triMat as Uint8Array;
    for (let t = 0; t < tm.length; t++) vertMat[ix[3 * t]] = vertMat[ix[3 * t + 1]] = vertMat[ix[3 * t + 2]] = tm[t];
    bvh = new MeshBVH(g);
    post({ type: 'ready' });
  } else if (m.type === 'sweep') sweep(m.seq, m.pose, m.spec, m.doors ?? [], m.people ?? []);
};

const ray = new THREE.Ray(), dir = new THREE.Vector3();
export interface DoorRect { axis: 'x' | 'z'; c: number; a0: number; a1: number; h: number }
export interface Person { x: number; z: number; r: number; h: number }

/** Nearest hit of a ray with closed doors (vertical rects) or people (vertical cylinders), or null. */
function dynamicHit(o: THREE.Vector3, d: THREE.Vector3, doors: DoorRect[], people: Person[], far: number) {
  let best: { t: number; person: boolean; nx: number; nz: number } | null = null;
  for (const dr of doors) {
    const oc = dr.axis === 'z' ? o.z : o.x, dc = dr.axis === 'z' ? d.z : d.x;
    if (Math.abs(dc) < 1e-6) continue;
    const t = (dr.c - oc) / dc; if (t <= 0 || t > far || (best && t > best.t)) continue;
    const a = dr.axis === 'z' ? o.x + d.x * t : o.z + d.z * t, y = o.y + d.y * t;
    if (a > dr.a0 && a < dr.a1 && y > 0 && y < dr.h) best = { t, person: false, nx: dr.axis === 'x' ? 1 : 0, nz: dr.axis === 'z' ? 1 : 0 };
  }
  for (const p of people) {
    const ox = o.x - p.x, oz = o.z - p.z, A = d.x * d.x + d.z * d.z; if (A < 1e-9) continue;
    const B = 2 * (ox * d.x + oz * d.z), C = ox * ox + oz * oz - p.r * p.r, D = B * B - 4 * A * C; if (D < 0) continue;
    const t = (-B - Math.sqrt(D)) / (2 * A); if (t <= 0 || t > far || (best && t > best.t)) continue;
    const y = o.y + d.y * t; if (y < 0 || y > p.h) continue;
    best = { t, person: true, nx: (ox + d.x * t) / p.r, nz: (oz + d.z * t) / p.r };
  }
  return best;
}

function sweep(seq: number, pose: { x: number; y: number; z: number; yaw: number }, s: SlamSpec, doors: DoorRect[], people: Person[]) {
  const rand = rng(seq * 7919 + 3);
  const out = new Float32Array(s.channels * s.azSamples * 4);
  const dyn = new Uint8Array(s.channels * s.azSamples);
  // geometric constraint: information of horizontal surface normals (ICP degeneracy test)
  let ixx = 0, ixz = 0, izz = 0;
  const addN = (nx: number, nz: number) => { const l = Math.hypot(nx, nz); if (l < 0.7) return; nx /= l; nz /= l; ixx += nx * nx; ixz += nx * nz; izz += nz * nz; };
  const co = Math.cos(pose.yaw), si = Math.sin(pose.yaw);
  let n = 0, sumR = 0;
  const elStep = (s.vFov[1] - s.vFov[0]) / s.channels;
  const phase = rand(); // rotating head: channels land at new elevations every sweep
  for (let c = 0; c < s.channels; c++) {
    const el = (s.vFov[0] + (c + phase) * elStep) * Math.PI / 180;
    for (let a = 0; a < s.azSamples; a++) {
      const az = ((a + rand()) / s.azSamples) * Math.PI * 2;
      const lx = Math.cos(el) * Math.sin(az), ly = Math.sin(el), lz = Math.cos(el) * Math.cos(az);
      dir.set(lx * co + lz * si, ly, -lx * si + lz * co);
      ray.origin.set(pose.x, pose.y, pose.z); ray.direction.copy(dir);
      let travelled = 0;
      const dh = dynamicHit(ray.origin, dir, doors, people, s.maxRange);
      for (let b = 0; b < 3; b++) {
        const hit = bvh.raycastFirst(ray, THREE.DoubleSide, Math.max(0, s.minRange - travelled), s.maxRange - travelled);
        if (dh && dh.t > s.minRange && (!hit || dh.t < travelled + hit.distance)) {
          const mat = MATERIALS[dh.person ? 'paint' : 'wood'], cosInc = Math.abs(dh.nx * dir.x + dh.nz * dir.z);
          if (rand() > returnProbability(mat, cosInc, dh.t, s.maxRange)) break;
          const r = dh.t + gauss(rand) * s.rangeNoiseM * noiseFactor(mat, cosInc);
          out[4 * n] = lx * r; out[4 * n + 1] = ly * r; out[4 * n + 2] = lz * r; out[4 * n + 3] = intensity(mat, cosInc, dh.t);
          dyn[n] = dh.person ? 1 : 0; if (!dh.person) addN(dh.nx, dh.nz);
          n++; sumR += dh.t; break;
        }
        if (!hit) break;
        const d = travelled + hit.distance, mat = MATERIALS[keys[vertMat[hit.face!.a]]];
        const cosInc = Math.abs(hit.face!.normal.dot(dir));
        if (mat.transparency > 0 && rand() < mat.transparency) { travelled = d + 0.01; ray.origin.copy(hit.point).addScaledVector(dir, 0.01); continue; }
        if (rand() > returnProbability(mat, cosInc, d, s.maxRange)) break;
        const r = d + gauss(rand) * s.rangeNoiseM * noiseFactor(mat, cosInc);
        out[4 * n] = lx * r; out[4 * n + 1] = ly * r; out[4 * n + 2] = lz * r; out[4 * n + 3] = intensity(mat, cosInc, d);
        addN(hit.face!.normal.x, hit.face!.normal.z);
        n++; sumR += d; break;
      }
    }
  }
  const data = out.slice(0, n * 4), flags = dyn.slice(0, n);
  // eigenvalues of the 2×2 normal information matrix → how well horizontal motion is constrained (0 = corridor-like)
  const tr = ixx + izz, det = ixx * izz - ixz * ixz, disc = Math.sqrt(Math.max(0, tr * tr / 4 - det));
  const cond = tr > 0 ? (tr / 2 - disc) / (tr / 2 + disc) : 0;
  post({ type: 'sweep', seq, data, dyn: flags, count: n, meanRange: n ? sumR / n : 0, rays: s.channels * s.azSamples, cond, walls: tr }, [data.buffer, flags.buffer]);
}
