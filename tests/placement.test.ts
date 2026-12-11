import { it, expect } from 'vitest';
import { PlacementMotion } from '../src/field/placement-motion';
import { DEVICES } from '../src/devices/catalog';
import { MT60, Q15_HEADS, headRotation, rayCount } from '../src/core/slam/lidar-pattern';
import { Vector3 } from 'three';

it('camera lowering waits for the full device transition and reverses without jumping', () => {
  const motion = new PlacementMotion();
  expect(motion.eyeHeight).toBe(1.7);
  motion.setPlaced(true); motion.tick(.6);
  expect(motion.amount).toBeCloseTo(.5);
  expect(motion.grounded).toBe(false);
  const halfway = motion.eyeHeight;
  motion.setPlaced(false);
  expect(motion.eyeHeight).toBe(halfway);
  motion.tick(.6);
  expect(motion.eyeHeight).toBeCloseTo(1.7);
  motion.setPlaced(true); motion.tick(2);
  expect(motion.eyeHeight).toBeCloseTo(.88);
  expect(motion.grounded).toBe(true);
});

it('Q15 samples four differently aimed MT heads within the original ray budget', () => {
  const spec = DEVICES.find(device => device.id === 'slam')!.slam!;
  expect(spec.heads).toHaveLength(4);
  expect(spec.hFov).toBe(320);
  expect(spec.vFov).toEqual([-30, 30]);
  expect(spec.maxRange).toBe(MT60.rangeMetres);
  expect(spec.rangeNoiseM).toBe(.0035);
  expect(rayCount(spec)).toBe(3840);
  const directions = Q15_HEADS.map(head => new Vector3(0, 0, 1).applyQuaternion(headRotation(head)));
  for (let i = 0; i < directions.length; i++) for (let j = i + 1; j < directions.length; j++) expect(directions[i].distanceTo(directions[j])).toBeGreaterThan(.5);
});
