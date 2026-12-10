import { describe, it, expect } from 'vitest';
import { writePly, writeDxfPoints } from '../src/core/formats/ply-dxf';

describe('PLY / DXF', () => {
  it('PLY header and record size match the point count', () => {
    const n = 3, a = new Float64Array([1, 2, 3]), it = new Float32Array([0, 0.5, 1]);
    const buf = writePly(a, a, a, it, n), txt = new TextDecoder().decode(buf.slice(0, 200));
    const hl = txt.indexOf('end_header\n') + 'end_header\n'.length;
    expect(txt).toContain('element vertex 3');
    expect(buf.byteLength).toBe(hl + 25 * n);
    expect(new DataView(buf).getFloat64(hl + 25, true)).toBe(2);
  });
  it('DXF lists one POINT per input', () => {
    const d = writeDxfPoints([{ x: 1, y: 2, z: 3 }, { x: 4, y: 5, z: 6 }]);
    expect(d.match(/\nPOINT\n/g)!.length).toBe(2);
    expect(d.endsWith('EOF')).toBe(true);
  });
});
