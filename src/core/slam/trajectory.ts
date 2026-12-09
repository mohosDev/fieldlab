// SLAM trajectory model: the true walk vs what the device estimates.
// Drift grows with distance, turning, speed and feature-poor surroundings; loop closures pull it back.
import { rng, gauss } from '../physics';

export interface Pose { t: number; x: number; y: number; z: number; yaw: number }

export interface DriftParams {
  yawWalkDeg: number;    // yaw random walk per √metre (1σ, degrees)
  turnScale: number;     // yaw error per radian turned
  transNoise: number;    // translation noise as a fraction of the step
  zPerMetre: number;     // vertical drift per metre (1σ, m)
  fastSpeed: number;     // m/s above which tracking degrades
}

export const DEFAULT_DRIFT: DriftParams = { yawWalkDeg: 0.015, turnScale: 0.004, transNoise: 0.002, zPerMetre: 0.0006, fastSpeed: 1.5 };

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Accumulates true poses and the drifting estimate. `degeneracy` 1 = rich geometry, up to ~4 in empty/featureless spaces. */
export class Trajectory {
  truth: Pose[] = [];
  est: Pose[] = [];
  distance = 0;
  private rand: () => number;
  private zBias: number;
  constructor(seed = 1, private p: DriftParams = DEFAULT_DRIFT) {
    this.rand = rng(seed);
    this.zBias = gauss(this.rand) * p.zPerMetre;
  }

  push(truePose: Pose, degeneracy = 1) {
    const prevT = this.truth[this.truth.length - 1];
    this.truth.push({ ...truePose });
    if (!prevT) { this.est.push({ ...truePose }); return; }
    const prevE = this.est[this.est.length - 1];
    const dx = truePose.x - prevT.x, dz = truePose.z - prevT.z, dy = truePose.y - prevT.y;
    const step = Math.hypot(dx, dz);
    const dt = Math.max(truePose.t - prevT.t, 1e-3);
    const k = degeneracy * (step / dt > this.p.fastSpeed ? 2.5 : 1);
    // body-frame step under the true heading, replayed under the estimated heading
    const c = Math.cos(prevT.yaw), s = Math.sin(prevT.yaw);
    const fwd = dx * s + dz * c, side = dx * c - dz * s;
    const n = this.p.transNoise * k;
    const f2 = fwd * (1 + gauss(this.rand) * n), s2 = side * (1 + gauss(this.rand) * n);
    const ce = Math.cos(prevE.yaw), se = Math.sin(prevE.yaw);
    const dYaw = wrap(truePose.yaw - prevT.yaw);
    const yawErr = gauss(this.rand) * (this.p.yawWalkDeg * Math.PI / 180) * Math.sqrt(step) * k + dYaw * this.p.turnScale * gauss(this.rand) * k;
    this.distance += step;
    this.est.push({
      t: truePose.t,
      x: prevE.x + f2 * se + s2 * ce,
      z: prevE.z + f2 * ce - s2 * se,
      y: prevE.y + dy + this.zBias * step * k,
      yaw: wrap(prevE.yaw + dYaw + yawErr),
    });
  }

  /** Position error (m) of the latest estimate. */
  get error() {
    const a = this.truth[this.truth.length - 1], b = this.est[this.est.length - 1];
    return a ? Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) : 0;
  }
}

export interface LoopClosure { i: number; j: number }

/** Earliest earlier pose a revisit closes onto (the map is anchored to the first visit): within radius and ≥ minGap s apart. */
export function detectLoop(truth: Pose[], j: number, radius = 2, minGap = 30): number {
  const pj = truth[j];
  for (let i = 0; i < j && truth[i].t < pj.t - minGap; i++)
    if (Math.hypot(truth[i].x - pj.x, truth[i].z - pj.z, truth[i].y - pj.y) < radius) return i;
  return -1;
}

/**
 * Pose-graph style correction: for each closure (i→j) the scan match gives the true relative pose;
 * the error is spread linearly since the previous closure (or i) up to j, and the tail after j is re-anchored rigidly.
 * shortcut: linear distribution, not a least-squares pose graph; upgrade when multi-loop accuracy matters.
 */
export function applyLoopClosures(est: Pose[], truth: Pose[], loops: LoopClosure[]): Pose[] {
  const out = est.map((p) => ({ ...p }));
  let lastJ = -1;
  for (const { i, j } of [...loops].sort((a, b) => a.j - b.j)) {
    // spread only over poses not already fixed by an earlier closure
    const from = Math.max(i, lastJ); lastJ = j;
    if (j <= from) continue;
    const ei = out[i], ti = truth[i], tj = truth[j];
    // rotation R(d)(x,z) = (x·cos d + z·sin d, −x·sin d + z·cos d) matches yaw = atan2(x, z)
    const r = wrap(ei.yaw - ti.yaw), c = Math.cos(r), s = Math.sin(r);
    const rx = tj.x - ti.x, rz = tj.z - ti.z;
    const target = { x: ei.x + rx * c + rz * s, y: ei.y + (tj.y - ti.y), z: ei.z - rx * s + rz * c, yaw: wrap(ei.yaw + wrap(tj.yaw - ti.yaw)) };
    const old = { ...out[j] };
    const dx = target.x - old.x, dy = target.y - old.y, dz = target.z - old.z, dyaw = wrap(target.yaw - old.yaw);
    for (let k = from + 1; k <= j; k++) {
      const w = (k - from) / (j - from);
      out[k].x += w * dx; out[k].y += w * dy; out[k].z += w * dz; out[k].yaw = wrap(out[k].yaw + w * dyaw);
    }
    const cc = Math.cos(dyaw), ss = Math.sin(dyaw);
    for (let k = j + 1; k < out.length; k++) {
      const q = out[k], qx = q.x - old.x, qz = q.z - old.z;
      q.x = target.x + qx * cc + qz * ss; q.z = target.z - qx * ss + qz * cc; q.y += dy; q.yaw = wrap(q.yaw + dyaw);
    }
  }
  return out;
}

/** RMS position error between two pose lists. */
export function rmsError(a: Pose[], b: Pose[]) {
  let s = 0; for (let k = 0; k < a.length; k++) s += (a[k].x - b[k].x) ** 2 + (a[k].y - b[k].y) ** 2 + (a[k].z - b[k].z) ** 2;
  return Math.sqrt(s / Math.max(a.length, 1));
}
