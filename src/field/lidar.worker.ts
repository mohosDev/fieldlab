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
  } else if (m.type === 'sweep') sweep(m.seq, m.pose, m.spec);
};

const ray = new THREE.Ray(), dir = new THREE.Vector3();
function sweep(seq: number, pose: { x: number; y: number; z: number; yaw: number }, s: SlamSpec) {
  const rand = rng(seq * 7919 + 3);
  const out = new Float32Array(s.channels * s.azSamples * 4);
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
      for (let b = 0; b < 3; b++) {
        const hit = bvh.raycastFirst(ray, THREE.DoubleSide, Math.max(0, s.minRange - travelled), s.maxRange - travelled);
        if (!hit) break;
        const d = travelled + hit.distance, mat = MATERIALS[keys[vertMat[hit.face!.a]]];
        const cosInc = Math.abs(hit.face!.normal.dot(dir));
        if (mat.transparency > 0 && rand() < mat.transparency) { travelled = d + 0.01; ray.origin.copy(hit.point).addScaledVector(dir, 0.01); continue; }
        if (rand() > returnProbability(mat, cosInc, d, s.maxRange)) break;
        const r = d + gauss(rand) * s.rangeNoiseM * noiseFactor(mat, cosInc);
        out[4 * n] = lx * r; out[4 * n + 1] = ly * r; out[4 * n + 2] = lz * r; out[4 * n + 3] = intensity(mat, cosInc, d);
        n++; sumR += d; break;
      }
    }
  }
  const data = out.slice(0, n * 4);
  post({ type: 'sweep', seq, data, count: n, meanRange: n ? sumR / n : 0, rays: s.channels * s.azSamples }, [data.buffer]);
}
