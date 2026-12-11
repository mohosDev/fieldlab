import { expect, it } from 'vitest';
import { SweepCloud } from '../src/app/mission';
import { detectLoop, type Pose } from '../src/core/slam/trajectory';

it('thins the cloud evenly instead of refusing new points', () => {
  const cloud = new SweepCloud(), data = new Float32Array(4 * 6).map((_, i) => i);
  cloud.add(data, 6, 0);
  cloud.thin();
  expect(cloud.count).toBe(3);
  expect([...cloud.local.subarray(0, 9)]).toEqual([0, 1, 2, 8, 9, 10, 16, 17, 18]);
});

it('does not close a loop while the operator stands still', () => {
  const still: Pose[] = Array.from({ length: 80 }, (_, k) => ({ x: 0, y: 1, z: 0, yaw: 0, t: k }));
  expect(detectLoop(still, 79)).toBe(-1);
  const walked: Pose[] = [...still.slice(0, 10), ...Array.from({ length: 40 }, (_, k) => ({ x: k < 20 ? k : 40 - k, y: 1, z: 0, yaw: 0, t: 10 + k }))];
  expect(detectLoop(walked, walked.length - 1)).toBe(0);
});
