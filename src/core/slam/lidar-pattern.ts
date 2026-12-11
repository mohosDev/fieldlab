import * as THREE from 'three';
import type { SlamSpec } from '../../devices/catalog';

export interface LidarHead {
  yawDeg: number;
  pitchDeg: number;
  origin: [number, number, number];
}

/** MT 60° optical specifications; the Q15 mounting angles remain an estimate. */
export const MT60 = {
  source: 'https://www.hesaitech.com/product/mt/',
  horizontalFovDeg: 320,
  verticalFovDeg: 60,
  rangeMetres: 40,
  precisionMetres: .0035,
  accuracyMetres: .007,
  pointsPerSecond: 569_000,
};
export const Q15_HEADS: LidarHead[] = [
  { yawDeg: 0, pitchDeg: 45, origin: [0, .18, 0] },
  { yawDeg: 90, pitchDeg: 15, origin: [0, .06, 0] },
  { yawDeg: 180, pitchDeg: -15, origin: [0, -.06, 0] },
  { yawDeg: 270, pitchDeg: -45, origin: [0, -.18, 0] },
];
export function headRotation(head: LidarHead) {
  const radians = Math.PI / 180;
  return new THREE.Quaternion().setFromEuler(new THREE.Euler(-head.pitchDeg * radians, head.yawDeg * radians, 0, 'YXZ'));
}
export function rayCount(spec: SlamSpec) { return spec.channels * spec.azSamples * (spec.heads?.length ?? 1); }
