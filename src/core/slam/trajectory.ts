// SLAM trajectory model: the true walk vs what the device estimates.
// Drift grows with distance, turning, speed and feature-poor surroundings; loop closures pull it back.
import { rng, gauss } from '../physics';

export interface Pose { t: number; x: number; y: number; z: number; yaw: number }

/** Admit registration only with well-distributed returns and overlap between adjacent sweeps. */
export function supportsRegistration(sweep: { count: number; walls: number; cond: number }, pose: Pose, previous?: Pose) {
  return sweep.count >= 150 && sweep.cond >= .08 && sweep.walls >= 75 && (!previous || (
    Math.hypot(pose.x - previous.x, pose.y - previous.y, pose.z - previous.z) <= .5
    && Math.abs(wrap(pose.yaw - previous.yaw)) <= Math.PI / 3
    && pose.t - previous.t <= .65
  ));
}

export interface DriftParams {
  yawWalkDeg: number;    // yaw random walk per √metre (1σ, degrees)
  turnScale: number;     // yaw error per radian turned
  transNoise: number;    // translation noise as a fraction of the step
  zPerMetre: number;     // vertical drift per metre (1σ, m)
  fastSpeed: number;     // m/s above which tracking degrades
}

// Tuned so a careful walk drifts only a few cm over ~100 m before correction (Hosam, 2026-12-12);
// running, sharp turns and plain corridors multiply it.
export const DEFAULT_DRIFT: DriftParams = { yawWalkDeg: 0.004, turnScale: 0.0008, transNoise: 0.001, zPerMetre: 0.0003, fastSpeed: 1.5 };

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
    const sharp = Math.abs(dYaw) / dt > 3 ? 3 : 1; // a sudden swing smears scan matching
    const yawErr = gauss(this.rand) * (this.p.yawWalkDeg * Math.PI / 180) * Math.sqrt(step) * k + dYaw * this.p.turnScale * gauss(this.rand) * k * sharp;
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

/**
 * Earliest earlier pose a revisit closes onto (the map is anchored to the first visit): within radius, ≥ minGap s apart,
 * and the path must have left the spot by ≥ minAway m in between. Standing still (a GCP grab, a pause) is not a revisit.
 */
export function detectLoop(truth: Pose[], j: number, radius = 2, minGap = 30, minAway = 5): number {
  const pj = truth[j];
  for (let i = 0; i < j && truth[i].t < pj.t - minGap; i++) {
    if (Math.hypot(truth[i].x - pj.x, truth[i].z - pj.z, truth[i].y - pj.y) >= radius) continue;
    for (let k = i + 1; k < j; k++) if (Math.hypot(truth[k].x - pj.x, truth[k].z - pj.z) >= minAway) return i;
    return -1; // later candidates span a sub-window of this one, so they never left the spot either
  }
  return -1;
}

/**
 * Pose-graph optimization over all loop closures at once.
 * Each closure (i→j) gives the true relative pose from scan matching. Corrections are spread over the odometry
 * steps in proportion to distance walked (drift grows with distance), solving every loop together by least squares:
 * first heading, then re-integrated positions. Minimum-norm solution c = W·Aᵀ(A·W·Aᵀ + I/λ)⁻¹·r, where A marks
 * which steps each loop spans — an L×L system (L = loops), so it stays fast for long walks.
 * Control points (anchors) join the translation solve as constraints from the start to their pose.
 * shortcut: heading and translation solved in sequence (not jointly); loops and anchors weighted equally and treated as exact.
 */
