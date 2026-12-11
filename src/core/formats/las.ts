// LAS 1.2, point format 0 for XYZ/intensity or format 2 with RGB.
export interface LasPoints { e: Float64Array; n: Float64Array; h: Float64Array; intensity: Float32Array; count: number; rgb?: Uint8Array }

export function writeLas(p: LasPoints): ArrayBuffer {
  const HDR = 227, REC = p.rgb ? 26 : 20;
  const buf = new ArrayBuffer(HDR + REC * p.count);
  const v = new DataView(buf);
  const str = (off: number, s: string, len: number) => { for (let i = 0; i < len; i++) v.setUint8(off + i, i < s.length ? s.charCodeAt(i) : 0); };
  let minE = Infinity, minN = Infinity, minH = Infinity, maxE = -Infinity, maxN = -Infinity, maxH = -Infinity;
  for (let i = 0; i < p.count; i++) {
    minE = Math.min(minE, p.e[i]); maxE = Math.max(maxE, p.e[i]);
    minN = Math.min(minN, p.n[i]); maxN = Math.max(maxN, p.n[i]);
    minH = Math.min(minH, p.h[i]); maxH = Math.max(maxH, p.h[i]);
  }
  if (!p.count) minE = minN = minH = maxE = maxN = maxH = 0;
  const scale = 0.001, oe = Math.floor(minE), on = Math.floor(minN), oh = Math.floor(minH);
  str(0, 'LASF', 4);
  v.setUint8(24, 1); v.setUint8(25, 2);                 // version 1.2
  str(26, 'FIELDLAB', 32); str(58, 'FIELDLAB SLAM simulator', 32);
  const d = new Date(), doy = Math.floor((+d - +new Date(d.getFullYear(), 0, 0)) / 864e5);
  v.setUint16(90, doy, true); v.setUint16(92, d.getFullYear(), true);
  v.setUint16(94, HDR, true); v.setUint32(96, HDR, true); // header size, offset to points
  v.setUint32(100, 0, true); v.setUint8(104, p.rgb ? 2 : 0); v.setUint16(105, REC, true);
  v.setUint32(107, p.count, true); v.setUint32(111, p.count, true); // legacy count, returns by #1
  for (const [o, val] of [[131, scale], [139, scale], [147, scale], [155, oe], [163, on], [171, oh], [179, maxE], [187, minE], [195, maxN], [203, minN], [211, maxH], [219, minH]] as const) v.setFloat64(o, val, true);
  for (let i = 0; i < p.count; i++) {
    const o = HDR + i * REC;
    v.setInt32(o, Math.round((p.e[i] - oe) / scale), true);
    v.setInt32(o + 4, Math.round((p.n[i] - on) / scale), true);
    v.setInt32(o + 8, Math.round((p.h[i] - oh) / scale), true);
    v.setUint16(o + 12, Math.round(Math.min(1, p.intensity[i]) * 65535), true);
    if (p.rgb) for (let c = 0; c < 3; c++) v.setUint16(o + 20 + c * 2, p.rgb[i * 3 + c] * 257, true);
    v.setUint8(o + 14, 0b00001001);                     // return 1 of 1
  }
  return buf;
}
