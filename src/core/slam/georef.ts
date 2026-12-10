// Georeferencing: fit the SLAM frame to surveyed control points (GCPs).
// SLAM is gravity-aligned, so the fit is 4 parameters: heading + E/N/H shift (the common field practice).

export interface P3 { x: number; y: number; z: number }           // scene frame: x east-ish, y up, z south-ish
export interface ENH { e: number; n: number; h: number }          // project CRS

/** The site's project coordinate system: scene metres → Easting/Northing/Height. */
export interface Crs { e0: number; n0: number; h0: number; rotDeg: number }
export const SITE_CRS: Crs = { e0: 331_250.0, n0: 3_331_480.0, h0: 24.5, rotDeg: 23 };

export function toCrs(p: P3, c: Crs = SITE_CRS): ENH {
  const r = c.rotDeg * Math.PI / 180, co = Math.cos(r), si = Math.sin(r);
  const e = p.x, n = -p.z; // scene -z is north
  return { e: c.e0 + e * co - n * si, n: c.n0 + e * si + n * co, h: c.h0 + p.y };
}

export interface Fit {
  theta: number; te: number; tn: number; th: number;  // rotation (rad) + translation
  residuals: { de: number; dn: number; dh: number; d2: number; d3: number }[];
  rms2d: number; rms3d: number;
}

/** Least-squares 4-parameter fit from scene-frame points (SLAM estimate) to known CRS coordinates. */
export function fit4(src: P3[], dst: ENH[]): Fit {
  if (src.length < 2) throw new Error('need at least 2 control points');
  const a = src.map((p) => ({ e: p.x, n: -p.z, h: p.y }));
  const m = a.length;
  const ca = a.reduce((s, p) => ({ e: s.e + p.e / m, n: s.n + p.n / m, h: s.h + p.h / m }), { e: 0, n: 0, h: 0 });
  const cb = dst.reduce((s, p) => ({ e: s.e + p.e / m, n: s.n + p.n / m, h: s.h + p.h / m }), { e: 0, n: 0, h: 0 });
  let sxx = 0, sxy = 0;
  for (let k = 0; k < m; k++) {
    const ax = a[k].e - ca.e, ay = a[k].n - ca.n, bx = dst[k].e - cb.e, by = dst[k].n - cb.n;
    sxx += ax * bx + ay * by; sxy += ax * by - ay * bx;
  }
  const theta = Math.atan2(sxy, sxx), co = Math.cos(theta), si = Math.sin(theta);
  const te = cb.e - (ca.e * co - ca.n * si), tn = cb.n - (ca.e * si + ca.n * co), th = cb.h - ca.h;
  const f: Fit = { theta, te, tn, th, residuals: [], rms2d: 0, rms3d: 0 };
  for (let k = 0; k < m; k++) {
    const q = apply(f, src[k]);
    const de = dst[k].e - q.e, dn = dst[k].n - q.n, dh = dst[k].h - q.h;
    f.residuals.push({ de, dn, dh, d2: Math.hypot(de, dn), d3: Math.hypot(de, dn, dh) });
  }
  f.rms2d = Math.sqrt(f.residuals.reduce((s, r) => s + r.d2 ** 2, 0) / m);
  f.rms3d = Math.sqrt(f.residuals.reduce((s, r) => s + r.d3 ** 2, 0) / m);
  return f;
}

export function apply(f: Pick<Fit, 'theta' | 'te' | 'tn' | 'th'>, p: P3): ENH {
  const e = p.x, n = -p.z, co = Math.cos(f.theta), si = Math.sin(f.theta);
  return { e: f.te + e * co - n * si, n: f.tn + e * si + n * co, h: f.th + p.y };
}

/** Inverse of apply: project CRS → the scene frame the fit was computed from. */
export function invApply(f: Pick<Fit, 'theta' | 'te' | 'tn' | 'th'>, q: ENH): P3 {
  const de = q.e - f.te, dn = q.n - f.tn, co = Math.cos(f.theta), si = Math.sin(f.theta);
  return { x: de * co + dn * si, y: q.h - f.th, z: -(-de * si + dn * co) };
}

/** Spread of control points: share of the working area their convex hull covers (0..1). Good practice ≳ 0.5. */
export function hullCoverage(pts: { x: number; z: number }[], area: number) {
  if (pts.length < 3) return 0;
  const s = [...pts].sort((a, b) => a.x - b.x || a.z - b.z);
  const cross = (o: typeof s[0], a: typeof s[0], b: typeof s[0]) => (a.x - o.x) * (b.z - o.z) - (a.z - o.z) * (b.x - o.x);
  const lo: typeof s = [], hi: typeof s = [];
  for (const p of s) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
  for (const p of [...s].reverse()) { while (hi.length >= 2 && cross(hi[hi.length - 2], hi[hi.length - 1], p) <= 0) hi.pop(); hi.push(p); }
  const h = lo.slice(0, -1).concat(hi.slice(0, -1));
  let a2 = 0; for (let k = 0; k < h.length; k++) { const p = h[k], q = h[(k + 1) % h.length]; a2 += p.x * q.z - q.x * p.z; }
  return Math.min(1, Math.abs(a2) / 2 / area);
}
