import { describe, it, expect } from 'vitest';
import { Trajectory, detectLoop, applyLoopClosures, rmsError, type Pose } from '../src/core/slam/trajectory';
import { fit4, toCrs, apply, hullCoverage } from '../src/core/slam/georef';
import { writeLas } from '../src/core/formats/las';

// walk a 20 × 20 m square twice at 1 m/s, 10 Hz
function walkSquare(laps = 2): Pose[] {
  const out: Pose[] = []; const corners = [[0, 0], [20, 0], [20, -20], [0, -20], [0, 0]];
  let t = 0;
  for (let l = 0; l < laps; l++) for (let c = 0; c < 4; c++) {
    const [ax, az] = corners[c], [bx, bz] = corners[c + 1];
    const yaw = Math.atan2(bx - ax, bz - az);
    for (let s = 0; s < 200; s++) { const w = s / 200; out.push({ t: (t += 0.1), x: ax + (bx - ax) * w, y: 0, z: az + (bz - az) * w, yaw }); }
  }
  return out;
}

describe('SLAM drift', () => {
  it('estimate starts on truth and drifts with distance', () => {
    const tr = new Trajectory(3); const w = walkSquare(4);
    w.forEach((p) => tr.push(p));
    expect(tr.distance).toBeCloseTo(320, 0);
    expect(tr.error).toBeGreaterThan(0.005);
    expect(tr.error).toBeLessThan(5);
  });
  it('featureless surroundings drift more', () => {
    const w = walkSquare(4); let good = 0, bad = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const a = new Trajectory(seed), b = new Trajectory(seed);
      w.forEach((p) => { a.push(p, 1); b.push(p, 4); });
      good += rmsError(a.truth, a.est); bad += rmsError(b.truth, b.est);
    }
    expect(bad).toBeGreaterThan(good * 2);
  });
  it('loop closure reduces error', () => {
    const w = walkSquare(2); let before = 0, after = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const tr = new Trajectory(seed); w.forEach((p) => tr.push(p, 2));
      // the device closes onto lap 1 repeatedly while walking lap 2
      const loops = [];
      for (let j = 0; j < tr.truth.length; j += 50) { const i = detectLoop(tr.truth, j); if (i >= 0) loops.push({ i, j }); }
      expect(loops.length).toBeGreaterThan(5);
      before += rmsError(tr.truth, tr.est);
      after += rmsError(tr.truth, applyLoopClosures(tr.est, tr.truth, loops));
    }
    expect(after).toBeLessThan(before * 0.8);
  });
});

describe('georeferencing', () => {
  it('recovers a known 4-parameter transform exactly', () => {
    const pts = [{ x: 0, y: 0, z: 0 }, { x: 30, y: 1, z: 0 }, { x: 30, y: 0, z: -25 }, { x: -5, y: 2, z: -20 }];
    const dst = pts.map((p) => toCrs(p));
    const f = fit4(pts, dst);
    expect(f.rms3d).toBeLessThan(1e-6);
    const q = apply(f, { x: 10, y: 3, z: -7 }), want = toCrs({ x: 10, y: 3, z: -7 });
    expect(Math.abs(q.e - want.e) + Math.abs(q.n - want.n) + Math.abs(q.h - want.h)).toBeLessThan(1e-6);
  });
  it('reports residuals for a bad point', () => {
    const pts = [{ x: 0, y: 0, z: 0 }, { x: 30, y: 0, z: 0 }, { x: 30, y: 0, z: -25 }, { x: 0, y: 0, z: -25 }];
    const dst = pts.map((p) => toCrs(p)); dst[2].e += 0.4;
    const f = fit4(pts, dst);
    expect(Math.max(...f.residuals.map((r) => r.d2))).toBeGreaterThan(0.15);
  });
  it('hull coverage', () => {
    expect(hullCoverage([{ x: 0, z: 0 }, { x: 10, z: 0 }, { x: 10, z: 10 }, { x: 0, z: 10 }], 100)).toBeCloseTo(1);
    expect(hullCoverage([{ x: 0, z: 0 }, { x: 1, z: 0 }, { x: 0, z: 1 }], 100)).toBeCloseTo(0.005);
  });
});

