// Scan worker: owns a BVH of the baked site and fires the station's angular ray grid.
// Streams points back in chunks so the cloud grows live on screen.
import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { MATERIALS, returnProbability, intensity, noiseFactor, rng, gauss } from './physics';
import { DEG, rangeSigma, type ScannerModel } from './spec';

export interface ScanJob {
  station: number;
  origin: [number, number, number];
  model: ScannerModel;
  cols: number; rows: number;   // simulated grid (may be decimated from the real one)
}

let bvh: MeshBVH | null = null;
let vertMat: Uint8Array;
let keys: string[] = [];

self.onmessage = (e: MessageEvent) => {
  const msg = e.data;
  if (msg.type === 'init') {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(msg.positions, 3));
    g.setIndex(new THREE.BufferAttribute(msg.index, 1));
    keys = msg.keys;
    // material per vertex: BVH reorders the index, but vertices stay put
    vertMat = new Uint8Array(msg.positions.length / 3);
    const ix = msg.index as Uint32Array, tm = msg.triMat as Uint8Array;
    for (let t = 0; t < tm.length; t++) vertMat[ix[3 * t]] = vertMat[ix[3 * t + 1]] = vertMat[ix[3 * t + 2]] = tm[t];
    bvh = new MeshBVH(g);
    (self as unknown as Worker).postMessage({ type: 'ready' });
  } else if (msg.type === 'scan') scan(msg.job as ScanJob);
};

function scan(job: ScanJob) {
  const { model, cols, rows, station } = job;
  const o = new THREE.Vector3(...job.origin);
  const rand = rng(station * 9973 + 17);
  const ray = new THREE.Ray();
  const dir = new THREE.Vector3();
  const el0 = model.vFov[1] * DEG, dEl = ((model.vFov[1] - model.vFov[0]) * DEG) / rows, dAz = (2 * Math.PI) / cols;
  const sigAng = (model.angularArcsec / 3600) * DEG;
  const CHUNK = 60_000;
  let out = new Float32Array(CHUNK * 4), n = 0, total = 0;
  const flush = (done: boolean, col: number) => {
    const data = out.slice(0, n * 4);
    (self as unknown as Worker).postMessage({ type: 'chunk', station, data, progress: col / cols, done }, [data.buffer]);
    total += n; n = 0;
  };
  for (let c = 0; c < cols; c++) {
    const az = c * dAz;
    for (let r = 0; r < rows; r++) {
      const el = el0 - (r + 0.5) * dEl;
      const a = az + gauss(rand) * sigAng, b = el + gauss(rand) * sigAng;
      dir.set(Math.cos(b) * Math.sin(a), Math.sin(b), Math.cos(b) * Math.cos(a));
      ray.origin.copy(o); ray.direction.copy(dir);
      let travelled = 0;
      for (let bounce = 0; bounce < 3; bounce++) {
        const hit = bvh!.raycastFirst(ray, THREE.DoubleSide, model.minRange - travelled > 0 ? model.minRange - travelled : 0, model.maxRange - travelled);
        if (!hit) break;
        const d = travelled + hit.distance;
        const mat = MATERIALS[keys[vertMat[hit.face!.a]]];
        const cosInc = Math.abs(hit.face!.normal.dot(dir));
        if (mat.transparency > 0 && rand() < mat.transparency) {
          travelled = d + 0.01; ray.origin.copy(hit.point).addScaledVector(dir, 0.01); continue;
        }
        if (rand() > returnProbability(mat, cosInc, d, model.maxRange)) break;
        const rr = d + gauss(rand) * rangeSigma(model, d) * noiseFactor(mat, cosInc);
        const i4 = n * 4;
        out[i4] = o.x + dir.x * rr; out[i4 + 1] = o.y + dir.y * rr; out[i4 + 2] = o.z + dir.z * rr;
        out[i4 + 3] = intensity(mat, cosInc, d);
        if (++n === CHUNK) { flush(false, c); out = new Float32Array(CHUNK * 4); }
        break;
      }
    }
  }
  flush(true, cols);
  (self as unknown as Worker).postMessage({ type: 'finished', station, total });
}