export function applyLoopClosures(est: Pose[], truth: Pose[], loops: LoopClosure[], anchors: { k: number; x: number; y: number; z: number }[] = []): Pose[] {
  const N = est.length, out = est.map((p) => ({ ...p }));
  const L = loops.filter(({ i, j }) => i >= 0 && j > i && j < N);
  // control points: absolute positions at pose k = a constraint on the corrections summed over (0, k]
  const A = [...new Map(anchors.filter((a) => a.k > 0 && a.k < N).map((a) => [a.k, a])).values()];
  if ((!L.length && !A.length) || N < 2) return out;
  // odometry in the body frame
  const step = est.map((p, k) => {
    if (!k) return { bx: 0, bz: 0, dy: 0, dyaw: 0, w: 0 };
    const q = est[k - 1], dx = p.x - q.x, dz = p.z - q.z, c = Math.cos(-q.yaw), s = Math.sin(-q.yaw);
    return { bx: dx * c + dz * s, bz: -dx * s + dz * c, dy: p.y - q.y, dyaw: wrap(p.yaw - q.yaw), w: Math.hypot(dx, dz, p.y - q.y) + 0.01 };
  });
  const pre = new Float64Array(N + 1); for (let k = 1; k < N; k++) pre[k + 1] = pre[k] + step[k].w;
  const span = (a: number, b: number) => (b > a ? pre[b + 1] - pre[a + 1] : 0); // Σ w over steps (a, b]
  // solve for the minimum-norm per-step corrections meeting every constraint (each spans steps (i, j]), then spread them
  const correct = (C: LoopClosure[], r: number[]) => {
    const n = C.length, S = C.map((p, a) => [...C.map((q) => span(Math.max(p.i, q.i), Math.min(p.j, q.j))), r[a]]);
    for (let k = 0; k < n; k++) S[k][k] += 1e-6;
    for (let c = 0; c < n; c++) {
      let piv = c; for (let k = c + 1; k < n; k++) if (Math.abs(S[k][c]) > Math.abs(S[piv][c])) piv = k;
      [S[c], S[piv]] = [S[piv], S[c]];
      for (let k = 0; k < n; k++) if (k !== c) { const f = S[k][c] / S[c][c]; for (let m = c; m <= n; m++) S[k][m] -= f * S[c][m]; }
    }
    // per-step correction = w_k · Σ_{constraints covering k} μ
    const acc = new Float64Array(N + 1);
    C.forEach(({ i, j }, l) => { const mu = S[l][n] / S[l][l]; acc[i + 1] += mu; acc[j + 1] -= mu; });
    const c = new Float64Array(N); let run = 0;
    for (let k = 1; k < N; k++) { run += acc[k]; c[k] = run * step[k].w; }
    return c;
  };
  const integrate = (cy: Float64Array, cx?: Float64Array, cyy?: Float64Array, cz?: Float64Array) => {
    for (let k = 1; k < N; k++) {
      const q = out[k - 1], st = step[k], c = Math.cos(q.yaw), s = Math.sin(q.yaw);
      out[k].yaw = wrap(q.yaw + st.dyaw + cy[k]);
      out[k].x = q.x + st.bx * c + st.bz * s + (cx?.[k] ?? 0);
      out[k].z = q.z - st.bx * s + st.bz * c + (cz?.[k] ?? 0);
      out[k].y = q.y + st.dy + (cyy?.[k] ?? 0);
    }
  };
  // 1) heading
  const ry = L.map(({ i, j }) => wrap(wrap(truth[j].yaw - truth[i].yaw) - wrap(est[j].yaw - est[i].yaw)));
  const cy = L.length ? correct(L, ry) : new Float64Array(N);
  integrate(cy);
  // 2) translation, with corrected heading
  const ex: number[] = [], ey: number[] = [], ez: number[] = [];
  for (const { i, j } of L) {
    const ei = out[i], ti = truth[i], tj = truth[j];
    const r = wrap(ei.yaw - ti.yaw), c = Math.cos(r), s = Math.sin(r), rx = tj.x - ti.x, rz = tj.z - ti.z;
    ex.push(ei.x + rx * c + rz * s - out[j].x); ez.push(ei.z - rx * s + rz * c - out[j].z); ey.push(ei.y + (tj.y - ti.y) - out[j].y);
  }
  for (const a of A) { ex.push(a.x - out[a.k].x); ey.push(a.y - out[a.k].y); ez.push(a.z - out[a.k].z); }
  const C = [...L, ...A.map((a) => ({ i: 0, j: a.k }))];
  integrate(cy, correct(C, ex), correct(C, ey), correct(C, ez));
  return out;
}

/** RMS position error between two pose lists. */
export function rmsError(a: Pose[], b: Pose[]) {
  let s = 0; for (let k = 0; k < a.length; k++) s += (a[k].x - b[k].x) ** 2 + (a[k].y - b[k].y) ** 2 + (a[k].z - b[k].z) ** 2;
  return Math.sqrt(s / Math.max(a.length, 1));
}

/**
 * GNSS-aided trajectory: pull the SLAM estimate onto RTK-fixed positions.
 * Corrections are linearly interpolated between fixed epochs and held constant outside them,
 * so stretches without a fix (indoors, under trees) keep drifting from the last good anchor.
 * shortcut: heading correction is taken from truth + noise at anchors (stands in for heading from successive fixes); a real system fuses GNSS in the pose graph.
 */
export function applyGnss(est: Pose[], truth: Pose[], fixes: number[], seed = 7, hNoise = 0.015, vNoise = 0.03, headingNoise = 0.002): Pose[] {
  return applySimulatedObservations(est, truth, fixes, seed, hNoise, vNoise, headingNoise);
}

/** Emulate noisy pose observations for the training scene. Each caller selects its own usable epochs. */
export function applySimulatedObservations(est: Pose[], truth: Pose[], epochs: number[], seed: number, hNoise: number, vNoise: number, headingNoise: number): Pose[] {
  const r = rng(seed);
  const idx = [...new Set(epochs)].filter(k => truth[k] && est[k]).sort((a, b) => a - b);
  const d = idx.map((k) => ({
    k, dx: truth[k].x + gauss(r) * hNoise - est[k].x, dy: truth[k].y + gauss(r) * vNoise - est[k].y,
    dz: truth[k].z + gauss(r) * hNoise - est[k].z, dyaw: wrap(truth[k].yaw - est[k].yaw + gauss(r) * headingNoise),
  }));
  return applyAnchors(est, d);
}

export interface Anchor { k: number; dx: number; dy: number; dz: number; dyaw: number }
/**
 * Shift a trajectory by corrections known at some poses (GNSS fixes, control points):
 * linear between anchors, held constant before the first and after the last.
 * shortcut: interpolation, not anchors as pose-graph constraints; upgrade when anchors are sparse on long walks.
 */
export function applyAnchors(est: Pose[], anchors: Anchor[]): Pose[] {
  const out = est.map((p) => ({ ...p }));
  const d = [...anchors].sort((a, b) => a.k - b.k);
  if (!d.length) return out;
  let a = 0;
  for (let k = 0; k < out.length; k++) {
    while (a < d.length - 1 && d[a + 1].k <= k) a++;
    const A = d[a], B = d[Math.min(a + 1, d.length - 1)];
    const w = k <= A.k || B.k === A.k ? 0 : k >= B.k ? 1 : (k - A.k) / (B.k - A.k);
    const c = k < d[0].k ? d[0] : { dx: A.dx + w * (B.dx - A.dx), dy: A.dy + w * (B.dy - A.dy), dz: A.dz + w * (B.dz - A.dz), dyaw: A.dyaw + w * wrap(B.dyaw - A.dyaw) };
    out[k].x += c.dx; out[k].y += c.dy; out[k].z += c.dz; out[k].yaw = wrap(out[k].yaw + c.dyaw);
  }
  return out;
}
