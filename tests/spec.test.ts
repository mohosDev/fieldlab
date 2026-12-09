import { describe, it, expect } from 'vitest';
import { SCANNERS, grid, spacingAt, rangeSigma, scanTime, formatDuration } from '../src/core/tls-spec';
import { MATERIALS, returnProbability, intensity, noiseFactor, rng, gauss, effectiveMaxRange } from '../src/core/physics';

const phase = SCANNERS[0];

describe('spacing → grid (matches VRscan3D panel numbers)', () => {
  it('12.27 mm @10m over 300° vertical ≈ 5120 × 4270', () => {
    const g = grid({ ...phase, vFov: [-150, 150] }, 12.266356);
    expect(Math.abs(g.cols - 5136)).toBeLessThan(30);
    expect(Math.abs(g.rows - 4280)).toBeLessThan(30);
  });
  it('spacing scales linearly with distance', () => {
    expect(spacingAt(10, 20)).toBe(20);
    expect(spacingAt(10, 5)).toBe(5);
  });
  it('range sigma = a + b ppm', () => {
    expect(rangeSigma(phase, 100)).toBeCloseTo(0.002, 6); // 1 mm + 10ppm*100 m
  });
  it('scan time grows when spacing shrinks', () => {
    expect(scanTime(phase, 6.1, 'off')).toBeGreaterThan(scanTime(phase, 12.3, 'off'));
    expect(formatDuration(125)).toBe('2:05');
  });
});

describe('laser physics', () => {
  it('dark surfaces lose range', () => {
    expect(effectiveMaxRange(100, MATERIALS.dark.reflectivity)).toBeLessThan(30);
    expect(returnProbability(MATERIALS.dark, 1, 60, 130)).toBe(0);
    expect(returnProbability(MATERIALS.plaster, 1, 60, 130)).toBe(1);
  });
  it('grazing angles are noisier and dimmer', () => {
    const m = MATERIALS.plaster;
    expect(noiseFactor(m, 0.2)).toBeGreaterThan(noiseFactor(m, 1));
    expect(intensity(m, 0.2, 10)).toBeLessThan(intensity(m, 1, 10));
  });
  it('rng is deterministic and gauss is ~N(0,1)', () => {
    const a = rng(7), b = rng(7);
    expect(a()).toBe(b());
    const r = rng(1); let s = 0, s2 = 0; const n = 20000;
    for (let i = 0; i < n; i++) { const g = gauss(r); s += g; s2 += g * g; }
    expect(Math.abs(s / n)).toBeLessThan(0.03);
    expect(Math.abs(s2 / n - 1)).toBeLessThan(0.05);
  });
});
