import { it, expect } from 'vitest';
import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { checkStation } from '../src/core/tls-station';

const wall = new MeshBVH(new THREE.BoxGeometry(4, 3, 0.2).translate(0, 1.5, 0));
const up = new THREE.Vector3(0, 1, 0);

it('accepts a clear, level spot', () => expect(checkStation(new THREE.Vector3(0, 0, 2), up, wall).ok).toBe(true));
it('rejects a spot hugging the wall', () => expect(checkStation(new THREE.Vector3(0, 0, 0.35), up, wall)).toEqual({ ok: false, reason: 'clearance' }));
it('rejects a slope over 30°', () => {
  const n = new THREE.Vector3(0, 1, 0).applyAxisAngle(new THREE.Vector3(1, 0, 0), THREE.MathUtils.degToRad(35));
  expect(checkStation(new THREE.Vector3(0, 0, 3), n, wall)).toEqual({ ok: false, reason: 'slope' });
});