describe('LAS writer', () => {
  it('writes a valid 1.2 header and round-trips coordinates', () => {
    const e = new Float64Array([331250.123, 331260.5]), n = new Float64Array([3331480.2, 3331490.75]), h = new Float64Array([24.5, 30.001]);
    const buf = writeLas({ e, n, h, intensity: new Float32Array([0.5, 1]), count: 2 });
    const v = new DataView(buf);
    expect(String.fromCharCode(...new Uint8Array(buf, 0, 4))).toBe('LASF');
    expect(v.getUint32(107, true)).toBe(2);
    expect(buf.byteLength).toBe(227 + 40);
    const x = v.getInt32(227 + 20, true) * v.getFloat64(131, true) + v.getFloat64(155, true);
    expect(x).toBeCloseTo(331260.5, 3);
  });
});

describe('GNSS-aided trajectory', () => {
  it('holds cm-level where RTK is fixed and drifts again where it is not', async () => {
    const { applyGnss } = await import('../src/core/slam/trajectory');
    const w = walkSquare(4), tr = new Trajectory(5);
    w.forEach((p) => tr.push(p, 2));
    const half = w.length / 2, fixes = [...Array(half).keys()].filter((k) => k % 10 === 0); // fix only in the first half, 1 Hz
    const out = applyGnss(tr.est, tr.truth, fixes);
    const errAt = (a: Pose[], from: number, to: number) => rmsError(a.slice(from, to), tr.truth.slice(from, to));
    expect(errAt(out, 0, half)).toBeLessThan(0.04);
    expect(errAt(out, 0, half)).toBeLessThan(errAt(tr.est, 0, half));
    expect(errAt(out, w.length - 50, w.length)).toBeGreaterThan(errAt(out, 0, half)); // no fix → drift resumes
  });
});

describe('pose graph', () => {
  it('a late closure back to the start corrects the whole walk, not just its tail', () => {
    let better = 0; const ratios: number[] = [];
    for (let seed = 1; seed <= 10; seed++) {
      const w = walkSquare(3), tr = new Trajectory(seed);
      w.forEach((p) => tr.push(p, 2));
      const n = w.length - 1, inner = { i: n - 450, j: n - 10 }; // a small late loop + the big one
      const out = applyLoopClosures(tr.est, tr.truth, [inner, { i: 0, j: n }]);
      if (rmsError(out, tr.truth) < 0.5 * rmsError(tr.est, tr.truth)) better++; ratios.push(+(rmsError(out, tr.truth) / rmsError(tr.est, tr.truth)).toFixed(2));
    }
    expect(Math.max(...ratios)).toBeLessThan(1); // never worse
    expect(ratios.reduce((a, b) => a + b) / ratios.length).toBeLessThan(0.65); // about half the error gone with a single big loop
  });
});

describe('GCP adjustment helpers', () => {
  it('invApply undoes apply', async () => {
    const { invApply } = await import('../src/core/slam/georef');
    const f = { theta: 0.4, te: 331250, tn: 3331480, th: 24.5 };
    const p = { x: 3.2, y: 1.1, z: -7.5 }, q = invApply(f, apply(f, p));
    expect(Math.hypot(q.x - p.x, q.y - p.y, q.z - p.z)).toBeLessThan(1e-6);
  });
  it('anchors pin the trajectory and beat the raw estimate between them', async () => {
    const { applyAnchors } = await import('../src/core/slam/trajectory');
    const w = walkSquare(2), tr = new Trajectory(4); w.forEach((p) => tr.push(p, 2));
    const ks = [0, 400, 800, 1200, w.length - 1];
    const out = applyAnchors(tr.est, ks.map((k) => ({ k, dx: tr.truth[k].x - tr.est[k].x, dy: tr.truth[k].y - tr.est[k].y, dz: tr.truth[k].z - tr.est[k].z, dyaw: 0 })));
    for (const k of ks) expect(Math.hypot(out[k].x - tr.truth[k].x, out[k].z - tr.truth[k].z)).toBeLessThan(1e-9);
    expect(rmsError(out, tr.truth)).toBeLessThan(rmsError(tr.est, tr.truth));
  });
});

describe('pose graph with control points', () => {
  it('anchors are met and the walk between them improves', () => {
    const w = walkSquare(2), tr = new Trajectory(9); w.forEach((p) => tr.push(p, 2));
    const ks = [300, 700, 1100, w.length - 50];
    const out = applyLoopClosures(tr.est, tr.truth, [], ks.map((k) => ({ k, x: tr.truth[k].x, y: tr.truth[k].y, z: tr.truth[k].z })));
    for (const k of ks) expect(Math.hypot(out[k].x - tr.truth[k].x, out[k].z - tr.truth[k].z)).toBeLessThan(0.005);
    expect(rmsError(out, tr.truth)).toBeLessThan(0.6 * rmsError(tr.est, tr.truth));
  });
});
