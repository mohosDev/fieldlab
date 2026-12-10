// PLY (binary, XYZ + intensity) for any point-cloud tool, and DXF points for CAD drafting from a section.

export function writePly(x: Float64Array, y: Float64Array, z: Float64Array, intensity: Float32Array, count: number): ArrayBuffer {
  const head = new TextEncoder().encode(`ply\nformat binary_little_endian 1.0\ncomment FIELDLAB\nelement vertex ${count}\nproperty double x\nproperty double y\nproperty double z\nproperty uchar intensity\nend_header\n`);
  const REC = 25, buf = new ArrayBuffer(head.length + REC * count), v = new DataView(buf);
  new Uint8Array(buf).set(head);
  for (let i = 0, o = head.length; i < count; i++, o += REC) {
    v.setFloat64(o, x[i], true); v.setFloat64(o + 8, y[i], true); v.setFloat64(o + 16, z[i], true);
    v.setUint8(o + 24, Math.round(Math.min(1, Math.max(0, intensity[i])) * 255));
  }
  return buf;
}

/** ASCII DXF with POINT entities on one layer. */
export function writeDxfPoints(pts: { x: number; y: number; z: number }[], layer = 'SECTION'): string {
  const out = ['0', 'SECTION', '2', 'ENTITIES'];
  for (const p of pts) out.push('0', 'POINT', '8', layer, '10', p.x.toFixed(3), '20', p.y.toFixed(3), '30', p.z.toFixed(3));
  out.push('0', 'ENDSEC', '0', 'EOF');
  return out.join('\n');
}
