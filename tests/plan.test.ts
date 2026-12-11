import { it, expect } from 'vitest';
import { analysePlan } from '../src/shell/plan';

it('flags an open route, no indoor pass and too few GCPs', () => {
  const r = analysePlan([{ x: 0, z: 21 }, { x: 0, z: 10 }, { x: 10, z: 10 }], [{ id: 'GCP1', x: 30, z: 30 }], 1440);
  expect(r.closed).toBe(false); expect(r.indoor).toBe(false);
  expect(r.farGcps).toEqual(['GCP1']);
  expect(r.warnings.filter((w) => !w.ok).length).toBeGreaterThanOrEqual(3);
});
it('accepts a closed loop through the building with spread GCPs', () => {
  const route = [[0, 21], [0, 0], [14, 8], [14, -12], [-14, -12], [-14, 8], [0, 21]].map(([x, z]) => ({ x, z }));
  const gcps = [[14.5, 8.5], [14.5, -12.5], [-14.5, -12.5], [-14.5, 8.5]].map(([x, z], i) => ({ id: `G${i}`, x, z }));
  const r = analysePlan(route, gcps, 1440);
  expect(r.warnings.every((w) => w.ok)).toBe(true);
});

import { SUGGESTED } from '../src/shell/suggested-plans';
import { WORLDS_BY_DEVICE } from '../src/devices/catalog';
it('every suggested plan passes its own planning checks', () => {
  for (const world of WORLDS_BY_DEVICE.slam.filter(w => w.available)) {
    const s = SUGGESTED[world.id];
    expect(s, world.id).toBeDefined();
    expect(s.route[0], world.id).toEqual(world.gate);
    const r = analysePlan(s.route, s.gcps.map((p, i) => ({ id: `GCP${i + 1}`, ...p })), world.area, 'GCP', 'handheld', world.areas, world.hullMin);
    expect(r.warnings.filter(w => !w.ok).map(w => w.text), world.id).toEqual([]);
  }
});
